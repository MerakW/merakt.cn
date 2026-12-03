from email.message import Message
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import urllib.error

ROOT = Path(__file__).resolve().parents[2]
REPO = ROOT.parent
WORKFLOW = REPO / '.github/workflows/beta-deploy.yml'


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


beta_ci = load_module('beta_ci_deploy', ROOT / 'scripts/beta-ci-deploy.py')
deploy = load_module('merak_deploy_smoke', ROOT / 'scripts/deploy.py')


class FakeHTTPResponse:
    def __init__(self, status, body, headers=None):
        self.status = status
        self._body = body.encode('utf-8') if isinstance(body, str) else body
        self.headers = Message()
        for key, value in (headers or {}).items():
            self.headers[key] = value

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class BetaCITests(unittest.TestCase):
    def setUp(self):
        self.valid_env = {
            'BETA_SSH_HOST': 'beta-host.example.com',
            'BETA_SSH_USER': 'deployer',
            'BETA_SSH_KEY': '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----',
            'BETA_SSH_KNOWN_HOSTS': 'beta-host.example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITest',
        }

    def test_parse_ssh_config_dry_run_skips_secrets(self):
        self.assertIsNone(beta_ci.parse_ssh_config({}, dry_run=True, event_name='workflow_dispatch'))
        self.assertIsNone(beta_ci.parse_ssh_config({'BETA_DRY_RUN': '1'}, event_name='workflow_dispatch'))
        self.assertIsNone(beta_ci.parse_ssh_config({'BETA_DRY_RUN': 'true'}, event_name='push'))

    def test_parse_ssh_config_handles_missing_secrets_by_event(self):
        stdout = io.StringIO()
        with patch('sys.stdout', stdout):
            self.assertIsNone(beta_ci.parse_ssh_config({}, event_name='push'))
        self.assertIn('::warning::', stdout.getvalue())

        for event in ('workflow_dispatch', ''):
            with self.subTest(event=event):
                with self.assertRaisesRegex(ValueError, 'BETA_SSH_HOST'):
                    beta_ci.parse_ssh_config({}, event_name=event)

    def test_parse_ssh_config_rejects_partial_secrets(self):
        partial = {
            'BETA_SSH_HOST': self.valid_env['BETA_SSH_HOST'],
            'BETA_SSH_USER': self.valid_env['BETA_SSH_USER'],
        }
        for event in ('push', 'workflow_dispatch'):
            with self.subTest(event=event):
                with self.assertRaisesRegex(ValueError, 'BETA_SSH_KNOWN_HOSTS'):
                    beta_ci.parse_ssh_config(partial, event_name=event)

    def test_parse_ssh_config_validates_host_user_and_port(self):
        parsed = beta_ci.parse_ssh_config(self.valid_env)
        self.assertEqual(parsed['port'], 22)
        custom = beta_ci.parse_ssh_config({**self.valid_env, 'BETA_SSH_PORT': '2222'})
        self.assertEqual(custom['port'], 2222)

        for key, bad_value in (
            ('BETA_SSH_HOST', '-oProxyCommand=id'),
            ('BETA_SSH_HOST', 'bad host'),
            ('BETA_SSH_HOST', 'user@host'),
            ('BETA_SSH_USER', '-root'),
            ('BETA_SSH_USER', 'bad user'),
            ('BETA_SSH_PORT', '0'),
            ('BETA_SSH_PORT', '70000'),
            ('BETA_SSH_PORT', 'abc'),
            ('BETA_SSH_PORT', '²'),
        ):
            with self.subTest(key=key, bad_value=bad_value):
                with self.assertRaises(ValueError):
                    beta_ci.parse_ssh_config({**self.valid_env, key: bad_value})

    def test_write_private_file_enforces_mode_0600_and_trailing_newline(self):
        with tempfile.TemporaryDirectory() as temporary:
            target = Path(temporary) / 'id_key'
            beta_ci.write_private_file(target, 'line1\r\nline2')
            mode = stat.S_IMODE(target.stat().st_mode)
            self.assertEqual(mode, 0o600)
            self.assertEqual(target.read_bytes(), b'line1\nline2\n')

    def test_resolve_commit_normalizes_and_validates(self):
        sha = 'A' * 40
        self.assertEqual(beta_ci.resolve_commit(REPO, sha), 'a' * 40)
        with self.assertRaises(ValueError):
            beta_ci.resolve_commit(REPO, 'not-a-sha')
        fake = subprocess.CompletedProcess(['git'], 0, stdout='b' * 40 + '\n')
        with patch.object(beta_ci.subprocess, 'run', return_value=fake):
            self.assertEqual(beta_ci.resolve_commit(REPO, ''), 'b' * 40)

    def test_upload_and_activate_retries_scp_and_locks_beta_target(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / 'merak-linux-amd64-test.tar.gz'
            archive.write_bytes(b'archive-bytes')
            digest = hashlib.sha256(b'archive-bytes').hexdigest()
            config = beta_ci.parse_ssh_config({**self.valid_env, 'BETA_SSH_PORT': '2222'})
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

            with patch.object(beta_ci.subprocess, 'run', side_effect=fake_run):
                beta_ci.upload_and_activate(ROOT, archive, digest, '20261126-120000-abcdef123456-01', config, retry_delay=0)

            self.assertEqual(scp_attempts, 2)
            # mkdir + 2 scp attempts + ssh activate + finally rm -rf
            self.assertEqual(len(calls), 5)
            for cmd in calls:
                self.assertIn('BatchMode=yes', cmd)
                self.assertIn('StrictHostKeyChecking=yes', cmd)
                self.assertIn('IdentitiesOnly=yes', cmd)
                self.assertTrue(any(part.startswith('UserKnownHostsFile=') for part in cmd))
                if cmd[0] == 'ssh':
                    self.assertIn('-p', cmd)
                    self.assertIn('2222', cmd)
                if cmd[0] == 'scp':
                    self.assertIn('-P', cmd)
                    self.assertIn('2222', cmd)
            activate_cmd = calls[3][-1]
            self.assertIn('--env beta', activate_cmd)
            self.assertIn('--site-url https://beta.merakt.cn', activate_cmd)
            self.assertTrue(calls[4][-1].startswith('rm -rf /tmp/merak-upload-beta-'))

    def test_upload_and_activate_retries_transient_mkdir_ssh_disconnect(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / 'merak-linux-amd64-test.tar.gz'
            archive.write_bytes(b'archive-bytes')
            digest = hashlib.sha256(b'archive-bytes').hexdigest()
            config = beta_ci.parse_ssh_config(self.valid_env)
            mkdir_attempts = 0

            def fake_run(cmd, **kwargs):
                nonlocal mkdir_attempts
                if cmd[0] == 'ssh' and 'mkdir' in cmd[-1]:
                    mkdir_attempts += 1
                    if mkdir_attempts == 1:
                        raise subprocess.CalledProcessError(255, cmd)
                return subprocess.CompletedProcess(cmd, 0)

            with patch.object(beta_ci.subprocess, 'run', side_effect=fake_run):
                beta_ci.upload_and_activate(ROOT, archive, digest, '20261203-124500-abcdef123456-09', config, retry_delay=0)

            self.assertEqual(mkdir_attempts, 2)

    def test_upload_and_activate_cleans_up_without_retrying_activation(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / 'merak-linux-amd64-test.tar.gz'
            archive.write_bytes(b'archive-bytes')
            digest = hashlib.sha256(b'archive-bytes').hexdigest()
            config = beta_ci.parse_ssh_config(self.valid_env)
            calls = []

            def fake_run(cmd, **kwargs):
                calls.append(cmd)
                if cmd[0] == 'ssh' and 'deploy-target.py' in cmd[-1]:
                    raise subprocess.CalledProcessError(1, cmd)
                return subprocess.CompletedProcess(cmd, 0)

            with patch.object(beta_ci.subprocess, 'run', side_effect=fake_run):
                with self.assertRaises(subprocess.CalledProcessError):
                    beta_ci.upload_and_activate(ROOT, archive, digest, '20261126-120000-abcdef123456-02', config, retry_delay=0)

            activate_calls = [c for c in calls if c[0] == 'ssh' and 'deploy-target.py' in c[-1]]
            self.assertEqual(len(activate_calls), 1)
            self.assertTrue(calls[-1][-1].startswith('rm -rf /tmp/merak-upload-beta-'))

    def test_upload_and_activate_source_mode_passes_source_and_commit(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / 'merak-source.tar.xz'
            archive.write_bytes(b'xz-bytes')
            digest = hashlib.sha256(b'xz-bytes').hexdigest()
            config = beta_ci.parse_ssh_config(self.valid_env)
            calls = []

            def fake_run(cmd, **kwargs):
                calls.append(cmd)
                return subprocess.CompletedProcess(cmd, 0)

            with self.assertRaisesRegex(ValueError, 'Invalid commit'):
                beta_ci.upload_and_activate(
                    ROOT, archive, digest, '20261129-120000-abcdef123456-03', config,
                    retry_delay=0, commit='short', source_mode=True,
                )

            with patch.object(beta_ci.subprocess, 'run', side_effect=fake_run):
                beta_ci.upload_and_activate(
                    ROOT, archive, digest, '20261129-120000-abcdef123456-03', config,
                    retry_delay=0, commit='a' * 40, source_mode=True,
                )

            activate_cmd = next(c[-1] for c in calls if c[0] == 'ssh' and 'deploy-target.py' in c[-1])
            self.assertIn('/usr/bin/python3', activate_cmd)
            self.assertIn('--source', activate_cmd)
            self.assertIn(f"--commit {'a' * 40}", activate_cmd)
            self.assertIn('--env beta', activate_cmd)
            self.assertIn('--site-url https://beta.merakt.cn', activate_cmd)

    def test_verify_source_runs_node_and_python_checks(self):
        calls = []

        def fake_run(cmd, cwd=None, check=False, text=False, env=None):
            calls.append((cmd, cwd, env))
            return subprocess.CompletedProcess(cmd, 0)

        with patch.object(beta_ci.subprocess, 'run', side_effect=fake_run):
            beta_ci.verify_source(ROOT)

        self.assertEqual(len(calls), 6)
        self.assertTrue(all(cwd == str(ROOT) for _, cwd, _ in calls))
        self.assertEqual(calls[0][0][:2], ['npm', 'ci'])
        self.assertEqual(calls[1][0], ['npm', 'run', 'typecheck'])
        self.assertEqual(calls[2][0], ['npm', 'test'])
        self.assertEqual(calls[2][2]['SITE_ENV'], 'production')
        self.assertEqual(calls[3][0], ['npm', 'run', 'test:flight-worker'])
        self.assertEqual(calls[3][2]['SITE_ENV'], 'production')
        self.assertIn('tests/deployment', calls[4][0])
        self.assertIn('test_beta_*.py', calls[5][0])

    def test_build_source_archive_converts_tar_gz_to_tar_xz_with_digest(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            seen = {}

            def fake_package(cmd, check, text, env):
                seen['cmd'] = cmd
                seen['env'] = env
                out = Path(cmd[cmd.index('--output') + 1])
                gz_path = out / 'merak-source.tar.gz'
                with tarfile.open(gz_path, 'w:gz') as stream:
                    for rel, payload, mode in (
                        ('package.json', b'{"name":"merak"}', 0o644),
                        ('scripts/run.sh', b'#!/bin/sh\necho ok\n', 0o755),
                    ):
                        info = tarfile.TarInfo(rel)
                        info.size = len(payload)
                        info.mode = mode
                        stream.addfile(info, io.BytesIO(payload))
                return subprocess.CompletedProcess(cmd, 0)

            with patch.object(beta_ci.subprocess, 'run', side_effect=fake_package):
                archive, archive_digest = beta_ci.build_source_archive(ROOT, root, deploy_mod=deploy)

            self.assertIn('--source-only', seen['cmd'])
            self.assertEqual(seen['env']['SITE_ENV'], 'beta')
            self.assertEqual(seen['env']['SERVER_URL'], 'https://beta.merakt.cn')
            self.assertEqual(archive.name, 'merak-source.tar.xz')
            self.assertEqual(archive_digest, hashlib.sha256(archive.read_bytes()).hexdigest())
            self.assertFalse((root / 'source-stage/merak-source.tar.gz').exists())
            with tarfile.open(archive, 'r:xz') as stream:
                members = {m.name: m for m in stream.getmembers()}
                self.assertEqual(stream.extractfile(members['package.json']).read(), b'{"name":"merak"}')
                self.assertEqual(stat.S_IMODE(members['scripts/run.sh'].mode), 0o755)

    def test_smoke_verifies_beta_noindex_and_robots_without_looping(self):
        with tempfile.TemporaryDirectory() as temporary:
            temp = Path(temporary)
            archive = temp / 'release.tar.gz'
            archive.write_bytes(b'unused')

            class FakeTar:
                def __enter__(self):
                    return self

                def __exit__(self, *args):
                    return False

                def getmembers(self):
                    return []

                def extractall(self, path):
                    return None

            def run_smoke(responses):
                opened = []

                class Opener:
                    def open(self, url, timeout=3):
                        opened.append(url)
                        path = '/' + url.split('/', 3)[3]
                        item = responses[path]
                        if isinstance(item, Exception):
                            raise item
                        return item

                smoke_dir = Path(tempfile.mkdtemp(dir=temp))
                with (
                    patch.object(deploy.tarfile, 'open', return_value=FakeTar()),
                    patch.object(deploy, 'run'),
                    patch.object(deploy, 'capture', return_value='127.0.0.1:41000'),
                    patch.object(deploy.urllib.request, 'build_opener', return_value=Opener()),
                    patch.object(deploy.subprocess, 'run'),
                ):
                    deploy.smoke(archive, smoke_dir, 'beta')
                return opened

            opened_ok = run_smoke({
                '/api/flights?limit=1': FakeHTTPResponse(200, json.dumps({'docs': []}), {'X-Robots-Tag': 'noindex, nofollow, noarchive'}),
                '/robots.txt': FakeHTTPResponse(200, 'User-agent: *\nDisallow: /\n', {'X-Robots-Tag': 'noindex, nofollow, noarchive'}),
            })
            self.assertEqual(len(opened_ok), 2)

            for bad_responses in (
                {
                    '/api/flights?limit=1': FakeHTTPResponse(200, json.dumps({'docs': []}), {}),
                    '/robots.txt': FakeHTTPResponse(200, 'User-agent: *\nDisallow: /\n', {'X-Robots-Tag': 'noindex'}),
                },
                {
                    '/api/flights?limit=1': FakeHTTPResponse(200, json.dumps({'docs': []}), {'X-Robots-Tag': 'noindex'}),
                    '/robots.txt': FakeHTTPResponse(200, 'User-agent: *\nAllow: /\n', {'X-Robots-Tag': 'noindex'}),
                },
                {
                    '/api/flights?limit=1': FakeHTTPResponse(200, json.dumps({'docs': []}), {'X-Robots-Tag': 'noindex'}),
                    '/robots.txt': urllib.error.URLError('connection refused'),
                },
            ):
                with self.subTest(bad_responses=bad_responses):
                    with self.assertRaisesRegex(RuntimeError, 'Beta 运行包预检失败'):
                        run_smoke(bad_responses)

    def test_build_and_verify_enforces_beta_env_and_sha256(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            commit = 'c' * 40
            seen = {}

            def fake_package(cmd, check, text, env):
                seen['cmd'] = cmd
                seen['env'] = env
                out = Path(cmd[cmd.index('--output') + 1])
                archive = out / 'merak-linux-amd64-test.tar.gz'
                archive.write_bytes(b'package-payload')
                digest = hashlib.sha256(b'package-payload').hexdigest()
                archive.with_suffix(archive.suffix + '.sha256').write_text(f'{digest}  {archive.name}\n', encoding='utf-8')
                return subprocess.CompletedProcess(cmd, 0)

            smoked = []
            fake_deploy = type('FakeDeploy', (), {
                'digest': staticmethod(deploy.digest),
                'smoke': staticmethod(lambda archive, smoke_root, env: smoked.append((archive.name, env))),
            })()

            with patch.object(beta_ci.subprocess, 'run', side_effect=fake_package):
                archive, archive_digest = beta_ci.build_and_verify(ROOT, commit, root, deploy_mod=fake_deploy)

            self.assertEqual(seen['env']['SITE_ENV'], 'beta')
            self.assertEqual(seen['env']['SERVER_URL'], 'https://beta.merakt.cn')
            self.assertEqual(seen['env']['NEXT_PUBLIC_LOCAL_MEDIA'], '0')
            self.assertEqual(seen['env']['GIT_SHA'], commit)
            self.assertEqual(archive_digest, hashlib.sha256(b'package-payload').hexdigest())
            self.assertEqual(smoked, [('merak-linux-amd64-test.tar.gz', 'beta')])

    def test_write_step_summary_records_metadata_without_secrets(self):
        with tempfile.TemporaryDirectory() as temporary:
            summary = Path(temporary) / 'summary.md'
            beta_ci.write_step_summary(
                summary,
                commit='d' * 40,
                release_id='20261126-120000-dddddddddddd-abcd',
                archive_digest='e' * 64,
                mode='deployed',
            )
            content = summary.read_text(encoding='utf-8')
            self.assertIn('`deployed`', content)
            self.assertIn('https://beta.merakt.cn', content)
            self.assertIn('d' * 40, content)
            self.assertIn('e' * 64, content)
            self.assertNotIn('BEGIN OPENSSH', content)

    @unittest.skipUnless(WORKFLOW.is_file(), 'workflow file is outside standalone test package')
    def test_beta_deploy_workflow_triggers_concurrency_and_safety(self):
        text = WORKFLOW.read_text(encoding='utf-8')
        lines = text.splitlines()

        self.assertRegex(text, r'(?ms)^on:\n.*?^\s+push:\n.*?^\s+branches:\n.*?^\s+-\s+main\s*$')
        self.assertRegex(text, r'(?ms)^on:\n.*?^\s+workflow_dispatch:\n.*?^\s+inputs:\n.*?^\s+ref:\n.*?^\s+dry_run:')
        self.assertRegex(text, r'(?ms)^permissions:\n\s+contents:\s+read\s*$')
        self.assertRegex(text, r'(?ms)^concurrency:\n\s+group:\s+beta-deploy\n\s+cancel-in-progress:\s+false\s*$')
        self.assertRegex(text, r'(?ms)^\s+environment:\n\s+name:\s+beta\n\s+url:\s+https://beta\.merakt\.cn\s*$')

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

    def test_main_notifies_only_when_real_beta_deploy_runs(self):
        events = []

        class FakeNotify:
            @staticmethod
            def read_commit_subject(repo, commit):
                return 'beta subject'

            @staticmethod
            def notify_deploy(event, env=None):
                events.append(event)
                return {'bark': 'sent', 'email': 'sent', 'errors': []}

        with (
            patch.object(beta_ci, 'load_notify_module', return_value=FakeNotify()),
            patch.object(beta_ci, 'resolve_commit', return_value='d' * 40),
            patch.object(beta_ci, 'verify_source'),
            patch.object(beta_ci, 'build_source_archive', return_value=(Path('/tmp/beta.tar.xz'), 'e' * 64)),
            patch.object(beta_ci, 'upload_and_activate'),
            patch.object(beta_ci.Path, 'stat', return_value=type('S', (), {'st_size': 2048})()),
            patch.dict(os.environ, {**self.valid_env, 'GITHUB_EVENT_NAME': 'push'}, clear=True),
            patch('sys.argv', ['beta-ci-deploy.py']),
        ):
            beta_ci.main()

        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]['environment'], 'beta')
        self.assertEqual(events[0]['status'], 'success')

        events.clear()
        with (
            patch.object(beta_ci, 'load_notify_module', return_value=FakeNotify()),
            patch.object(beta_ci, 'resolve_commit', return_value='d' * 40),
            patch.object(beta_ci, 'build_and_verify', return_value=(Path('/tmp/beta.tar.gz'), 'e' * 64)),
            patch.dict(os.environ, {'GITHUB_EVENT_NAME': 'push'}, clear=True),
            patch('sys.argv', ['beta-ci-deploy.py']),
        ):
            beta_ci.main()

        self.assertEqual(events, [])


if __name__ == '__main__':
    unittest.main()
