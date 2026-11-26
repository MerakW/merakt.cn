#!/usr/bin/env python3
"""Create and sanitize an independent Beta SQLite database before service startup."""
import argparse
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sqlite3
import sys
from datetime import datetime, timezone
from contextlib import closing, contextmanager
from urllib.parse import quote


def ident(value):
    return '"' + value.replace('"', '""') + '"'


@contextmanager
def readonly(path):
    path = Path(path).resolve(strict=True)
    connection = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True, timeout=30)
    try:
        connection.row_factory = sqlite3.Row
        connection.execute('PRAGMA query_only=ON')
        yield connection
    finally:
        connection.close()


def tables(db):
    return {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def columns(db, table):
    return {row[1] for row in db.execute('PRAGMA table_info(' + ident(table) + ')')}


def rows(db, table):
    return [dict(row) for row in db.execute('SELECT * FROM ' + ident(table))] if table in tables(db) else []


def check(db):
    if [row[0] for row in db.execute('PRAGMA integrity_check')] != ['ok']:
        raise ValueError('SQLite integrity check failed')
    if list(db.execute('PRAGMA foreign_key_check')):
        raise ValueError('SQLite foreign key check failed')


def summary(db):
    return {'counts': {t: db.execute('SELECT count(*) FROM ' + ident(t)).fetchone()[0]
                       for t in ('users', 'media', 'friends', 'checkins', 'feature_flags_flags') if t in tables(db)},
            'migrations': [row.get('name') for row in rows(db, 'payload_migrations')]}


def metadata_path(path):
    return Path(str(path) + '.snapshot.json')


def write_json(path, value, exclusive=False):
    with open(path, 'x' if exclusive else 'w', encoding='utf-8') as stream:
        os.chmod(path, 0o600)
        json.dump(value, stream, ensure_ascii=False, indent=2)
        stream.write('\n')


def snapshot(source, destination):
    source = Path(source).resolve(strict=True)
    destination = Path(destination).absolute()
    if destination.resolve() == source or destination.is_symlink():
        raise ValueError('Snapshot destination must be independent of source')
    if metadata_path(destination).exists():
        raise ValueError('Snapshot metadata destination already exists')
    descriptor = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.close(descriptor)
    try:
        with readonly(source) as origin, closing(sqlite3.connect(destination)) as target:
            target.row_factory = sqlite3.Row
            origin.backup(target, pages=256, sleep=0.05)
            check(target)
            details = summary(target)
            # Source WAL pages are included by online backup; immutable=1 would omit them.
            target.execute('PRAGMA journal_mode=DELETE')
        details.update({'snapshot_time': datetime.now(timezone.utc).isoformat(),
                        'source': str(source), 'destination': str(destination.resolve()), 'sanitized': False})
        write_json(metadata_path(destination), details, exclusive=True)
        return details
    except Exception:
        destination.unlink(missing_ok=True)
        raise


def password_matches(password, user):
    stored = user.get('hash') or ''
    salt = user.get('salt')
    if not stored or not salt:
        return False
    current = stored.startswith('pbkdf2-sha256-v1:')
    digest = hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(),
                               600000 if current else 25000, 32 if current else 512).hex()
    return hmac.compare_digest(digest, stored.split(':', 1)[1] if current else stored)


def beta_admins(previous, production):
    prod_hashes = {u.get('hash') for u in production if u.get('hash')}
    admins = [u for u in previous if u.get('hash') and u.get('salt') and u.get('hash') not in prod_hashes]
    email, password = os.environ.get('BETA_ADMIN_EMAIL', ''), os.environ.get('BETA_ADMIN_PASSWORD', '')
    if not admins and (email or password):
        if '@' not in email or len(password) < 12:
            raise ValueError('Bootstrap needs BETA_ADMIN_EMAIL and BETA_ADMIN_PASSWORD (12+ characters)')
        if any(password_matches(password, user) for user in production):
            raise ValueError('Beta administrator password must differ from production passwords')
        salt = secrets.token_hex(32)
        admins = [{'name': 'Beta Admin', 'email': email.strip().lower(), 'salt': salt,
                   'hash': 'pbkdf2-sha256-v1:' + hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(), 600000, 32).hex()}]
    if not admins:
        raise ValueError('No independent Beta administrator: set BETA_ADMIN_EMAIL and BETA_ADMIN_PASSWORD')
    return admins


def insert_rows(db, table, records):
    available = columns(db, table)
    for row in records:
        row = {key: value for key, value in row.items() if key in available}
        fields = list(row)
        db.execute('INSERT INTO ' + ident(table) + ' (' + ','.join(map(ident, fields)) + ') VALUES (' + ','.join('?' for _ in fields) + ')', list(row.values()))


def media_manifest(db):
    result = {}
    available = columns(db, 'media')
    filenames = sorted(c for c in available if c == 'filename' or c.endswith('_filename'))
    for row in rows(db, 'media'):
        for column in filenames:
            name = row[column]
            if not name:
                continue
            if not isinstance(name, str) or name in ('.', '..') or '/' in name or '\\' in name or '\x00' in name or '\n' in name or '\r' in name:
                raise ValueError('Unsafe stored media filename')
            size_column = 'filesize' if column == 'filename' else column[:-8] + 'filesize'
            size = row.get(size_column)
            if not isinstance(size, (int, float)) or size < 0 or int(size) != size:
                raise ValueError('Media filesize is missing or invalid for a stored filename')
            if name in result and result[name] != int(size):
                raise ValueError('Conflicting sizes for stored media filename')
            result[name] = int(size)
    return [{'filename': key, 'size': value} for key, value in sorted(result.items())]


def sanitize(database, previous_beta, manifest):
    path = Path(database).resolve(strict=True)
    details = json.loads(metadata_path(path).read_text())
    if details['destination'] != str(path) or Path(details['source']).resolve() == path:
        raise ValueError('Sanitization requires a staged snapshot destination')
    if details.get('sanitized'):
        raise ValueError('Snapshot is already sanitized')
    old_flags, old_admins = {}, []
    if previous_beta:
        if Path(previous_beta).resolve(strict=True) in (path, Path(details['source']).resolve()):
            raise ValueError('Previous Beta must be independent of production and staging')
        with readonly(previous_beta) as old:
            check(old)
            old_flags = {t: rows(old, t) for t in ('feature_flags', 'feature_flags_flags')}
            old_admins = rows(old, 'users')
    with closing(sqlite3.connect(path)) as db:
        db.row_factory = sqlite3.Row
        check(db)
        required = {'users', 'media', 'feature_flags', 'feature_flags_flags'}
        if not required <= tables(db):
            raise ValueError('Run candidate migrations before sanitization (required tables missing)')
        admins = beta_admins(old_admins, rows(db, 'users'))
        files = media_manifest(db)
        db.execute('PRAGMA secure_delete=ON')
        db.execute('PRAGMA foreign_keys=ON')
        with db:
            for table in ('users_sessions', 'passkeys', 'passkey_challenges', 'flight_sync_jobs', 'flight_worker_replays',
                          'flight_provider_queries', 'payload_jobs_log', 'payload_jobs', 'payload_locked_documents_rels',
                          'payload_locked_documents', 'payload_preferences_rels', 'payload_preferences', 'payload_kv'):
                if table in tables(db):
                    db.execute('DELETE FROM ' + ident(table))
            db.execute('DELETE FROM users')
            insert_rows(db, 'users', [{key: user[key] for key in ('name', 'email', 'salt', 'hash')} for user in admins])
            db.execute('DELETE FROM feature_flags_flags')
            db.execute('DELETE FROM feature_flags')
            for table in ('feature_flags', 'feature_flags_flags'):
                insert_rows(db, table, old_flags.get(table, []))
            updates = {
                'friends': {'contact': None, 'review_note': None, 'ticket_hash': None, 'account_email': None,
                            'login_enabled': 0, 'password_hash': None, 'password_set_at': None, 'last_login_at': None,
                            'session_version': 0, 'reset_token_hash': None, 'reset_expires': None, 'login_failures': 0,
                            'locked_until': None, 'notify': 0},
                'checkins': {'name': 'Beta guest', 'message': 'Beta lounge message',
                             'reply': None, 'admin_reply': None, 'email': None, 'ip': None, 'user_agent': None},
                'paddock_signals': {'name': 'Beta guest', 'subject': 'Beta radio message'},
            }
            for table, replacements in updates.items():
                if table not in tables(db):
                    continue
                replacements = {k: v for k, v in replacements.items() if k in columns(db, table)}
                if replacements:
                    db.execute('UPDATE ' + ident(table) + ' SET ' + ','.join(ident(k) + '=?' for k in replacements), list(replacements.values()))
            if 'paddock_signals' in tables(db):
                for row in db.execute('SELECT id FROM paddock_signals').fetchall():
                    db.execute('UPDATE paddock_signals SET ticket=? WHERE id=?', (secrets.token_hex(32), row['id']))
            for row in rows(db, 'media'):
                replacements = {}
                for name, value in row.items():
                    if name == 'filename' or name.endswith('_filename'):
                        url_column = 'url' if name == 'filename' else name[:-8] + 'url'
                        if value and url_column in row:
                            replacements[url_column] = '/api/media/file/' + quote(value, safe='')
                if row.get('sizes_thumbnail_filename') and 'thumbnail_u_r_l' in row:
                    replacements['thumbnail_u_r_l'] = '/api/media/file/' + quote(row['sizes_thumbnail_filename'], safe='')
                if replacements:
                    db.execute('UPDATE media SET ' + ','.join(ident(k) + '=?' for k in replacements) + ' WHERE id=?', [*replacements.values(), row['id']])
            check(db)
        db.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        db.execute('PRAGMA journal_mode=DELETE')
        db.execute('VACUUM')
        check(db)
        details.update(summary(db))
    write_json(manifest, files)
    details['sanitized'] = True
    details['media_files'] = len(files)
    write_json(metadata_path(path), details)
    return details


def verify(database, media_dir=None, manifest=None):
    with readonly(database) as db:
        check(db)
        result = summary(db)
        expected = media_manifest(db)
    if media_dir or manifest:
        if not media_dir or not manifest:
            raise ValueError('Media verification needs both --media-dir and --manifest')
        if json.loads(Path(manifest).read_text()) != expected:
            raise ValueError('Media manifest does not match staged database')
        root = Path(media_dir).resolve(strict=True)
        for entry in expected:
            item = root / entry['filename']
            if item.is_symlink() or not item.is_file() or item.stat().st_size != entry['size']:
                raise ValueError('A referenced media file is missing, symlinked, or has the wrong size')
        result['media_files'] = len(expected)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    backup = commands.add_parser('snapshot')
    backup.add_argument('--source', required=True)
    backup.add_argument('--destination', required=True)
    clean = commands.add_parser('sanitize')
    clean.add_argument('--database', required=True)
    clean.add_argument('--previous-beta')
    clean.add_argument('--manifest', required=True)
    validate = commands.add_parser('verify')
    validate.add_argument('--database', required=True)
    validate.add_argument('--media-dir')
    validate.add_argument('--manifest')
    args = vars(parser.parse_args())
    command = args.pop('command')
    try:
        print(json.dumps(globals()[command](**args), ensure_ascii=False))
    except (OSError, ValueError, sqlite3.Error, KeyError) as error:
        print('Beta snapshot failed: ' + str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
