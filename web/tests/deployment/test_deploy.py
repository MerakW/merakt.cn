import hashlib
import importlib.util
import io
import json
from pathlib import Path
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

if __name__ == '__main__':
    unittest.main()
