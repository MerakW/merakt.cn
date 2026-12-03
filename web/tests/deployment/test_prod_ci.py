import hashlib
import importlib.util
import io
import os
from pathlib import Path
import stat
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
REPO = ROOT.parent
WORKFLOW = REPO / '.github/workflows/prod-deploy.yml'


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


prod_ci = load_module('prod_ci_deploy', ROOT / 'scripts/prod-ci-deploy.py')
deploy = load_module('merak_deploy_prod_smoke', ROOT / 'scripts/deploy.py')


class ProdCITests(unittest.TestCase):
    def setUp(self):
        self.valid_env = {
            'PROD_SSH_HOST': 'merakt.example.com',
            'PROD_SSH_USER': 'merak-prod-ci',
            'PROD_SSH_KEY': '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----',
            'PROD_SSH_KNOWN_HOSTS': 'merakt.example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITest',
        }

    def test_ensure_manual_trigger_blocks_non_dispatch_events_unless_dry_run(self):
        prod_ci.ensure_manual_trigger('workflow_dispatch', dry_run=False)
        prod_ci.ensure_manual_trigger('', dry_run=False)
        prod_ci.ensure_manual_trigger('push', dry_run=True)
        for bad_event in ('push', 'pull_request', 'schedule'):
            with self.subTest(event=bad_event):
                with self.assertRaisesRegex(RuntimeError, 'workflow_dispatch'):
                    prod_ci.ensure_manual_trigger(bad_event, dry_run=False)

    def test_parse_ssh_config_dry_run_and_missing_or_invalid_secrets(self):
        self.assertIsNone(prod_ci.parse_ssh_config({}, dry_run=True))
        self.assertIsNone(prod_ci.parse_ssh_config({'PROD_DRY_RUN': 'true'}))

        with self.assertRaisesRegex(ValueError, 'PROD_SSH_HOST'):
            prod_ci.parse_ssh_config({})

        partial = {
            'PROD_SSH_HOST': self.valid_env['PROD_SSH_HOST'],
            'PROD_SSH_USER': self.valid_env['PROD_SSH_USER'],
        }
        with self.assertRaisesRegex(ValueError, 'PROD_SSH_KNOWN_HOSTS'):
            prod_ci.parse_ssh_config(partial)

        parsed = prod_ci.parse_ssh_config(self.valid_env)
        self.assertEqual(parsed['port'], 22)
        custom = prod_ci.parse_ssh_config({**self.valid_env, 'PROD_SSH_PORT': '2222'})
        self.assertEqual(custom['port'], 2222)

        for key, bad_value in (
            ('PROD_SSH_HOST', '-oProxyCommand=id'),
            ('PROD_SSH_HOST', 'bad host'),
            ('PROD_SSH_USER', '-root'),
            ('PROD_SSH_PORT', '0'),
            ('PROD_SSH_PORT', '70000'),
            ('PROD_SSH_PORT', 'abc'),
        ):
            with self.subTest(key=key, bad_value=bad_value):
                with self.assertRaises(ValueError):
                    prod_ci.parse_ssh_config({**self.valid_env, key: bad_value})

    def test_build_source_archive_uses_production_env_and_writes_tar_xz(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            seen = {}

            def fake_package(cmd, check, text, env):
                seen['cmd'] = cmd
                seen['env'] = env
                out = Path(cmd[cmd.index('--output') + 1])
                gz_path = out / 'merak-source.tar.gz'
                with tarfile.open(gz_path, 'w:gz') as stream:
                    payload = b'{"name":"merak"}'
                    info = tarfile.TarInfo('package.json')
                    info.size = len(payload)
                    info.mode = 0o644
                    stream.addfile(info, io.BytesIO(payload))
                return subprocess.CompletedProcess(cmd, 0)

            with patch.object(prod_ci.subprocess, 'run', side_effect=fake_package):
                archive, archive_digest = prod_ci.build_source_archive(ROOT, root, deploy_mod=deploy)

            self.assertIn('--source-only', seen['cmd'])
            self.assertEqual(seen['env']['SITE_ENV'], 'production')
            self.assertEqual(seen['env']['SERVER_URL'], 'https://merakt.cn')
            self.assertEqual(archive.name, 'merak-source.tar.xz')
            self.assertEqual(archive_digest, hashlib.sha256(archive.read_bytes()).hexdigest())
            self.assertFalse((root / 'source-stage/merak-source.tar.gz').exists())

    def test_upload_and_activate_retries_scp_targets_production_and_cleans_up(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / 'merak-source.tar.xz'
            archive.write_bytes(b'xz-prod-bytes')
            digest = hashlib.sha256(b'xz-prod-bytes').hexdigest()
            config = prod_ci.parse_ssh_config({**self.valid_env, 'PROD_SSH_PORT': '2222'})
            commit = 'f' * 40
            calls = []
            scp_attempts = 0

            def fake_run(cmd, **kwargs):
                nonlocal scp_attempts
                calls.append(cmd)
                if cmd[0] == 'scp':
                    scp_attempts += 1
                    if scp_attempts == 1:
                        raise subprocess.CalledProcessError(1, cmd)
                return subprocess.CompletedProcess(cmd, 0)

            shared = prod_ci.load_beta_ci_module()
            with patch.object(prod_ci.subprocess, 'run', side_effect=fake_run):
                prod_ci.upload_and_activate(
                    ROOT, archive, digest, '20261130-001000-ffffffffffff-01',
                    config, commit=commit, retry_delay=0, shared=shared,
                )

            self.assertEqual(scp_attempts, 2)
            self.assertEqual(len(calls), 5)
            self.assertIn('/tmp/merak-upload-prod-', calls[0][-1])
            activate_cmd = calls[3][-1]
            self.assertIn('/usr/bin/python3', activate_cmd)
            self.assertIn('--env production', activate_cmd)
            self.assertIn('--site-url https://merakt.cn', activate_cmd)
            self.assertIn('--source', activate_cmd)
            self.assertIn(f'--commit {commit}', activate_cmd)
            self.assertTrue(calls[4][-1].startswith('rm -rf /tmp/merak-upload-prod-'))

            calls_fail = []

            def fail_activate(cmd, **kwargs):
                calls_fail.append(cmd)
                if cmd[0] == 'ssh' and 'deploy-target.py' in cmd[-1]:
                    raise subprocess.CalledProcessError(1, cmd)
                return subprocess.CompletedProcess(cmd, 0)

            with patch.object(prod_ci.subprocess, 'run', side_effect=fail_activate):
                with self.assertRaises(subprocess.CalledProcessError):
                    prod_ci.upload_and_activate(
                        ROOT, archive, digest, '20261130-001000-ffffffffffff-02',
                        config, commit=commit, retry_delay=0, shared=shared,
                    )
            activate_calls = [c for c in calls_fail if c[0] == 'ssh' and 'deploy-target.py' in c[-1]]
            self.assertEqual(len(activate_calls), 1)
            self.assertTrue(calls_fail[-1][-1].startswith('rm -rf /tmp/merak-upload-prod-'))

    def test_upload_and_activate_retries_transient_mkdir_ssh_disconnect(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / 'merak-source.tar.xz'
            archive.write_bytes(b'xz-prod-bytes')
            digest = hashlib.sha256(b'xz-prod-bytes').hexdigest()
            config = prod_ci.parse_ssh_config(self.valid_env)
            shared = prod_ci.load_beta_ci_module()
            mkdir_attempts = 0

            def fake_run(cmd, **kwargs):
                nonlocal mkdir_attempts
                if cmd[0] == 'ssh' and 'mkdir' in cmd[-1]:
                    mkdir_attempts += 1
                    if mkdir_attempts == 1:
                        raise subprocess.CalledProcessError(255, cmd)
                return subprocess.CompletedProcess(cmd, 0)

            with patch.object(prod_ci.subprocess, 'run', side_effect=fake_run):
                prod_ci.upload_and_activate(
                    ROOT, archive, digest, '20261203-124500-ffffffffffff-09',
                    config, commit='f' * 40, retry_delay=0, shared=shared,
                )

            self.assertEqual(mkdir_attempts, 2)

    def test_write_step_summary_records_metadata_without_secrets(self):
        with tempfile.TemporaryDirectory() as temporary:
            summary = Path(temporary) / 'summary.md'
            prod_ci.write_step_summary(
                summary,
                commit='1' * 40,
                release_id='20261130-001000-111111111111-ab12',
                archive_digest='2' * 64,
                mode='deployed',
            )
            content = summary.read_text(encoding='utf-8')
            self.assertIn('Production Deploy', content)
            self.assertIn('`deployed`', content)
            self.assertIn('https://merakt.cn', content)
            self.assertIn('1' * 40, content)
            self.assertIn('2' * 64, content)
            self.assertNotIn('BEGIN OPENSSH', content)

    @unittest.skipUnless(WORKFLOW.is_file(), 'workflow file is outside standalone test package')
    def test_prod_deploy_workflow_is_manual_only_and_safe(self):
        text = WORKFLOW.read_text(encoding='utf-8')
        lines = text.splitlines()

        self.assertRegex(text, r'(?ms)^on:\n\s+workflow_dispatch:\n.*?^\s+ref:\n.*?^\s+dry_run:')
        self.assertNotRegex(text, r'(?m)^\s*push:')
        self.assertNotRegex(text, r'(?m)^\s*pull_request:')
        self.assertNotRegex(text, r'(?m)^\s*schedule:')
        self.assertRegex(text, r'(?ms)^permissions:\n\s+contents:\s+read\s*$')
        self.assertRegex(text, r'(?ms)^concurrency:\n\s+group:\s+prod-deploy\n\s+cancel-in-progress:\s+false\s*$')
        self.assertRegex(text, r'(?ms)^\s+environment:\n\s+name:\s+Production\n\s+url:\s+https://merakt\.cn\s*$')

        for index, line in enumerate(lines):
            stripped = line.lstrip()
            if stripped.startswith('run:'):
                self.assertNotIn('${{', line)
                indent = len(line) - len(stripped)
                if stripped in ('run: |', 'run: >', 'run: |-', 'run: >-'):
                    for follow in lines[index + 1:]:
                        if not follow.strip():
                            continue
                        if len(follow) - len(follow.lstrip()) <= indent:
                            break
                        self.assertNotIn('${{', follow)

        self.assertIn('DEPLOY_BARK_KEY: ${{ secrets.DEPLOY_BARK_KEY }}', text)
        self.assertIn('DEPLOY_NOTIFY_EMAIL: ${{ secrets.DEPLOY_NOTIFY_EMAIL }}', text)

    def test_main_notifies_on_deployed_success_and_failure_but_skips_dry_run(self):
        events = []

        class FakeNotify:
            @staticmethod
            def read_commit_subject(repo, commit):
                return 'test subject'

            @staticmethod
            def notify_deploy(event, env=None):
                events.append(event)
                return {'bark': 'sent', 'email': 'skipped', 'errors': []}

        class FakeShared:
            @staticmethod
            def is_truthy(val):
                return str(val or '').strip().lower() in ('1', 'true', 'yes')

            @staticmethod
            def resolve_commit(repo, supplied=None):
                return 'a' * 40

            @staticmethod
            def verify_source(web):
                return None

        with (
            patch.object(prod_ci, 'load_beta_ci_module', return_value=FakeShared()),
            patch.object(prod_ci, 'load_notify_module', return_value=FakeNotify()),
            patch.object(prod_ci, 'build_source_archive', return_value=(Path('/tmp/fake.tar.xz'), 'b' * 64)),
            patch.object(prod_ci, 'upload_and_activate'),
            patch.object(prod_ci.Path, 'stat', return_value=type('S', (), {'st_size': 2048})()),
            patch.dict(os.environ, {**self.valid_env, 'GITHUB_EVENT_NAME': 'workflow_dispatch'}, clear=True),
            patch('sys.argv', ['prod-ci-deploy.py']),
        ):
            prod_ci.main()

        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]['environment'], 'production')
        self.assertEqual(events[0]['status'], 'success')

        events.clear()
        with (
            patch.object(prod_ci, 'load_beta_ci_module', return_value=FakeShared()),
            patch.object(prod_ci, 'load_notify_module', return_value=FakeNotify()),
            patch.object(prod_ci, 'build_source_archive', return_value=(Path('/tmp/fake.tar.xz'), 'b' * 64)),
            patch.object(prod_ci, 'upload_and_activate', side_effect=RuntimeError('ssh failed')),
            patch.object(prod_ci.Path, 'stat', return_value=type('S', (), {'st_size': 2048})()),
            patch.dict(os.environ, {**self.valid_env, 'GITHUB_EVENT_NAME': 'workflow_dispatch'}, clear=True),
            patch('sys.argv', ['prod-ci-deploy.py']),
        ):
            with self.assertRaisesRegex(RuntimeError, 'ssh failed'):
                prod_ci.main()

        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]['status'], 'failed')
        self.assertIn('ssh failed', events[0]['error'])

        events.clear()
        with (
            patch.object(prod_ci, 'load_beta_ci_module', return_value=FakeShared()),
            patch.object(prod_ci, 'load_notify_module', return_value=FakeNotify()),
            patch.object(prod_ci, 'build_and_verify_dry_run', return_value=(Path('/tmp/fake.tar.gz'), 'c' * 64)),
            patch.dict(os.environ, {'PROD_DRY_RUN': 'true'}, clear=True),
            patch('sys.argv', ['prod-ci-deploy.py']),
        ):
            prod_ci.main()

        self.assertEqual(events, [])


if __name__ == '__main__':
    unittest.main()
