import fcntl
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import tarfile
import tempfile
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result

target = module('target', ROOT / 'scripts/deploy-target.py')
local = module('local', ROOT / 'scripts/deploy.py')

class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.patch = patch.object(target, 'BASE', self.base)
        self.patch.start()
        self.addCleanup(self.patch.stop)
        for name in ('data', 'backups', 'releases/old'):
            (self.base / name).mkdir(parents=True)
        (self.base / 'data/sentinel').write_text('original')
        target.switch(self.base / 'releases/old')
        self.archive = self.base / 'package.tar.gz'
        with tarfile.open(self.archive, 'w:gz') as stream:
            for name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs', 'release.json'):
                info = tarfile.TarInfo(name); info.size = 2
                stream.addfile(info, io.BytesIO(b'{}'))
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()

    def test_rejects_unsafe_archive_before_extracting(self):
        for name, kind in (('../escape', tarfile.REGTYPE), ('link', tarfile.SYMTYPE)):
            with tarfile.open(self.archive, 'w:gz') as stream:
                info = tarfile.TarInfo(name); info.type = kind; info.linkname = '/tmp'
                stream.addfile(info)
            with self.assertRaises(ValueError):
                target.unpack(self.archive, self.base / 'unpacked')

    def test_unpack_supports_tar_xz_and_rejects_unsafe_members(self):
        xz_archive = self.base / 'source.tar.xz'
        with tarfile.open(xz_archive, 'w:xz') as stream:
            info = tarfile.TarInfo('src/hello.txt')
            info.size = 5
            stream.addfile(info, io.BytesIO(b'hello'))
        dest = self.base / 'unpacked-xz'
        dest.mkdir()
        target.unpack(xz_archive, dest)
        self.assertEqual((dest / 'src/hello.txt').read_bytes(), b'hello')

        for name, kind in (('../escape', tarfile.REGTYPE), ('link', tarfile.SYMTYPE)):
            with tarfile.open(xz_archive, 'w:xz') as stream:
                info = tarfile.TarInfo(name); info.type = kind; info.linkname = '/tmp'
                stream.addfile(info)
            with self.assertRaises(ValueError):
                target.unpack(xz_archive, dest)

    def test_checksum_failure_does_not_touch_service(self):
        with patch.object(target, 'compose') as compose:
            with self.assertRaises(RuntimeError):
                target.activate(self.archive, '0' * 64, 'new', 'https://merakt.cn')
            compose.assert_not_called()
        self.assertEqual((self.base / 'current').resolve().name, 'old')

    def test_beta_deploy_uses_snapshot_activation_and_refuses_production_build(self):
        with patch.object(target, 'ENV', 'beta'), patch.object(target, 'setup') as setup:
            with self.assertRaisesRegex(RuntimeError, '构建环境'):
                target.activate(self.archive, self.digest, 'wrong', 'https://beta.merakt.cn')
            setup.assert_not_called()
        with tarfile.open(self.archive, 'w:gz') as stream:
            for name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs', 'release.json'):
                content = b'{"environment":"beta"}' if name == 'release.json' else b'{}'
                info = tarfile.TarInfo(name)
                info.size = len(content)
                stream.addfile(info, io.BytesIO(content))
        digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        with patch.object(target, 'ENV', 'beta'), patch.object(target, 'setup'), patch.object(target, 'run'), patch.object(target, 'beta_tools') as helper, patch.object(target, 'compose') as compose:
            target.activate(self.archive, digest, 'beta', 'https://beta.merakt.cn')
            helper.return_value.refresh.assert_called_once_with(candidate=self.base / 'releases/beta', locked=True, beta=self.base)
            compose.assert_not_called()
            target.rollback()
            helper.return_value.rollback.assert_called_once_with(locked=True, beta=self.base)

    def test_source_build_mode_requires_beta_and_commit_and_runs_bounded_docker(self):
        commit = 'a' * 40
        src_archive = self.base / 'merak-source.tar.xz'
        with tarfile.open(src_archive, 'w:xz') as stream:
            for member_name, data in (
                ('package.json', b'{"name":"merak"}'),
                ('package-lock.json', b'{}'),
                ('next.config.mjs', b'export default {}'),
                ('src/index.ts', b'export {}'),
                ('scripts/start-production.mjs', b''),
            ):
                info = tarfile.TarInfo(member_name)
                info.size = len(data)
                stream.addfile(info, io.BytesIO(data))
        src_digest = hashlib.sha256(src_archive.read_bytes()).hexdigest()

        with patch.object(target, 'ENV', 'beta'):
            with self.assertRaisesRegex(ValueError, '40 位'):
                target.activate(src_archive, src_digest, 'beta-bad-sha', 'https://beta.merakt.cn', source=True, commit='abc123')

        docker_cmds = []
        import subprocess as real_subprocess

        def fake_run(*args):
            docker_cmds.append(args)
            if args[:2] == ('docker', 'run'):
                real_subprocess.run(['bash', '-n'], input=args[-1], text=True, check=True)
                mounts = [args[i + 1] for i, flag in enumerate(args) if flag == '-v']
                export_host = Path(next(m for m in mounts if m.endswith(':/export')).split(':', 1)[0])
                for file_name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs'):
                    (export_host / file_name).write_text('{}')
                (export_host / 'release.json').write_text(json.dumps({'environment': 'beta', 'commit': commit}))

        with (
            patch.object(target, 'ENV', 'beta'),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'setup'),
            patch.object(target, 'run', side_effect=fake_run),
            patch.object(target.subprocess, 'run') as sub_run,
            patch.object(target, 'beta_tools') as helper,
            patch.object(target, 'compose') as compose,
        ):
            target.activate(src_archive, src_digest, 'beta-src', 'https://beta.merakt.cn', source=True, commit=commit)
            helper.return_value.refresh.assert_called_once_with(candidate=self.base / 'releases/beta-src', locked=True, beta=self.base)
            compose.assert_not_called()
            self.assertEqual(sub_run.call_args.args[0][:3], ['docker', 'rm', '-f'])

        docker_run = next(cmd for cmd in docker_cmds if cmd[:2] == ('docker', 'run'))
        joined = ' '.join(docker_run)
        self.assertIn('--memory 1800m', joined)
        self.assertIn('--memory-swap 3400m', joined)
        self.assertIn('--cpus 2', joined)
        self.assertIn('--cpu-shares 512', joined)
        self.assertIn('NODE_OPTIONS=--max-old-space-size=1280', joined)
        self.assertIn('npm_config_registry=https://registry.npmmirror.com', joined)
        self.assertIn('SITE_ENV=beta', joined)
        self.assertIn(f'GIT_SHA={commit}', joined)
        self.assertIn('build-cache/npm:/npm-cache', joined)
        self.assertEqual(list(self.base.glob('build-stage-*')), [])
        self.assertTrue((self.base / 'releases/beta-src/server.js').is_file())

    def test_production_source_build_preserves_live_public_assets_and_deploys(self):
        commit = 'b' * 40
        src_archive = self.base / 'merak-source-prod.tar.xz'
        with tarfile.open(src_archive, 'w:xz') as stream:
            for member_name, data in (
                ('package.json', b'{"name":"merak"}'),
                ('package-lock.json', b'{}'),
                ('next.config.mjs', b'export default {}'),
                ('src/index.ts', b'export {}'),
                ('scripts/start-production.mjs', b''),
            ):
                info = tarfile.TarInfo(member_name)
                info.size = len(data)
                stream.addfile(info, io.BytesIO(data))
        src_digest = hashlib.sha256(src_archive.read_bytes()).hexdigest()

        with self.assertRaisesRegex(RuntimeError, 'public'):
            target.activate(src_archive, src_digest, 'prod-no-pub', 'https://merakt.cn', source=True, commit=commit)

        live_public = self.base / 'releases/old/public'
        (live_public / 'images/card').mkdir(parents=True)
        (live_public / 'images/card/link').symlink_to('/etc/passwd')
        with self.assertRaisesRegex(ValueError, 'Unsafe file'):
            target.activate(src_archive, src_digest, 'prod-sym-pub', 'https://merakt.cn', source=True, commit=commit)
        (live_public / 'images/card/link').unlink()

        with self.assertRaisesRegex(RuntimeError, 'public'):
            target.activate(src_archive, src_digest, 'prod-empty-pub', 'https://merakt.cn', source=True, commit=commit)

        (live_public / 'images/card/avatar.webp').write_bytes(b'avatar-bytes')
        docker_cmds = []
        staged_public_copied = []
        import subprocess as real_subprocess

        def fake_run(*args):
            docker_cmds.append(args)
            if args[:2] == ('docker', 'run'):
                real_subprocess.run(['bash', '-n'], input=args[-1], text=True, check=True)
                mounts = [args[i + 1] for i, flag in enumerate(args) if flag == '-v']
                source_host = Path(next(m for m in mounts if m.endswith(':/app')).split(':', 1)[0])
                export_host = Path(next(m for m in mounts if m.endswith(':/export')).split(':', 1)[0])
                staged_public_copied.append((source_host / 'public/images/card/avatar.webp').read_bytes())
                for file_name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs'):
                    (export_host / file_name).write_text('{}')
                (export_host / 'release.json').write_text(json.dumps({'environment': 'production', 'commit': commit}))

        with (
            patch.object(target, 'ensure_image'),
            patch.object(target, 'setup'),
            patch.object(target, 'run', side_effect=fake_run),
            patch.object(target.subprocess, 'run'),
            patch.object(target, 'compose'),
            patch.object(target, 'healthy', return_value=True),
        ):
            target.activate(src_archive, src_digest, 'prod-src', 'https://merakt.cn', source=True, commit=commit)

        self.assertEqual(staged_public_copied, [b'avatar-bytes'])
        docker_run = next(cmd for cmd in docker_cmds if cmd[:2] == ('docker', 'run'))
        joined = ' '.join(docker_run)
        self.assertIn('SITE_ENV=production', joined)
        self.assertIn('SERVER_URL=https://merakt.cn', joined)
        self.assertIn(f'GIT_SHA={commit}', joined)
        self.assertEqual(list(self.base.glob('build-stage-*')), [])
        self.assertEqual((self.base / 'current').resolve().name, 'prod-src')
        self.assertEqual(json.loads((self.base / 'last-deploy.json').read_text())['status'], 'healthy')

    def test_failed_health_retains_data_and_blocks_next_release(self):
        with patch.object(target, 'setup'), patch.object(target, 'run'), patch.object(target, 'compose') as compose, patch.object(target, 'healthy', return_value=False):
            with self.assertRaises(RuntimeError):
                target.activate(self.archive, self.digest, 'new', 'https://merakt.cn')
            self.assertEqual(compose.call_args.args, ('stop', 'web'))
            state = json.loads((self.base / 'last-deploy.json').read_text())
            self.assertEqual(state['status'], 'failed')
            self.assertTrue(Path(state['backup']).exists())
            with self.assertRaisesRegex(RuntimeError, '上次发布'):
                target.activate(self.archive, self.digest, 'next', 'https://merakt.cn')
        self.assertEqual((self.base / 'data/sentinel').read_text(), 'original')

    def test_rollback_restores_snapshot_and_retains_new_writes(self):
        with patch.object(target, 'setup'), patch.object(target, 'run'), patch.object(target, 'compose'), patch.object(target, 'healthy', return_value=True):
            target.activate(self.archive, self.digest, 'new', 'https://merakt.cn')
            (self.base / 'data/sentinel').write_text('new writes')
            target.rollback()
        self.assertEqual((self.base / 'data/sentinel').read_text(), 'original')
        retained = next(self.base.glob('data-before-rollback-*'))
        self.assertEqual((retained / 'sentinel').read_text(), 'new writes')
        self.assertEqual((self.base / 'current').resolve().name, 'old')

    def test_backup_failure_restarts_previous(self):
        with patch.object(target, 'setup'), patch.object(target, 'run'), patch.object(target, 'compose') as compose, patch.object(tarfile.TarFile, 'add', side_effect=OSError('disk full')):
            with self.assertRaises(OSError):
                target.activate(self.archive, self.digest, 'new', 'https://merakt.cn')
            self.assertEqual(compose.call_args.args, ('up', '-d', 'web'))
        self.assertEqual((self.base / 'current').resolve().name, 'old')

    def test_assets_must_be_explicit(self):
        config = self.base / 'config.json'
        config.write_text(json.dumps({'ssh_host': 'cloud', 'site_url': 'https://merakt.cn', 'ref': 'origin/main'}))
        with self.assertRaisesRegex(ValueError, 'assets_dir'):
            local.load_config(config)

    def test_beta_config_uses_its_own_domain_and_service(self):
        assets = self.base / 'assets'; assets.mkdir(); (assets / 'reviewed.png').write_text('x')
        config = self.base / 'beta.json'
        config.write_text(json.dumps({'ssh_host': 'cloud', 'site_url': 'https://beta.merakt.cn', 'ref': 'origin/beta',
                                      'assets_dir': str(assets), 'environment': 'beta'}))
        loaded = local.load_config(config)
        self.assertEqual(loaded['environment'], 'beta')
        original = (target.ENV, target.BASE, target.CONTAINER, target.PROJECT, target.PORT, target.MEMORY)
        try:
            target.configure('beta')
            self.assertEqual(target.BASE, Path('/opt/merak-beta'))
            self.assertEqual(target.CONTAINER, 'merak-beta-web')
            self.assertEqual(target.PROJECT, 'merak-beta-deploy')
            self.assertEqual(target.PORT, '3100')
            self.assertEqual(target.MEMORY, '800m')
            target.validate_site_url('https://beta.merakt.cn')
            with self.assertRaisesRegex(ValueError, 'beta.merakt.cn'):
                target.validate_site_url('https://merakt.cn')
            with self.assertRaisesRegex(ValueError, '正式环境'):
                target.validate_site_url('https://beta.merakt.cn', 'production')
        finally:
            target.ENV, target.BASE, target.CONTAINER, target.PROJECT, target.PORT, target.MEMORY = original
            target.BASE = self.base

    def test_production_is_the_default_and_cannot_use_the_beta_domain(self):
        assets = self.base / 'assets'; assets.mkdir(); (assets / 'reviewed.png').write_text('x')
        config = self.base / 'default.json'
        config.write_text(json.dumps({'ssh_host': 'cloud', 'site_url': 'https://merakt.cn', 'ref': 'origin/main', 'assets_dir': str(assets)}))
        self.assertEqual(local.load_config(config)['environment'], 'production')
        with patch.object(sys, 'argv', ['deploy.py', 'check', '--config', str(config), '--env', 'beta']):
            with self.assertRaisesRegex(ValueError, '不一致'):
                local.main()
        config.write_text(json.dumps({'ssh_host': 'cloud', 'site_url': 'https://beta.merakt.cn', 'ref': 'origin/main', 'assets_dir': str(assets)}))
        with self.assertRaisesRegex(ValueError, 'Beta 域名'):
            local.load_config(config)

    def _build_source_archive(self, filename, extra_members=()):
        src_archive = self.base / filename
        members = [
            ('package.json', b'{"name":"merak"}'),
            ('package-lock.json', b'{}'),
            ('next.config.mjs', b'export default {}'),
            ('src/index.ts', b'export {}'),
            ('scripts/start-production.mjs', b''),
            ('scripts/maintenance/in-pit.html', b'<html>IN PIT</html>'),
            *extra_members,
        ]
        with tarfile.open(src_archive, 'w:xz') as stream:
            for member_name, data in members:
                info = tarfile.TarInfo(member_name)
                info.size = len(data)
                stream.addfile(info, io.BytesIO(data))
        return src_archive, hashlib.sha256(src_archive.read_bytes()).hexdigest()

    def _docker_inspect_result(self, running=True, project='merak-beta-deploy', returncode=0):
        payload = [{'State': {'Running': running}, 'Config': {'Labels': {'com.docker.compose.project': project}}}]
        return subprocess.CompletedProcess(['docker', 'inspect'], returncode, stdout=json.dumps(payload), stderr='')

    def test_beta_source_build_pauses_beta_syncs_maintenance_and_keeps_paused_into_refresh(self):
        commit = 'a' * 40
        (self.base / 'deploy-compose.json').write_text('{}')
        src_archive, src_digest = self._build_source_archive('beta-pause.tar.xz')
        events = []

        def fake_run(*args):
            events.append(args)
            if args[:2] == ('docker', 'run'):
                mounts = [args[i + 1] for i, flag in enumerate(args) if flag == '-v']
                export_host = Path(next(m for m in mounts if m.endswith(':/export')).split(':', 1)[0])
                for file_name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs'):
                    (export_host / file_name).write_text('{}')
                (export_host / 'release.json').write_text(json.dumps({'environment': 'beta', 'commit': commit}))
                (export_host / 'maintenance').mkdir(exist_ok=True)
                (export_host / 'maintenance/in-pit.html').write_text('<html>BUILT PIT</html>')

        def fake_sub_run(cmd, **kwargs):
            if cmd[:2] == ['docker', 'inspect']:
                return self._docker_inspect_result(running=True, project='merak-beta-deploy')
            events.append(tuple(cmd))
            return subprocess.CompletedProcess(cmd, 0)

        old_umask = os.umask(0o077)
        self.addCleanup(os.umask, old_umask)
        with (
            patch.object(target, 'ENV', 'beta'),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'setup'),
            patch.object(target, 'run', side_effect=fake_run),
            patch.object(target.subprocess, 'run', side_effect=fake_sub_run),
            patch.object(target, 'beta_tools') as helper,
        ):
            helper.return_value.refresh.side_effect = lambda **kw: events.append(('refresh', kw))
            target.activate(src_archive, src_digest, 'beta-pause-rel', 'https://beta.merakt.cn', source=True, commit=commit)

        stop_idx = next(i for i, e in enumerate(events) if e[:2] == ('docker', 'compose') and e[-2:] == ('stop', 'web'))
        run_idx = next(i for i, e in enumerate(events) if e[:2] == ('docker', 'run'))
        refresh_idx = next(i for i, e in enumerate(events) if e[0] == 'refresh')
        self.assertLess(stop_idx, run_idx)
        self.assertLess(run_idx, refresh_idx)
        up_calls = [e for e in events if e[:2] == ('docker', 'compose') and 'up' in e]
        self.assertEqual(up_calls, [])
        maint_dir = self.base / 'maintenance'
        maint_file = maint_dir / 'in-pit.html'
        self.assertEqual(maint_file.read_text(), '<html>BUILT PIT</html>')
        self.assertEqual(stat.S_IMODE(maint_dir.stat().st_mode), 0o755)
        self.assertEqual(stat.S_IMODE(maint_file.stat().st_mode), 0o644)

    def test_beta_source_build_failure_recovery_paths(self):
        commit = 'b' * 40
        (self.base / 'deploy-compose.json').write_text('{}')
        src_archive, src_digest = self._build_source_archive('beta-fail.tar.xz')

        def make_sub_run(inspect_states):
            idx = 0
            def _sub(cmd, **kwargs):
                nonlocal idx
                if cmd[:2] == ['docker', 'inspect']:
                    running = inspect_states[min(idx, len(inspect_states) - 1)]
                    idx += 1
                    return self._docker_inspect_result(running=running)
                return subprocess.CompletedProcess(cmd, 0)
            return _sub

        # 1. docker run raises -> resumes Beta and propagates build error
        compose_calls = []
        def fail_build_run(*args):
            if args[:2] == ('docker', 'compose'):
                compose_calls.append(args[6:])
            elif args[:2] == ('docker', 'run'):
                raise RuntimeError('build crashed')

        with (
            patch.object(target, 'ENV', 'beta'),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'run', side_effect=fail_build_run),
            patch.object(target.subprocess, 'run', side_effect=make_sub_run([True])),
        ):
            with self.assertRaisesRegex(RuntimeError, 'build crashed'):
                target.activate(src_archive, src_digest, 'beta-fail-build', 'https://beta.merakt.cn', source=True, commit=commit)
        self.assertEqual(compose_calls, [('stop', 'web'), ('up', '-d', 'web')])

        # Helper to succeed build
        def ok_build_run(compose_log):
            def _run(*args):
                if args[:2] == ('docker', 'compose'):
                    compose_log.append(args[6:])
                elif args[:2] == ('docker', 'run'):
                    mounts = [args[i + 1] for i, flag in enumerate(args) if flag == '-v']
                    export_host = Path(next(m for m in mounts if m.endswith(':/export')).split(':', 1)[0])
                    for file_name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs'):
                        (export_host / file_name).write_text('{}')
                    (export_host / 'release.json').write_text(json.dumps({'environment': 'beta', 'commit': commit}))
            return _run

        # 2. setup() raises after build -> resumes Beta
        compose_calls = []
        with (
            patch.object(target, 'ENV', 'beta'),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'setup', side_effect=RuntimeError('setup failed')),
            patch.object(target, 'run', side_effect=ok_build_run(compose_calls)),
            patch.object(target.subprocess, 'run', side_effect=make_sub_run([True])),
        ):
            with self.assertRaisesRegex(RuntimeError, 'setup failed'):
                target.activate(src_archive, src_digest, 'beta-fail-setup', 'https://beta.merakt.cn', source=True, commit=commit)
        self.assertEqual(compose_calls, [('stop', 'web'), ('up', '-d', 'web')])

        # 3. tools.refresh() fails with failed-before-stop -> resumes Beta
        compose_calls = []
        (self.base / 'last-refresh.json').write_text(json.dumps({'status': 'failed-before-stop'}))
        with (
            patch.object(target, 'ENV', 'beta'),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'setup'),
            patch.object(target, 'run', side_effect=ok_build_run(compose_calls)),
            patch.object(target.subprocess, 'run', side_effect=make_sub_run([True, False])),
            patch.object(target, 'beta_tools') as helper,
        ):
            helper.return_value.refresh.side_effect = RuntimeError('snapshot failed')
            with self.assertRaisesRegex(RuntimeError, 'snapshot failed'):
                target.activate(src_archive, src_digest, 'beta-fail-snap', 'https://beta.merakt.cn', source=True, commit=commit)
        self.assertEqual(compose_calls, [('stop', 'web'), ('up', '-d', 'web')])

        # 4. tools.refresh() fails with rollback-failed -> must NOT restart Beta
        compose_calls = []
        (self.base / 'last-refresh.json').write_text(json.dumps({'status': 'rollback-failed'}))
        with (
            patch.object(target, 'ENV', 'beta'),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'setup'),
            patch.object(target, 'run', side_effect=ok_build_run(compose_calls)),
            patch.object(target.subprocess, 'run', side_effect=make_sub_run([True, False])),
            patch.object(target, 'beta_tools') as helper,
        ):
            helper.return_value.refresh.side_effect = RuntimeError('rollback failed')
            with self.assertRaisesRegex(RuntimeError, 'rollback failed'):
                target.activate(src_archive, src_digest, 'beta-fail-rb', 'https://beta.merakt.cn', source=True, commit=commit)
        self.assertEqual(compose_calls, [('stop', 'web')])

    def test_production_source_build_pauses_and_resumes_beta_and_respects_lock(self):
        commit = 'c' * 40
        beta_base = self.base / 'beta-env'
        beta_base.mkdir()
        (beta_base / 'deploy-compose.json').write_text('{}')
        live_public = self.base / 'releases/old/public'
        (live_public / 'images').mkdir(parents=True)
        (live_public / 'images/hero.webp').write_bytes(b'hero')
        src_archive, src_digest = self._build_source_archive('prod-pause.tar.xz')

        def make_sub_run():
            return lambda cmd, **kw: (
                self._docker_inspect_result(running=True) if cmd[:2] == ['docker', 'inspect']
                else subprocess.CompletedProcess(cmd, 0)
            )

        # 1. Production build succeeds -> stops Beta before build, resumes right after build, before prod deploy
        events = []
        def ok_prod_run(*args):
            events.append(args)
            if args[:2] == ('docker', 'run'):
                mounts = [args[i + 1] for i, flag in enumerate(args) if flag == '-v']
                export_host = Path(next(m for m in mounts if m.endswith(':/export')).split(':', 1)[0])
                for file_name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs'):
                    (export_host / file_name).write_text('{}')
                (export_host / 'release.json').write_text(json.dumps({'environment': 'production', 'commit': commit}))

        with (
            patch.object(target, 'beta_base_path', return_value=beta_base),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'setup'),
            patch.object(target, 'run', side_effect=ok_prod_run),
            patch.object(target.subprocess, 'run', side_effect=make_sub_run()),
            patch.object(target, 'compose', side_effect=lambda *a: events.append(('prod-compose', *a))),
            patch.object(target, 'healthy', return_value=True),
        ):
            target.activate(src_archive, src_digest, 'prod-ok', 'https://merakt.cn', source=True, commit=commit)

        beta_stop = next(i for i, e in enumerate(events) if e[:2] == ('docker', 'compose') and e[6:] == ('stop', 'web'))
        build_run = next(i for i, e in enumerate(events) if e[:2] == ('docker', 'run'))
        beta_up = next(i for i, e in enumerate(events) if e[:2] == ('docker', 'compose') and e[6:] == ('up', '-d', 'web'))
        prod_stop = next(i for i, e in enumerate(events) if e == ('prod-compose', 'stop', 'web'))
        self.assertLess(beta_stop, build_run)
        self.assertLess(build_run, beta_up)
        self.assertLess(beta_up, prod_stop)
        self.assertEqual((beta_base / 'maintenance/in-pit.html').read_text(), '<html>IN PIT</html>')

        target.switch(self.base / 'releases/old')

        # 2. Production build fails -> still resumes Beta
        fail_events = []
        def fail_prod_run(*args):
            fail_events.append(args)
            if args[:2] == ('docker', 'run'):
                raise RuntimeError('prod build failed')

        with (
            patch.object(target, 'beta_base_path', return_value=beta_base),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'run', side_effect=fail_prod_run),
            patch.object(target.subprocess, 'run', side_effect=make_sub_run()),
        ):
            with self.assertRaisesRegex(RuntimeError, 'prod build failed'):
                target.activate(src_archive, src_digest, 'prod-fail', 'https://merakt.cn', source=True, commit=commit)
        self.assertTrue(any(e[:2] == ('docker', 'compose') and e[-2:] == ('stop', 'web') for e in fail_events))
        self.assertTrue(any(e[:2] == ('docker', 'compose') and e[-3:] == ('up', '-d', 'web') for e in fail_events))

        # 3. Beta .deploy.lock held -> raises immediately without stopping Beta or starting docker build
        lock_file = (beta_base / '.deploy.lock').open('w')
        self.addCleanup(lock_file.close)
        fcntl.flock(lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        locked_events = []
        with (
            patch.object(target, 'beta_base_path', return_value=beta_base),
            patch.object(target, 'ensure_image'),
            patch.object(target, 'run', side_effect=lambda *a: locked_events.append(a)),
            patch.object(target.subprocess, 'run', side_effect=make_sub_run()),
        ):
            with self.assertRaisesRegex(RuntimeError, 'Beta 正在部署或刷新中'):
                target.activate(src_archive, src_digest, 'prod-locked', 'https://merakt.cn', source=True, commit=commit)
        self.assertFalse(any(e[:2] == ('docker', 'compose') for e in locked_events))
        self.assertFalse(any(e[:2] == ('docker', 'run') for e in locked_events))

    def test_unmanaged_or_stopped_beta_is_not_stopped_or_started(self):
        commit = 'd' * 40
        (self.base / 'deploy-compose.json').write_text('{}')
        src_archive, src_digest = self._build_source_archive('beta-unmanaged.tar.xz')

        for case in (
            self._docker_inspect_result(running=False, project='merak-beta-deploy'),
            self._docker_inspect_result(running=True, project='other-1panel-project'),
        ):
            with self.subTest(case=case.stdout):
                compose_calls = []
                def fake_run(*args):
                    if args[:2] == ('docker', 'compose'):
                        compose_calls.append(args)
                    elif args[:2] == ('docker', 'run'):
                        mounts = [args[i + 1] for i, flag in enumerate(args) if flag == '-v']
                        export_host = Path(next(m for m in mounts if m.endswith(':/export')).split(':', 1)[0])
                        for file_name in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs'):
                            (export_host / file_name).write_text('{}')
                        (export_host / 'release.json').write_text(json.dumps({'environment': 'beta', 'commit': commit}))

                with (
                    patch.object(target, 'ENV', 'beta'),
                    patch.object(target, 'ensure_image'),
                    patch.object(target, 'setup'),
                    patch.object(target, 'run', side_effect=fake_run),
                    patch.object(target.subprocess, 'run', side_effect=lambda cmd, **kw: case if cmd[:2] == ['docker', 'inspect'] else subprocess.CompletedProcess(cmd, 0)),
                    patch.object(target, 'beta_tools'),
                ):
                    target.activate(src_archive, src_digest, f'beta-skip-{len(compose_calls)}-{abs(hash(case.stdout))}', 'https://beta.merakt.cn', source=True, commit=commit)
                self.assertEqual(compose_calls, [])

if __name__ == '__main__':
    unittest.main()
