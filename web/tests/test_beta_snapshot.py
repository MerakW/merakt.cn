import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/beta-snapshot.py'
spec = importlib.util.spec_from_file_location('beta_snapshot', SCRIPT)
snapshot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snapshot)
MIGRATIONS = SCRIPT.parents[1] / 'src/migrations'


def migrate(path, mode='all'):
    subprocess.run(['node', '--import', 'tsx', '--input-type=module', '-e', r'''
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { sql } from '@payloadcms/db-sqlite'
import { migrations } from './src/migrations/index.ts'
const client = createClient({ url: 'file:' + process.argv[1] })
const db = drizzle(client)
try {
  for (const migration of migrations) {
    const featureFlags = migration.name === '20261113_120000_feature_flags'
    if (process.argv[2] === 'production' && featureFlags) continue
    if (process.argv[2] === 'candidate' && !featureFlags) continue
    await migration.up({ db })
    await db.run(sql`INSERT INTO payload_migrations (name, batch) VALUES (${migration.name}, 1)`)
  }
} finally { client.close() }
''', str(path), mode], cwd=SCRIPT.parents[1], check=True, capture_output=True, text=True)


def fixture(path, flags=True):
    migrate(path, 'all' if flags else 'production')
    db = sqlite3.connect(path)
    db.execute("INSERT INTO flight_sync_jobs (key,flight_number,request,lease_token) VALUES ('job','MU123','runtime-secret','lease-secret')")
    db.execute("INSERT INTO flight_worker_replays (nonce,expires_at) VALUES ('replay-secret','2099-01-01')")
    db.execute("INSERT INTO flight_provider_queries (key,flight_number,date,status,cost_fen,requested_by) VALUES ('query','MU123','2099-01-01','queued',100,1)")
    db.execute("INSERT INTO passkeys (user_id,credential_i_d,public_key,counter,name) VALUES (1,'credential-secret','public-key',0,'Private device')")
    db.execute("INSERT INTO passkey_challenges (token_hash,challenge,purpose,user_i_d,expires_at) VALUES ('token-secret','challenge-secret','login',1,'2099-01-01')")
    db.execute("INSERT INTO users (id,name,email,salt,hash,reset_password_token) VALUES (1,'Private admin','prod@example.test','prod-salt','prod-hash','reset-secret')")
    db.execute("INSERT INTO payload_kv (key,data) VALUES ('runtime','\"kv-secret\"')")
    db.execute("INSERT INTO payload_preferences (key,value) VALUES ('preference','\"preference-secret\"')")
    db.execute("INSERT INTO payload_preferences_rels (parent_id,path,users_id) VALUES (1,'user',1)")
    db.execute("INSERT INTO payload_locked_documents (global_slug) VALUES ('lock-secret')")
    db.execute("INSERT INTO payload_locked_documents_rels (parent_id,path,users_id) VALUES (1,'user',1)")
    db.execute("INSERT INTO users_sessions VALUES (1,1,'session-secret',NULL,'2099-01-01')")
    db.execute("INSERT INTO checkins (name,message,status) VALUES ('Private person','private lounge message','approved')")
    db.execute("INSERT INTO paddock_signals (kind,name,subject,ticket) VALUES ('radio','Private guest','private radio message','radio-secret')")
    db.execute("INSERT INTO friends (tla,name,url,contact,account_email,password_hash,login_enabled,ticket_hash,reset_token_hash) VALUES ('TST','Public team','https://example.test','private@example.test','garage@example.test','garage-secret',1,'ticket-secret','reset-secret')")
    db.execute("INSERT INTO media (alt,filename,filesize,url,sizes_thumbnail_filename,sizes_thumbnail_filesize,sizes_thumbnail_url) VALUES ('Photo','photo.webp',4,'https://merakt.cn/api/media/file/photo.webp','photo-480.webp',2,'https://merakt.cn/api/media/file/photo-480.webp')")
    if flags:
        db.execute('INSERT INTO feature_flags (id) VALUES (1)')
        db.execute("INSERT INTO feature_flags_flags (_order,_parent_id,id,key,beta) VALUES (1,1,'prod-flag','prod-feature',1)")
    db.commit()
    return db


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.source = self.root / 'production.db'
        self.stage = self.root / 'staged.db'
        self.manifest = self.root / 'media.json'
        self.origin = fixture(self.source)
        self.bootstrap = patch.dict(os.environ, {'BETA_ADMIN_EMAIL': 'beta@example.test', 'BETA_ADMIN_PASSWORD': 'independent-beta-password'})
        self.bootstrap.start()

    def tearDown(self):
        self.bootstrap.stop()
        self.origin.close()
        self.temp.cleanup()

    def stage_copy(self):
        return snapshot.snapshot(self.source, self.stage)

    def test_readonly_backup_captures_uncheckpointed_wal_and_preserves_source(self):
        self.origin.execute('PRAGMA journal_mode=WAL')
        self.origin.execute('PRAGMA wal_autocheckpoint=0')
        self.origin.execute("UPDATE media SET alt='WAL data'")
        self.origin.commit()
        before = {p.name: p.read_bytes() for p in (self.source, Path(str(self.source) + '-wal'))}
        self.stage_copy()
        self.assertEqual(before, {p.name: p.read_bytes() for p in (self.source, Path(str(self.source) + '-wal'))})
        with snapshot.readonly(self.stage) as db:
            self.assertEqual(db.execute('SELECT alt FROM media').fetchone()[0], 'WAL data')
        self.assertEqual(self.stage.stat().st_mode & 0o777, 0o600)
        with self.assertRaisesRegex(ValueError, 'already exists'):
            snapshot.snapshot(self.source, self.stage)
        with self.assertRaises(ValueError):
            snapshot.snapshot(self.source, self.source)

    def test_sanitize_bootstrap_anonymization_media_and_production_unchanged(self):
        before = self.source.read_bytes()
        self.stage_copy()
        details = snapshot.sanitize(self.stage, None, self.manifest)
        self.assertTrue(details['sanitized'])
        with snapshot.readonly(self.stage) as db:
            user = dict(db.execute('SELECT * FROM users').fetchone())
            self.assertTrue(snapshot.password_matches('independent-beta-password', user))
            self.assertEqual(user['email'], 'beta@example.test')
            self.assertIsNone(user['reset_password_token'])
            self.assertEqual(db.execute('SELECT count(*) FROM users_sessions').fetchone()[0], 0)
            for table in ('payload_kv', 'payload_preferences', 'payload_preferences_rels', 'payload_locked_documents', 'payload_locked_documents_rels', 'passkeys', 'passkey_challenges', 'flight_sync_jobs', 'flight_worker_replays', 'flight_provider_queries', 'feature_flags_flags'):
                self.assertEqual(db.execute('SELECT count(*) FROM ' + table).fetchone()[0], 0)
            friend = dict(db.execute('SELECT * FROM friends').fetchone())
            self.assertIsNone(friend['contact'])
            self.assertIsNone(friend['password_hash'])
            self.assertIsNone(friend['ticket_hash'])
            self.assertEqual(friend['login_enabled'], 0)
            self.assertEqual(friend['name'], 'Public team')
            self.assertEqual(db.execute('SELECT message FROM checkins').fetchone()[0], 'Beta lounge message')
            self.assertEqual(db.execute('SELECT url FROM media').fetchone()[0], '/api/media/file/photo.webp')
        self.assertEqual(self.source.read_bytes(), before)
        for secret in (b'private lounge message', b'Private admin', b'Private guest', b'prod-hash',
                       b'reset-secret', b'session-secret', b'credential-secret', b'token-secret',
                       b'lease-secret', b'replay-secret', b'garage-secret', b'ticket-secret',
                       b'kv-secret', b'preference-secret', b'lock-secret'):
            self.assertNotIn(secret, self.stage.read_bytes())
        media = self.root / 'media'
        media.mkdir()
        (media / 'photo.webp').write_bytes(b'1234')
        (media / 'photo-480.webp').write_bytes(b'12')
        self.assertEqual(snapshot.verify(self.stage, media, self.manifest)['media_files'], 2)
        (media / 'photo.webp').write_bytes(b'123')
        with self.assertRaises(ValueError):
            snapshot.verify(self.stage, media, self.manifest)

    def test_preserves_beta_admin_and_flags_including_intentionally_empty(self):
        previous = self.root / 'previous.db'
        old = fixture(previous)
        old.execute("UPDATE users SET hash='beta-hash',salt='beta-salt',email='beta@example.test'")
        old.execute("UPDATE feature_flags_flags SET key='beta-only',beta=0")
        old.commit()
        old.close()
        self.stage_copy()
        snapshot.sanitize(self.stage, previous, self.manifest)
        with snapshot.readonly(self.stage) as db:
            self.assertEqual(db.execute('SELECT hash FROM users').fetchone()[0], 'beta-hash')
            self.assertEqual(db.execute('SELECT key,beta FROM feature_flags_flags').fetchone()[:], ('beta-only', 0))
        with sqlite3.connect(previous) as old:
            old.execute('DELETE FROM feature_flags_flags')
            old.execute('DELETE FROM feature_flags')
        second = self.root / 'second.db'
        snapshot.snapshot(self.source, second)
        snapshot.sanitize(second, previous, self.manifest)
        with snapshot.readonly(second) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM feature_flags').fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT count(*) FROM feature_flags_flags').fetchone()[0], 0)

    def test_refuses_prod_credentials_and_unsnapshotted_source(self):
        self.stage_copy()
        previous = self.root / 'copied-prod.db'
        snapshot.snapshot(self.source, previous)
        with patch.dict(os.environ, {'BETA_ADMIN_EMAIL': '', 'BETA_ADMIN_PASSWORD': ''}):
            with self.assertRaisesRegex(ValueError, 'No independent Beta administrator'):
                snapshot.sanitize(self.stage, previous, self.manifest)
        with self.assertRaises(FileNotFoundError):
            snapshot.sanitize(self.source, None, self.manifest)
        password = 'same-production-password'
        digest = hashlib.pbkdf2_hmac('sha256', password.encode(), b'prod-salt', 25000, 512).hex()
        self.origin.execute('UPDATE users SET hash=?', (digest,))
        self.origin.commit()
        another = self.root / 'another.db'
        snapshot.snapshot(self.source, another)
        with patch.dict(os.environ, {'BETA_ADMIN_PASSWORD': password}):
            with self.assertRaisesRegex(ValueError, 'must differ'):
                snapshot.sanitize(another, None, self.manifest)

    def test_existing_production_upgrade_and_actual_payload_admin_login(self):
        production = self.root / 'existing-production.db'
        fixture(production, flags=False).close()
        staged = self.root / 'upgrade.db'
        snapshot.snapshot(production, staged)
        migrate(staged, 'candidate')
        snapshot.sanitize(staged, None, self.manifest)
        result = subprocess.run(['node', '--import', 'tsx', '--input-type=module', '-e', r'''
import assert from 'node:assert/strict'
const { getPayload } = await import('payload')
const { default: config } = await import('./src/payload.config.ts')
const payload = await getPayload({ config })
try {
  const login = await payload.login({ collection: 'users', data: {
    email: process.env.BETA_ADMIN_EMAIL, password: process.env.BETA_ADMIN_PASSWORD,
  } })
  assert.ok(login.token)
  assert.equal(login.user.email, process.env.BETA_ADMIN_EMAIL)
  console.log('PASS actual Payload Beta administrator login')
} finally { await payload.destroy() }
'''], cwd=SCRIPT.parents[1], env={**os.environ, 'NODE_ENV': 'production',
            'SITE_ENV': 'beta', 'SERVER_URL': 'https://beta.merakt.cn',
            'PAYLOAD_SECRET': 'isolated-beta-snapshot-test-secret', 'DATABASE_URL': 'file:' + str(staged),
            'MEDIA_DIR': str(self.root / 'media'), 'MERAK_AUTO_MIGRATE': '0'},
            capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('PASS actual Payload', result.stdout)
        with snapshot.readonly(staged) as db:
            self.assertIn('20261113_120000_feature_flags', snapshot.summary(db)['migrations'])
            self.assertIn('20261114_120000_photographers', snapshot.summary(db)['migrations'])
            self.assertEqual(db.execute('SELECT count(*) FROM users').fetchone()[0], 1)

    def test_readonly_context_closes_connection(self):
        with snapshot.readonly(self.source) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM users').fetchone()[0], 1)
        with self.assertRaises(sqlite3.ProgrammingError):
            db.execute('SELECT 1')

    def test_missing_migration_and_unsafe_or_incomplete_media_fail_closed(self):
        self.stage_copy()
        with sqlite3.connect(self.stage) as db:
            db.execute('DROP TABLE feature_flags_flags')
            db.execute('DROP TABLE feature_flags')
        with self.assertRaisesRegex(ValueError, 'migrations'):
            snapshot.sanitize(self.stage, None, self.manifest)
        with sqlite3.connect(self.stage) as db:
            db.execute("UPDATE media SET filename='../escape'")
        with snapshot.readonly(self.stage) as db:
            with self.assertRaisesRegex(ValueError, 'Unsafe'):
                snapshot.media_manifest(db)
        with sqlite3.connect(self.stage) as db:
            db.execute("UPDATE media SET filename='photo.webp',filesize=NULL")
        with snapshot.readonly(self.stage) as db:
            with self.assertRaisesRegex(ValueError, 'filesize'):
                snapshot.media_manifest(db)


if __name__ == '__main__':
    unittest.main()
