import hashlib
import hmac
import importlib.util
import contextlib
import json
import io
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from test_beta_snapshot import fixture

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/beta-refresh-data.py'
spec = importlib.util.spec_from_file_location('beta_refresh', SCRIPT)
refresh = importlib.util.module_from_spec(spec)
spec.loader.exec_module(refresh)


class Runtime:
    def __init__(self):
        self.calls = []
        self.fail_migration = False
        self.fail_activation = False
        self.incomplete_migration = False

    def guard(self):
        self.calls.append('guard')

    def stop(self):
        self.calls.append('stop')

    def start(self):
        self.calls.append('start')

    def own(self, path):
        pass

    def migrate(self, release, stage):
        self.calls.append('migrate')
        if self.fail_migration:
            raise RuntimeError('migration failed')
        backup = stage / 'refresh-migration-backups'
        backup.mkdir()
        (backup / 'before.db').write_bytes(b'unsanitized credentials')
        if not self.incomplete_migration:
            with contextlib.closing(sqlite3.connect(stage / 'merak.db')) as db:
                db.execute("INSERT INTO payload_migrations(name,batch) VALUES ('candidate',2)")
                db.commit()

    def healthy(self):
        self.calls.append('health')
        if self.fail_activation:
            self.fail_activation = False
            return False
        return True


class RefreshTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name).resolve()
        self.prod, self.beta = self.root / 'prod', self.root / 'beta'
        self.runtime = Runtime()
        for base, secret in ((self.prod, 'prod-secret'), (self.beta, 'beta-secret')):
            (base / 'releases').mkdir(parents=True)
            (base / 'data/media').mkdir(parents=True)
            env = f'PAYLOAD_SECRET={secret}\nMERAK_DATA_DIR=/data\n'
            if base == self.beta:
                env += 'SITE_ENV=beta\nSERVER_URL=https://beta.merakt.cn\nHOSTNAME=127.0.0.1\nPORT=3100\n'
            (base / 'runtime.env').write_text(env)
            db = fixture(base / 'data/merak.db')
            db.execute('DELETE FROM payload_migrations')
            db.execute("INSERT INTO payload_migrations(name,batch) VALUES ('base',1)")
            if base == self.beta:
                db.execute("UPDATE users SET hash='independent-beta-hash',salt='beta-salt'")
                db.execute("UPDATE feature_flags_flags SET key='beta-only',beta=0")
            db.commit()
            db.close()
            (base / 'data/media/photo.webp').write_bytes(b'1234')
            (base / 'data/media/photo-480.webp').write_bytes(b'12')
        self.old = self.release(self.beta, 'old', ['base'])
        self.source = self.release(self.prod, 'source', ['base'], 'production')
        (self.beta / 'current').symlink_to(self.old)
        (self.prod / 'current').symlink_to(self.source)
        self.candidate = self.release(self.beta, 'candidate', ['base', 'candidate'])
        self.original = (self.beta / 'data/merak.db').read_bytes()
        self.production_original = (self.prod / 'data/merak.db').read_bytes()

    def tearDown(self):
        self.temp.cleanup()

    def release(self, base, name, migrations, environment='beta'):
        path = base / 'releases' / name
        path.mkdir()
        for file in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs'):
            (path / file).write_text('')
        (path / 'release.json').write_text(json.dumps({'environment': environment, 'commit': name,
                                                     'builtAt': '2026-11-16T00:00:00Z', 'migrations': migrations}))
        return path

    def run_refresh(self):
        return refresh.refresh(self.candidate, production=self.prod, beta=self.beta, runtime=self.runtime)

    def assert_restored(self):
        self.assertEqual((self.beta / 'current').resolve(), self.old)
        self.assertEqual((self.beta / 'data/merak.db').read_bytes(), self.original)
        self.assertEqual((self.prod / 'data/merak.db').read_bytes(), self.production_original)

    def test_refresh_preserves_beta_users_flags_and_records_source(self):
        state = self.run_refresh()
        self.assertEqual(state['status'], 'healthy')
        self.assertEqual(self.runtime.calls[0], 'guard')
        metadata = json.loads((self.beta / 'data/beta-snapshot.json').read_text())
        self.assertEqual(metadata['sourceRevision'], 'source')
        self.assertEqual(metadata['revision'], 'candidate')
        self.assertEqual(metadata['migrations'], ['base', 'candidate'])
        self.assertTrue(metadata['snapshotAt'])
        self.assertFalse((self.beta / 'data/refresh-migration-backups').exists())
        with contextlib.closing(sqlite3.connect(self.beta / 'data/merak.db')) as db:
            self.assertEqual(db.execute('SELECT hash FROM users').fetchone()[0], 'independent-beta-hash')
            self.assertEqual(db.execute('SELECT key,beta FROM feature_flags_flags').fetchone(), ('beta-only', 0))
        self.assertEqual((self.prod / 'data/merak.db').read_bytes(), self.production_original)
        self.assertNotEqual(os.stat(self.prod / 'data/media/photo.webp').st_ino,
                            os.stat(self.beta / 'data/media/photo.webp').st_ino)

    def test_explicit_rollback_restores_matched_release_and_data(self):
        self.run_refresh()
        result = refresh.rollback(beta=self.beta, runtime=self.runtime)
        self.assertEqual(result['status'], 'rolled-back')
        self.assert_restored()
        refresh.rollback(beta=self.beta, runtime=self.runtime)
        self.assert_restored()

    def test_missing_media_restores_previous_beta(self):
        (self.prod / 'data/media/photo.webp').unlink()
        with self.assertRaises(Exception):
            self.run_refresh()
        self.assert_restored()
        self.assertEqual(refresh.read_state(self.beta)['status'], 'rolled-back')

    def test_wrong_runtime_or_candidate_rejected_before_stop(self):
        path = self.beta / 'runtime.env'
        path.write_text(path.read_text().replace('PORT=3100', 'PORT=3000'))
        with self.assertRaisesRegex(RuntimeError, 'runtime'):
            self.run_refresh()
        self.assertEqual(self.runtime.calls, [])
        path.write_text(path.read_text().replace('PORT=3000', 'PORT=3100'))
        metadata = self.candidate / 'release.json'
        metadata.write_text(metadata.read_text().replace('"beta"', '"production"'))
        with self.assertRaisesRegex(RuntimeError, 'environment'):
            self.run_refresh()
        self.assertNotIn('stop', self.runtime.calls)
        self.assert_restored()

    def test_failed_or_incomplete_migration_rolls_back(self):
        for failure in ('fail_migration', 'incomplete_migration'):
            with self.subTest(failure=failure):
                setattr(self.runtime, failure, True)
                with self.assertRaises(RuntimeError):
                    self.run_refresh()
                self.assert_restored()
                setattr(self.runtime, failure, False)

    def test_failed_activation_restores_old_release_and_data(self):
        self.runtime.fail_activation = True
        with self.assertRaisesRegex(RuntimeError, 'health'):
            self.run_refresh()
        self.assert_restored()

    def test_interrupted_after_data_install_recovers_before_next_refresh(self):
        state = self.run_refresh()
        state['status'] = 'preparing'
        refresh.write_state(self.beta, state)
        self.runtime.fail_migration = True
        with self.assertRaisesRegex(RuntimeError, 'migration failed'):
            self.run_refresh()
        self.assert_restored()

    def test_interrupted_between_old_data_move_and_install_recovers(self):
        state = self.run_refresh()
        (self.beta / 'data').rename(state['staging'])
        state['status'] = 'preparing'
        refresh.write_state(self.beta, state)
        refresh.rollback(beta=self.beta, runtime=self.runtime)
        self.assert_restored()

    def test_bootstrap_reads_private_credentials_without_inheriting_parent(self):
        import shutil
        (self.beta / 'current').unlink()
        shutil.rmtree(self.beta / 'data')
        credentials = self.beta / 'bootstrap.env'
        credentials.write_text('BETA_ADMIN_EMAIL=bootstrap@example.test\nBETA_ADMIN_PASSWORD=independent-bootstrap-password\n')
        credentials.chmod(0o600)
        with patch.dict(os.environ, {'BETA_ADMIN_EMAIL': 'wrong@example.test', 'BETA_ADMIN_PASSWORD': 'wrong-password'}):
            self.run_refresh()
        with contextlib.closing(sqlite3.connect(self.beta / 'data/merak.db')) as db:
            self.assertEqual(db.execute('SELECT email FROM users').fetchone()[0], 'bootstrap@example.test')
        refresh.rollback(beta=self.beta, runtime=self.runtime)
        self.assertFalse((self.beta / 'current').exists())
        self.assertFalse((self.beta / 'data').exists())

    def test_legacy_production_manifest_derives_truthful_short_revision(self):
        renamed = self.source.with_name('20261116T000000-abcdef123456-release')
        self.source.rename(renamed)
        (self.prod / 'current').unlink()
        (self.prod / 'current').symlink_to(renamed)
        (renamed / 'release.json').write_text(json.dumps({'migrations': ['base']}))
        self.run_refresh()
        metadata = json.loads((self.beta / 'data/beta-snapshot.json').read_text())
        self.assertEqual(metadata['sourceRevision'], 'abcdef123456')

    def test_interrupted_current_switch_is_recoverable(self):
        self.run_refresh()
        (self.beta / 'current-refresh-next').symlink_to(self.candidate)
        refresh.rollback(beta=self.beta, runtime=self.runtime)
        self.assert_restored()
        self.assertFalse((self.beta / 'current-refresh-next').is_symlink())

    def test_loopback_health_checks_public_media_and_snapshot_identity(self):
        with contextlib.closing(sqlite3.connect(self.beta / 'data/merak.db')) as db:
            db.execute("UPDATE media SET visibility='public'")
            db.commit()
        expected = {'revision': 'old', 'snapshotAt': '2026-11-16T00:00:00Z', 'migrations': ['base']}
        (self.beta / 'data/beta-snapshot.json').write_text(json.dumps(expected))
        seen = []

        def response(req, **kwargs):
            url = req.full_url if hasattr(req, 'full_url') else req
            seen.append(url)
            if '/api/flights?' in url:
                body, content_type = json.dumps({'docs': []}).encode(), 'application/json'
            elif url.endswith('/api/beta/version'):
                expected_token = hmac.new(b'beta-secret', b'beta-version-health', hashlib.sha256).hexdigest()
                self.assertEqual(req.get_header('X-beta-version-token'), expected_token)
                body, content_type = json.dumps(expected).encode(), 'application/json'
            elif url.endswith('photo-480.webp'):
                body, content_type = b'12', 'image/webp'
            else:
                body, content_type = b'1234', 'image/webp'
            stream = io.BytesIO(body)
            stream.status = 200
            stream.headers = {'Content-Type': content_type}
            return stream

        with patch.object(refresh.urllib.request, 'build_opener') as factory:
            factory.return_value.open.side_effect = response
            self.assertTrue(refresh.DockerRuntime(self.beta).healthy())
        self.assertTrue(any(url.endswith('/photo.webp') for url in seen))
        self.assertTrue(any(url.endswith('/photo-480.webp') for url in seen))
        self.assertTrue(any(url.endswith('/api/beta/version') for url in seen))

    def test_migration_container_has_writable_payload_cache_and_private_backup(self):
        runtime = refresh.DockerRuntime(self.beta)
        with patch.object(refresh, 'run') as command, patch.object(refresh.subprocess, 'run') as probe:
            probe.return_value.returncode = 0
            runtime.migrate(self.candidate, self.beta / 'stage')
        args = command.call_args_list[0].args
        self.assertTrue((self.candidate / '.data').is_dir())
        self.assertIn('/app/.data:rw,uid=1000,gid=1000,mode=0700', args)
        self.assertIn('MERAK_BACKUP_DIR=/data/refresh-migration-backups', args)
        self.assertIn(f'{self.candidate}:/app:ro', args)


if __name__ == '__main__':
    unittest.main()
