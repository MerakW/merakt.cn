#!/usr/bin/env python3
"""Replace Beta with an independently validated production snapshot."""
import argparse
import contextlib
import fcntl
import hashlib
import hmac
import importlib.util
import json
import os
import re
from pathlib import Path
import shutil
import stat
import subprocess
import time
import urllib.request
import uuid
from urllib.parse import quote

PRODUCTION = Path('/opt/merak')
BETA = Path('/opt/merak-beta')
IMAGE = 'node:22-bookworm-slim'


def safe_path(path):
    path = Path(os.path.abspath(path))
    for parent in [*reversed(path.parents), path]:
        if parent.is_symlink():
            raise RuntimeError(f'Symlink refused: {parent}')
    return path


def disjoint(*paths):
    for i, left in enumerate(paths):
        for right in paths[i + 1:]:
            if left == right or left in right.parents or right in left.parents:
                raise RuntimeError('Production, Beta, and release paths must not overlap')


@contextlib.contextmanager
def lock(base):
    path = safe_path(base / '.deploy.lock')
    fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as stream:
        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def load_snapshot_helper():
    spec = importlib.util.spec_from_file_location('beta_snapshot', Path(__file__).with_name('beta-snapshot.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run(*args, **kwargs):
    return subprocess.run([str(arg) for arg in args], check=True, **kwargs)


def snapshot_command(*args, environment=None):
    # Secrets used for first-admin bootstrap stay in the environment, never argv.
    run('python3', Path(__file__).with_name('beta-snapshot.py'), *args,
        env={**os.environ, 'BETA_ADMIN_EMAIL': '', 'BETA_ADMIN_PASSWORD': '', **(environment or {})},
        stdout=subprocess.DEVNULL)


def copy_media(source, destination):
    safe_path(source)
    if not source.is_dir():
        raise RuntimeError('Production media directory is missing')
    destination.mkdir(mode=0o700, exist_ok=True)
    for root, directories, filenames in os.walk(source, followlinks=False):
        root = Path(root)
        for name in directories + filenames:
            path = root / name
            mode = path.lstat().st_mode
            if stat.S_ISLNK(mode) or not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                raise RuntimeError('Media contains links or special files')
        target = destination / root.relative_to(source)
        target.mkdir(parents=True, mode=0o700, exist_ok=True)
        for filename in filenames:
            origin = root / filename
            copied = target / filename
            # O_NOFOLLOW also rejects links introduced between walk and open.
            fd = os.open(origin, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(fd, 'rb') as src, copied.open('wb') as dst:
                if not stat.S_ISREG(os.fstat(src.fileno()).st_mode):
                    raise RuntimeError('Media changed to a non-regular file')
                shutil.copyfileobj(src, dst)
            copied.chmod(0o600)
            if os.stat(origin, follow_symlinks=False).st_ino == copied.stat().st_ino:
                raise RuntimeError('Media copy unexpectedly shares an inode')


def current_release(base):
    link = base / 'current'
    if not link.exists() and not link.is_symlink():
        return None
    if not link.is_symlink():
        raise RuntimeError('current must be a managed release symlink')
    release = safe_path(link.resolve(strict=True))
    releases = safe_path(base / 'releases')
    if release.parent != releases:
        raise RuntimeError('current points outside managed releases')
    return release


def validate_release(release, beta):
    release = safe_path(release)
    if release.parent != safe_path(beta / 'releases'):
        raise RuntimeError('Candidate must be an immediate managed Beta release')
    for name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs', 'release.json'):
        if not safe_path(release / name).is_file():
            raise RuntimeError(f'Incomplete Beta release: {name}')
    metadata = json.loads((release / 'release.json').read_text())
    if metadata.get('environment') != 'beta':
        raise RuntimeError('Candidate release environment must be beta')
    if not metadata.get('commit'):
        raise RuntimeError('Candidate has no commit identity')
    if not isinstance(metadata.get('migrations'), list) or not metadata['migrations'] or not all(isinstance(item, str) for item in metadata['migrations']):
        raise RuntimeError('Candidate has no migration manifest')
    return release


def validate_runtime(production, beta):
    def read(base):
        path = safe_path(base / 'runtime.env')
        return dict(line.split('=', 1) for line in path.read_text().splitlines()
                    if '=' in line and not line.lstrip().startswith('#'))
    live, values = read(production), read(beta)
    required = {'SITE_ENV': 'beta', 'SERVER_URL': 'https://beta.merakt.cn',
                'MERAK_DATA_DIR': '/data', 'HOSTNAME': '127.0.0.1', 'PORT': '3100'}
    if any(values.get(k) != v for k, v in required.items()):
        raise RuntimeError('Beta runtime does not match isolated deployment settings')
    if not values.get('PAYLOAD_SECRET') or values.get('PAYLOAD_SECRET') == live.get('PAYLOAD_SECRET'):
        raise RuntimeError('Beta requires its own PAYLOAD_SECRET')
    for settings in (live, values):
        if settings.get('DATABASE_URL') or settings.get('MEDIA_DIR') or settings.get('PAYLOAD_DROP_DATABASE') == 'true':
            raise RuntimeError('Database/media overrides are incompatible with refresh')
    if live.get('MERAK_DATA_DIR') != '/data':
        raise RuntimeError('Production data mount must be /data')
    return values


class DockerRuntime:
    def __init__(self, beta):
        self.beta = beta

    def compose(self, *args):
        run('docker', 'compose', '-p', 'merak-beta-deploy', '-f', self.beta / 'deploy-compose.json', *args)

    def stop(self):
        self.compose('stop', 'web')

    def start(self):
        self.compose('up', '-d', '--force-recreate', 'web')

    def own(self, path):
        run('chown', '-R', '1000:1000', path)

    def abort_migration(self, stage):
        name = 'merak-beta-migrate-' + stage.name.removeprefix('refresh-stage-')
        # SIGKILL bypasses migrate's finally block; reclaim only this journal's container.
        subprocess.run(['docker', 'rm', '-f', name], check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def migrate(self, release, stage):
        name = 'merak-beta-migrate-' + stage.name.removeprefix('refresh-stage-')
        safe_path(release / '.data').mkdir(mode=0o755, exist_ok=True)
        try:
            run('docker', 'run', '-d', '--name', name, '--network', 'none', '--init',
                '--user', '1000:1000', '--memory', '800m', '--workdir', '/app',
                '--env-file', self.beta / 'runtime.env', '-e', 'SITE_ENV=beta',
                '-e', 'FLIGHT_SYNC_ENABLED=0', '-e', 'PIT_LANE_MONITOR=0',
                '--tmpfs', '/app/.data:rw,uid=1000,gid=1000,mode=0700',
                '-e', 'MERAK_BACKUP_DIR=/data/refresh-migration-backups',
                '-v', f'{release}:/app:ro', '-v', f'{stage}:/data',
                IMAGE, 'node', 'start-production.mjs')
            probe = ("fetch('http://127.0.0.1:3100/api/flights?limit=1').then(async r=>{"
                     "const b=await r.json();process.exit(r.ok&&Array.isArray(b.docs)?0:1)"
                     "}).catch(()=>process.exit(1))")
            for _ in range(60):
                status = subprocess.run(['docker', 'exec', name, 'node', '-e', probe],
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                if status.returncode == 0:
                    return
                time.sleep(1)
            raise RuntimeError('Isolated candidate migration did not become healthy')
        finally:
            run('docker', 'rm', '-f', name, stdout=subprocess.DEVNULL)

    def guard(self):
        run('python3', Path(__file__).with_name('beta-edge') / 'probe.py')

    def healthy(self):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(45):
            try:
                with opener.open('http://127.0.0.1:3100/api/flights?limit=1', timeout=3) as response:
                    if response.status == 200 and isinstance(json.load(response).get('docs'), list):
                        helper = load_snapshot_helper()
                        with helper.readonly(self.beta / 'data' / 'merak.db') as db:
                            public = [row for row in helper.rows(db, 'media') if row.get('visibility') == 'public']
                        files = []
                        for row in public[:1]:
                            for column in ('filename', 'sizes_thumbnail_filename'):
                                if row.get(column):
                                    size = 'filesize' if column == 'filename' else 'sizes_thumbnail_filesize'
                                    files.append({'filename': row[column], 'size': row[size]})
                        for item in files:
                            with opener.open('http://127.0.0.1:3100/api/media/file/' + quote(item['filename'], safe=''), timeout=5) as media:
                                if media.status != 200 or not media.headers.get('Content-Type', '').startswith(('image/', 'video/')) or len(media.read()) != item['size']:
                                    return False
                        metadata = self.beta / 'data' / 'beta-snapshot.json'
                        if metadata.exists():
                            expected = json.loads(metadata.read_text())
                            runtime_path = safe_path(self.beta / 'runtime.env')
                            runtime_values = dict(
                                line.split('=', 1)
                                for line in runtime_path.read_text().splitlines()
                                if '=' in line and not line.lstrip().startswith('#')
                            )
                            secret = runtime_values.get('PAYLOAD_SECRET', '')
                            if not secret:
                                return False
                            token = hmac.new(secret.encode(), b'beta-version-health', hashlib.sha256).hexdigest()
                            version_request = urllib.request.Request(
                                'http://127.0.0.1:3100/api/beta/version',
                                headers={'X-Beta-Version-Token': token},
                            )
                            with opener.open(version_request, timeout=5) as version:
                                actual = json.load(version)
                            if any(actual.get(key) != expected.get(key) for key in ('revision', 'snapshotAt', 'migrations')):
                                return False
                        return True
            except (OSError, ValueError, AttributeError):
                pass
            time.sleep(1)
        return False


def write_state(beta, state):
    target = beta / 'last-refresh.json'
    temporary = safe_path(beta / 'last-refresh-next.json')
    with temporary.open('w') as stream:
        json.dump(state, stream, indent=2)
        stream.write('\n')
    temporary.chmod(0o600)
    os.replace(temporary, safe_path(target))


def switch(beta, release):
    temporary = beta / 'current-refresh-next'
    if temporary.is_symlink():
        temporary.unlink()
    elif temporary.exists():
        raise RuntimeError('Pending current-refresh-next is not a managed symlink')
    temporary.symlink_to(release, target_is_directory=True)
    os.replace(temporary, beta / 'current')


def bootstrap_environment(beta, has_previous):
    if has_previous:
        return {}
    path = safe_path(beta / 'bootstrap.env')
    if not path.is_file() or path.stat().st_mode & 0o077:
        raise RuntimeError('Bootstrap requires private bootstrap.env (mode 0600)')
    values = dict(line.split('=', 1) for line in path.read_text().splitlines()
                  if '=' in line and not line.lstrip().startswith('#'))
    return {key: values.get(key, '') for key in ('BETA_ADMIN_EMAIL', 'BETA_ADMIN_PASSWORD')}


def verify_migrations(release, database):
    helper = load_snapshot_helper()
    expected = json.loads((release / 'release.json').read_text())['migrations']
    with helper.readonly(database) as db:
        history = helper.rows(db, 'payload_migrations')
    names = [row.get('name') for row in history]
    if len(names) != len(set(names)) or set(names) != set(expected) or any(row.get('batch', -1) < 0 for row in history):
        raise RuntimeError('Candidate migration history is incomplete or incompatible')
    return names


def read_state(beta):
    path = safe_path(beta / 'last-refresh.json')
    return json.loads(path.read_text()) if path.exists() else None


def restore(beta, state, runtime):
    old_data = safe_path(beta / 'data')
    retained = safe_path(state['retained_data'])
    stage = safe_path(state['staging'])
    failed = safe_path(state['failed_data'])
    if any(path.parent != beta for path in (retained, stage, failed)):
        raise RuntimeError('Refresh recovery paths must stay in the Beta root')
    previous = validate_release(Path(state['previous']), beta) if state.get('previous') else None
    if state['status'] == 'rolled-back':
        return state
    # The journal precedes renames; directory presence also covers a crash between rename and journal update.
    if state['had_data'] and not retained.exists() and not stage.exists() and not failed.exists():
        raise RuntimeError('Matched rollback data is missing; refusing to switch code')
    state['status'] = 'rolling-back'
    write_state(beta, state)
    try:
        runtime.stop()
        if hasattr(runtime, 'abort_migration'):
            runtime.abort_migration(stage)
        if retained.exists():
            if old_data.exists():
                if failed.exists():
                    raise RuntimeError('Failed refresh data destination already exists')
                old_data.rename(failed)
            retained.rename(old_data)
        elif not state['had_data'] and not stage.exists() and old_data.exists():
            if failed.exists():
                raise RuntimeError('Failed bootstrap data destination already exists')
            old_data.rename(failed)
        if previous:
            switch(beta, previous)
            runtime.start()
            if not runtime.healthy():
                raise RuntimeError('Restored Beta failed health verification')
        elif (beta / 'current').is_symlink():
            (beta / 'current').unlink()
        state['status'] = 'rolled-back'
        write_state(beta, state)
        return state
    except BaseException:
        state['status'] = 'rollback-failed'
        write_state(beta, state)
        with contextlib.suppress(Exception):
            runtime.stop()
        raise


def rollback(locked=False, production=PRODUCTION, beta=BETA, runtime=None):
    beta = safe_path(beta)
    with contextlib.ExitStack() as stack:
        if not locked:
            stack.enter_context(lock(beta))
        state = read_state(beta)
        if not state:
            raise RuntimeError('No Beta refresh rollback journal exists')
        return restore(beta, state, runtime or DockerRuntime(beta))


def refresh(candidate=None, locked=False, production=PRODUCTION, beta=BETA, runtime=None):
    production, beta = safe_path(production), safe_path(beta)
    disjoint(production, beta)
    if not production.is_dir() or not beta.is_dir():
        raise RuntimeError('Managed production and Beta roots must already exist')
    with contextlib.ExitStack() as stack:
        if not locked:
            stack.enter_context(lock(beta))
        stack.enter_context(lock(production))
        runtime = runtime or DockerRuntime(beta)
        state = read_state(beta)
        if state and state['status'] in ('preparing', 'rolling-back', 'rollback-failed'):
            restore(beta, state, runtime)
        return refresh_locked(candidate, production, beta, runtime)


def refresh_locked(candidate, production, beta, runtime):
    validate_runtime(production, beta)
    runtime.guard()
    old_release = current_release(beta)
    release = validate_release(Path(candidate) if candidate else old_release, beta) if candidate or old_release else None
    if release is None:
        raise RuntimeError('Bootstrap requires an unpacked Beta candidate release')
    source_release = current_release(production)
    if source_release is None:
        raise RuntimeError('Production has no managed deployed release')
    source_data, old_data = safe_path(production / 'data'), safe_path(beta / 'data')
    disjoint(source_data, old_data, release)
    if not safe_path(source_data / 'merak.db').is_file():
        raise RuntimeError('Production database is missing')
    if old_data.exists():
        for root, dirs, files in os.walk(old_data, followlinks=False):
            for name in dirs + files:
                safe_path(Path(root) / name)
    previous_db = old_data / 'merak.db'
    environment = bootstrap_environment(beta, previous_db.exists())
    token = f'{time.time_ns()}-{uuid.uuid4().hex[:8]}'
    stage = beta / f'refresh-stage-{token}'
    retained = beta / f'data-before-refresh-{token}'
    state = {'status': 'preparing', 'release': str(release), 'previous': str(old_release) if old_release else None,
             'had_data': old_data.exists(), 'source_release': source_release.name, 'snapshot_time': None,
             'retained_data': str(retained), 'staging': str(stage), 'failed_data': str(beta / f'data-failed-refresh-{token}')}
    stage.mkdir(mode=0o700)
    write_state(beta, state)
    stopped = False
    try:
        copy_media(source_data / 'media', stage / 'media')
        snapshot_command('snapshot', '--source', source_data / 'merak.db', '--destination', stage / 'merak.db')
        details = json.loads((stage / 'merak.db.snapshot.json').read_text())
        state['snapshot_time'] = details['snapshot_time']
        copy_media(source_data / 'media', stage / 'media')
        # Persist intent before stopping so an interrupted process is recoverable.
        write_state(beta, state)
        stopped = True
        runtime.stop()
        runtime.own(stage)
        runtime.migrate(release, stage)
        migrations = verify_migrations(release, stage / 'merak.db')
        # Only this transaction's isolated migration backups contain unsanitized source credentials.
        backups = safe_path(stage / 'refresh-migration-backups')
        if backups.exists():
            shutil.rmtree(backups)
        manifest = stage / 'media-manifest.json'
        args = ['sanitize', '--database', stage / 'merak.db', '--manifest', manifest]
        if previous_db.exists():
            args.extend(['--previous-beta', previous_db])
        snapshot_command(*args, environment=environment)
        snapshot_command('verify', '--database', stage / 'merak.db', '--media-dir', stage / 'media', '--manifest', manifest)
        source_metadata = json.loads(safe_path(source_release / 'release.json').read_text())
        release_metadata = json.loads((release / 'release.json').read_text())
        source_revision = source_metadata.get('commit')
        if not source_revision:
            match = re.search(r'(?:^|-)([0-9a-f]{12,40})(?:-|$)', source_release.name)
            if not match:
                raise RuntimeError('Production release has no verifiable source revision')
            source_revision = match.group(1)
        metadata = {'environment': 'beta', 'snapshotAt': details['snapshot_time'], 'sourceRevision': source_revision,
                    'revision': release_metadata['commit'], 'builtAt': release_metadata.get('builtAt'), 'migrations': migrations}
        (stage / 'beta-snapshot.json').write_text(json.dumps(metadata) + '\n')
        runtime.own(stage)
        if old_data.exists():
            old_data.rename(retained)
        stage.rename(old_data)
        switch(beta, release)
        runtime.start()
        if not runtime.healthy():
            raise RuntimeError('Refreshed Beta failed loopback API/media health verification')
        state['status'] = 'healthy'
        write_state(beta, state)
        return state
    except BaseException:
        if stopped:
            restore(beta, state, runtime)
        else:
            state['status'] = 'failed-before-stop'
            write_state(beta, state)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--candidate', type=Path)
    action.add_argument('--rollback', action='store_true')
    parser.add_argument('--lock-held', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error('Run on the deployment host using sudo')
    os.umask(0o077)
    state = rollback(locked=args.lock_held) if args.rollback else refresh(candidate=args.candidate, locked=args.lock_held)
    print(json.dumps(state, indent=2))


if __name__ == '__main__':
    main()
