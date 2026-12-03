#!/usr/bin/env python3
"""Cloud-side release activation. Called over SSH; requires root on Ubuntu."""
import argparse
import contextlib
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess
import tarfile
import time
import urllib.request
from urllib.parse import urlparse

ENVIRONMENTS = {
    'production': {'base': Path('/opt/merak'), 'container': 'merak-web', 'project': 'merak-deploy', 'port': '3000', 'memory': '1200m', 'heap': '768'},
    'beta': {'base': Path('/opt/merak-beta'), 'container': 'merak-beta-web', 'project': 'merak-beta-deploy', 'port': '3100', 'memory': '800m', 'heap': '512'},
}
IMAGE = 'node:22-bookworm-slim'
ENV = 'production'
BASE = ENVIRONMENTS[ENV]['base']
CONTAINER = ENVIRONMENTS[ENV]['container']
PROJECT = ENVIRONMENTS[ENV]['project']
PORT = ENVIRONMENTS[ENV]['port']
MEMORY = ENVIRONMENTS[ENV]['memory']
NODE_HEAP = ENVIRONMENTS[ENV]['heap']


def configure(environment):
    """Defaults stay on production; Beta must be requested explicitly."""
    global ENV, BASE, CONTAINER, PROJECT, PORT, MEMORY, NODE_HEAP
    settings = ENVIRONMENTS[environment]
    ENV = environment
    BASE = settings['base']
    CONTAINER = settings['container']
    PROJECT = settings['project']
    PORT = settings['port']
    MEMORY = settings['memory']
    NODE_HEAP = settings['heap']


def run(*args):
    return subprocess.run(args, check=True, text=True)


def write_json(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, indent=2) + '\n')
    os.replace(temporary, path)


def unpack(archive, destination):
    """Accept ordinary files/directories only; never follow archive links."""
    mode = 'r:xz' if archive.name.endswith(('.tar.xz', '.txz')) else 'r:gz'
    with tarfile.open(archive, mode) as stream:
        members = stream.getmembers()
        for member in members:
            path = Path(member.name)
            if path.is_absolute() or '..' in path.parts or not (member.isfile() or member.isdir()):
                raise ValueError('Unsafe archive member: ' + member.name)
            if not (destination / path).resolve().is_relative_to(destination.resolve()):
                raise ValueError('Archive path escapes release')
        stream.extractall(destination, members=members)


def verify_digest(archive, digest):
    checksum = hashlib.sha256()
    with archive.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            checksum.update(block)
    if checksum.hexdigest() != digest:
        raise RuntimeError('运行包校验失败，未切换服务。')


def ensure_image():
    inspected = subprocess.run(['docker', 'image', 'inspect', IMAGE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if inspected.returncode != 0:
        run('docker', 'pull', IMAGE)


def copy_regular_tree(source, destination):
    """Copy ordinary files only; never follow symlinks inside public assets."""
    if source.is_symlink() or not source.is_dir():
        raise ValueError('Unsafe file in public assets: ' + str(source))
    copied = 0
    destination.mkdir(parents=True, exist_ok=True)
    for root, dirs, files in os.walk(source, followlinks=False):
        root_path = Path(root)
        rel = root_path.relative_to(source)
        target_dir = destination / rel
        target_dir.mkdir(parents=True, exist_ok=True)
        for name in dirs + files:
            candidate = root_path / name
            mode = candidate.lstat().st_mode
            if stat.S_ISLNK(mode) or not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                raise ValueError('Unsafe file in public assets: ' + str(candidate))
        for name in files:
            src_file = root_path / name
            dst_file = target_dir / name
            shutil.copy2(src_file, dst_file)
            copied += 1
    return copied


def beta_base_path():
    return BASE if ENV == 'beta' else ENVIRONMENTS['beta']['base']


def sync_maintenance(source_dir, base=None):
    """Copy maintenance assets with world-readable modes so Nginx can serve them."""
    if not source_dir.is_dir():
        return
    target = (base or BASE) / 'maintenance'
    shutil.copytree(source_dir, target, dirs_exist_ok=True)
    os.chmod(target, 0o755)
    for root, dirs, files in os.walk(target, followlinks=False):
        root_path = Path(root)
        for name in dirs:
            candidate = root_path / name
            if not candidate.is_symlink() and candidate.is_dir():
                os.chmod(candidate, 0o755)
        for name in files:
            candidate = root_path / name
            if not candidate.is_symlink() and candidate.is_file():
                os.chmod(candidate, 0o644)


def beta_compose(beta_base, *args):
    run('docker', 'compose', '-p', ENVIRONMENTS['beta']['project'], '-f', str(beta_base / 'deploy-compose.json'), *args)


def is_managed_beta_running(beta_base):
    if not (beta_base / 'deploy-compose.json').is_file():
        return False
    result = subprocess.run(['docker', 'inspect', ENVIRONMENTS['beta']['container']], capture_output=True, text=True)
    if result.returncode != 0:
        return False
    items = json.loads(result.stdout)
    if not items:
        return False
    info = items[0]
    labels = (info.get('Config') or {}).get('Labels') or {}
    return bool((info.get('State') or {}).get('Running')) and labels.get('com.docker.compose.project') == ENVIRONMENTS['beta']['project']


@contextlib.contextmanager
def lock_beta_if_needed(beta_base):
    if ENV == 'beta' or not (beta_base / 'deploy-compose.json').is_file():
        yield
        return
    lock_path = beta_base / '.deploy.lock'
    fd = os.open(lock_path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as stream:
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError('Beta 正在部署或刷新中，请稍后再执行正式站云端构建。') from error
        yield


def pause_beta_for_build(beta_base, source_dir=None):
    if not is_managed_beta_running(beta_base):
        return False
    if source_dir is not None:
        sync_maintenance(source_dir / 'scripts/maintenance', beta_base)
    print('云端构建前暂停 Beta 站点（进入 IN PIT 维护态以释放资源）...', flush=True)
    beta_compose(beta_base, 'stop', 'web')
    return True


def resume_beta_after_build(beta_base):
    print('恢复 Beta 站点运行...', flush=True)
    beta_compose(beta_base, 'up', '-d', 'web')


def should_resume_beta_after_failure(beta_base, refresh_started):
    if not refresh_started:
        return True
    last_refresh = beta_base / 'last-refresh.json'
    if last_refresh.is_file():
        state = json.loads(last_refresh.read_text())
        if state.get('status') == 'rollback-failed':
            return False
    return not is_managed_beta_running(beta_base)


def build_from_source(archive, release, commit, site_url, keep_beta_paused=False):
    if ENV not in ENVIRONMENTS:
        raise ValueError('未知的部署环境：' + str(ENV))
    validate_site_url(site_url)
    if not re.fullmatch(r'[0-9a-f]{40}', commit or ''):
        raise ValueError('源码构建部署必须提供完整的 40 位 --commit。')
    stage = BASE / f'build-stage-{secrets.token_hex(6)}'
    source_dir = stage / 'source'
    export_dir = stage / 'export'
    npm_cache = BASE / 'build-cache' / 'npm'
    build_container = f'merak-{ENV}-build-{secrets.token_hex(4)}'
    container_started = False
    beta_base = beta_base_path()
    beta_paused = False
    build_succeeded = False
    build_script = """
export PAYLOAD_SECRET="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"
export DATABASE_URL=file:/app/.data/build.db
mkdir -p .data
npm ci --prefer-offline --no-audit --no-fund || npm ci --registry=https://registry.npmjs.org --prefer-offline --no-audit --no-fund
npm run build
mkdir -p .next/standalone/.next .next/standalone/.data public
cp -R .next/static .next/standalone/.next/static
cp -R public .next/standalone/public
node -e 'if(process.platform!=="linux"||process.arch!=="x64")process.exit(1);require("sharp");console.log("Linux AMD64 native dependency check passed")'
cp scripts/start-production.mjs scripts/prepare-runtime.mjs .next/standalone/
cp scripts/beta-refresh-data.py scripts/beta-refresh-data.sh scripts/beta-snapshot.py .next/standalone/
cp -R scripts/beta-edge .next/standalone/beta-edge
cp -R scripts/maintenance .next/standalone/maintenance
node --import tsx -e 'import("./src/migrations/index.ts").then(({migrations})=>require("fs").writeFileSync(".next/standalone/release.json",JSON.stringify({environment:process.env.SITE_ENV,commit:process.env.GIT_SHA,builtAt:new Date().toISOString(),migrations:migrations.map(m=>m.name)})))'
test -f .next/standalone/server.js
cp -a .next/standalone/. /export/
""".lstrip()
    with contextlib.ExitStack() as stack:
        try:
            stage.mkdir(mode=0o700, parents=True)
            source_dir.mkdir(mode=0o700)
            export_dir.mkdir(mode=0o700)
            npm_cache.mkdir(parents=True, exist_ok=True)
            unpack(archive, source_dir)
            for required in ('package.json', 'package-lock.json', 'next.config.mjs', 'src', 'scripts'):
                if not (source_dir / required).exists():
                    raise RuntimeError('源码构建包缺少必要文件：' + required)
            if ENV == 'production':
                current = BASE / 'current'
                live_public = current / 'public'
                if not current.is_symlink() or live_public.is_symlink() or not live_public.is_dir():
                    raise RuntimeError('正式站源码构建需要复用当前线上 public 静态素材，但未找到有效的 /opt/merak/current/public。请先通过 ./deploy.sh 完成首次正式发布。')
                copied = copy_regular_tree(live_public, source_dir / 'public')
                if copied == 0:
                    raise RuntimeError('正式站源码构建需要复用当前线上 public 静态素材，但未找到有效的 /opt/merak/current/public。请先通过 ./deploy.sh 完成首次正式发布。')
            run('chown', '-R', '1000:1000', str(stage), str(npm_cache))
            ensure_image()
            stack.enter_context(lock_beta_if_needed(beta_base))
            beta_paused = pause_beta_for_build(beta_base, source_dir)
            container_started = True
            run(
                'docker', 'run', '--rm', '--init', '--name', build_container,
                '--platform', 'linux/amd64',
                '--user', '1000:1000',
                '--memory', '1800m', '--memory-swap', '3400m', '--cpus', '2', '--cpu-shares', '512',
                '-w', '/app',
                '-e', 'NODE_OPTIONS=--max-old-space-size=1280',
                '-e', 'npm_config_cache=/npm-cache',
                '-e', 'npm_config_registry=https://registry.npmmirror.com',
                '-e', 'npm_config_update_notifier=false',
                '-e', 'NEXT_TELEMETRY_DISABLED=1',
                '-e', f'GIT_SHA={commit}',
                '-e', f'SITE_ENV={ENV}',
                '-e', f'SERVER_URL={site_url}',
                '-e', 'NEXT_PUBLIC_LOCAL_MEDIA=0',
                '-v', f'{source_dir}:/app',
                '-v', f'{npm_cache}:/npm-cache',
                '-v', f'{export_dir}:/export',
                IMAGE, 'bash', '-eu', '-o', 'pipefail', '-c', build_script,
            )
            for expected in ('server.js', 'release.json'):
                if not (export_dir / expected).is_file():
                    raise RuntimeError('云端源码构建未生成预期产物：' + expected)
            release.parent.mkdir(parents=True, exist_ok=True)
            export_dir.rename(release)
            build_succeeded = True
        finally:
            if container_started:
                subprocess.run(['docker', 'rm', '-f', build_container], check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            shutil.rmtree(stage, ignore_errors=True)
            if beta_paused and (not keep_beta_paused or not build_succeeded):
                if build_succeeded:
                    resume_beta_after_build(beta_base)
                else:
                    try:
                        resume_beta_after_build(beta_base)
                    except Exception as resume_error:
                        print('构建失败后恢复 Beta 站点失败：', resume_error, flush=True)
                beta_paused = False
    return beta_paused


build_beta_from_source = build_from_source


def compose(*args):
    run('docker', 'compose', '-p', PROJECT, '-f', str(BASE / 'deploy-compose.json'), *args)


def switch(release):
    temporary = BASE / 'current-next'
    temporary.unlink(missing_ok=True)
    temporary.symlink_to(release, target_is_directory=True)
    os.replace(temporary, BASE / 'current')


def healthy():
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    last_error = '尚未收到响应'
    for _ in range(45):
        try:
            with opener.open(f'http://127.0.0.1:{PORT}/api/flights?limit=1', timeout=3) as response:
                body = json.load(response)
                if response.status == 200 and isinstance(body, dict) and isinstance(body.get('docs'), list):
                    return True
                last_error = f'HTTP {response.status}，响应不含有效 docs 列表'
        except (OSError, ValueError) as error:
            last_error = f'{type(error).__name__}: {error}'
        time.sleep(1)
    print('云端健康检查最后错误（直连本机，未使用代理）：', last_error, flush=True)
    return False


def setup(site_url):
    for name in ('releases', 'backups', 'data'):
        (BASE / name).mkdir(parents=True, exist_ok=True)
    # Do not take over an existing 1Panel or manually managed container.
    result = subprocess.run(['docker', 'inspect', CONTAINER], capture_output=True, text=True)
    if result.returncode == 0:
        labels = json.loads(result.stdout)[0]['Config'].get('Labels') or {}
        if labels.get('com.docker.compose.project') != PROJECT:
            raise RuntimeError(f'已有 {CONTAINER} 由其他方式管理。请先完成一次性迁移，脚本不会接管或删除它。')
    settings = BASE / 'runtime.env'
    if not settings.exists():
        with settings.open('x') as stream:
            stream.write(f'PAYLOAD_SECRET={secrets.token_hex(32)}\nSERVER_URL={site_url}\nMERAK_DATA_DIR=/data\nHOSTNAME=127.0.0.1\nPORT={PORT}\nNODE_OPTIONS=--max-old-space-size={NODE_HEAP}\nNEXT_TELEMETRY_DISABLED=1\nSITE_ENV={ENV}\n')
        settings.chmod(0o600)
    values = dict(line.split('=', 1) for line in settings.read_text().splitlines() if '=' in line and not line.lstrip().startswith('#'))
    for key, expected in {'SERVER_URL': site_url, 'MERAK_DATA_DIR': '/data', 'HOSTNAME': '127.0.0.1', 'PORT': PORT}.items():
        if values.get(key) != expected:
            raise RuntimeError(f'runtime.env 的 {key} 与 {ENV} 部署配置不符，请先核对；不会自动覆盖。')
    if ENV == 'beta' and values.get('SITE_ENV') != 'beta':
        raise RuntimeError('Beta 的 runtime.env 必须显式设置 SITE_ENV=beta。')
    if ENV == 'production' and values.get('SITE_ENV', 'production') not in ('', 'production'):
        raise RuntimeError('正式环境的 runtime.env 不能设置 SITE_ENV=beta。')
    if not values.get('PAYLOAD_SECRET') or values.get('DATABASE_URL') or values.get('MEDIA_DIR') or values.get('PAYLOAD_DROP_DATABASE') == 'true':
        raise RuntimeError('runtime.env 的数据库/密钥配置不兼容，停止发布。')
    # The two environments must never share a signing secret.
    sibling = ENVIRONMENTS['production' if ENV == 'beta' else 'beta']['base'] / 'runtime.env'
    if sibling.is_file():
        try:
            sibling_values = dict(line.split('=', 1) for line in sibling.read_text().splitlines() if '=' in line and not line.lstrip().startswith('#'))
        except OSError:
            sibling_values = {}
        if sibling_values.get('PAYLOAD_SECRET') and sibling_values.get('PAYLOAD_SECRET') == values.get('PAYLOAD_SECRET'):
            raise RuntimeError('两个环境使用了相同的 PAYLOAD_SECRET，停止发布；请为 Beta 生成独立密钥。')
    config = {'services': {'web': {
        'image': IMAGE, 'container_name': CONTAINER, 'platform': 'linux/amd64',
        'user': '1000:1000', 'working_dir': '/app', 'command': ['node', 'start-production.mjs'],
        'init': True, 'restart': 'unless-stopped', 'network_mode': 'host',
        'env_file': [str(settings)], 'volumes': [f'{BASE}/current:/app', f'{BASE}/data:/data'],
        'mem_limit': MEMORY, 'stop_grace_period': '30s',
        'logging': {'driver': 'json-file', 'options': {'max-size': '10m', 'max-file': '3'}}}}}
    write_json(BASE / 'deploy-compose.json', config)
    run('docker', 'compose', 'version')
    # Pull before stopping the current service.
    run('docker', 'pull', IMAGE)


def beta_tools(release=None):
    directory = BASE / 'tools'
    if release:
        directory.mkdir(mode=0o700, exist_ok=True)
        for name in ('beta-refresh-data.py', 'beta-refresh-data.sh', 'beta-snapshot.py'):
            source = release / name
            if not source.is_file():
                raise RuntimeError('Beta 运行包缺少数据刷新工具：' + name)
            shutil.copy2(source, directory / name)
        shutil.copytree(release / 'beta-edge', directory / 'beta-edge', dirs_exist_ok=True)
    spec = importlib.util.spec_from_file_location('beta_refresh', directory / 'beta-refresh-data.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def activate(archive, digest, release_id, site_url, source=False, commit=None):
    verify_digest(archive, digest)
    current = BASE / 'current'
    if current.exists() and not current.is_symlink():
        raise RuntimeError('current 不是受管版本链接；不会覆盖现有目录。')
    last = BASE / 'last-deploy.json'
    prior = json.loads(last.read_text()) if last.exists() and ENV != 'beta' else {}
    if prior.get('status') in ('failed', 'preparing') and prior.get('previous'):
        raise RuntimeError('上次发布未完成，请先 rollback --restore-data，保留原回退依据。')
    release = BASE / 'releases' / release_id
    if release.exists():
        raise RuntimeError('版本目录已存在；不会覆盖。')
    beta_paused = False
    refresh_started = False
    try:
        if source:
            beta_paused = build_from_source(
                archive, release, commit, site_url, keep_beta_paused=(ENV == 'beta'),
            )
        else:
            release.mkdir(parents=True)
            unpack(archive, release)
        for file in ('server.js', 'start-production.mjs', 'prepare-runtime.mjs', 'release.json'):
            if not (release / file).is_file():
                raise RuntimeError('运行包不完整：' + file)
        manifest = json.loads((release / 'release.json').read_text())
        if manifest.get('environment', 'production') != ENV:
            raise RuntimeError('运行包的构建环境与部署环境不符。')
        if source and manifest.get('commit') != commit:
            raise RuntimeError('源码构建产物的提交号与预期不符。')
        setup(site_url)
        if ENV == 'beta':
            sync_maintenance(release / 'maintenance', BASE)
            tools = beta_tools(release)
            run('chown', '-R', '1000:1000', str(release))
            refresh_started = True
            tools.refresh(candidate=release, locked=True, beta=BASE)
            print('Beta 发布及数据快照刷新成功：', release_id)
            return
    except BaseException:
        if ENV == 'beta' and beta_paused and should_resume_beta_after_failure(BASE, refresh_started):
            try:
                resume_beta_after_build(BASE)
            except Exception as resume_error:
                print('部署失败后恢复 Beta 站点失败：', resume_error, flush=True)
        raise
    sync_maintenance(release / 'maintenance', BASE)
    run('chown', '-R', '1000:1000', str(release), str(BASE / 'data'))
    previous = str(current.resolve()) if current.is_symlink() else None
    if prior.get('status') in ('failed', 'preparing') and not prior.get('previous'):
        previous = None
    state = {'previous': previous, 'release': str(release), 'backup': None, 'status': 'preparing'}
    compose('stop', 'web')
    try:
        backup = BASE / 'backups' / f'{release_id}.tar.gz'
        with tarfile.open(backup, 'w:gz') as stream:
            stream.add(BASE / 'data', arcname='data')
        backup.chmod(0o600)
        state['backup'] = str(backup)
        write_json(BASE / 'last-deploy.json', state)
    except Exception:
        if previous:
            compose('up', '-d', 'web')
        raise
    try:
        switch(release)
        compose('up', '-d', '--force-recreate', 'web')
        if not healthy():
            raise RuntimeError('新版未通过健康检查')
        state['status'] = 'healthy'
        write_json(BASE / 'last-deploy.json', state)
        print('发布成功：', release_id)
    except Exception:
        with contextlib.suppress(Exception):
            compose('stop', 'web')
        state['status'] = 'failed'
        write_json(BASE / 'last-deploy.json', state)
        print('新版已停止；旧程序、迁移前数据备份均已保留。执行 deploy.sh rollback --restore-data 可恢复上一版。')
        raise


def rollback():
    if ENV == 'beta':
        beta_tools().rollback(locked=True, beta=BASE)
        print('已恢复上一组 Beta 程序和数据。')
        return
    state = json.loads((BASE / 'last-deploy.json').read_text())
    if state['status'] == 'rolled-back' or not state.get('previous') or not state.get('backup'):
        raise RuntimeError('没有可回退的上一版；首次部署失败请修正原因后重新发布。')
    previous = Path(state['previous'])
    if not previous.is_dir():
        raise RuntimeError('上一版目录不存在')
    restored = BASE / f'restore-{time.time_ns()}'
    restored.mkdir()
    unpack(Path(state['backup']), restored)
    if not (restored / 'data').is_dir():
        raise RuntimeError('备份不包含 data')
    compose('stop', 'web')
    retained = BASE / f'data-before-rollback-{time.time_ns()}'
    (BASE / 'data').rename(retained)
    (restored / 'data').rename(BASE / 'data')
    run('chown', '-R', '1000:1000', str(BASE / 'data'))
    switch(previous)
    compose('up', '-d', '--force-recreate', 'web')
    if not healthy():
        compose('stop', 'web')
        raise RuntimeError('回退后健康检查失败，已停止；数据现场位于 ' + str(retained))
    state['status'] = 'rolled-back'
    write_json(BASE / 'last-deploy.json', state)
    print('已恢复上一版及部署前数据。回退前的数据另存于：', retained)


def validate_site_url(site_url, environment=None):
    """A Beta deployment must never be pointed at the live domain, or the reverse."""
    environment = environment or ENV
    url = urlparse(site_url or '')
    if url.scheme != 'https' or not url.hostname or url.username or url.password or any(c in (site_url or '') for c in '\r\n'):
        raise ValueError('Invalid site URL')
    if environment == 'beta' and url.hostname != 'beta.merakt.cn':
        raise ValueError('Beta 部署必须使用 https://beta.merakt.cn，拒绝其他域名。')
    if environment == 'production' and url.hostname == 'beta.merakt.cn':
        raise ValueError('正式环境不能使用 Beta 域名。')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['deploy', 'rollback'])
    parser.add_argument('--archive', type=Path)
    parser.add_argument('--digest')
    parser.add_argument('--release')
    parser.add_argument('--site-url')
    parser.add_argument('--env', choices=ENVIRONMENTS, default='production')
    parser.add_argument('--source', action='store_true')
    parser.add_argument('--commit')
    args = parser.parse_args()
    configure(args.env)
    if os.geteuid() != 0:
        raise RuntimeError('云端发布助手需要 sudo 权限。')
    commit = None
    if args.source:
        if args.action != 'deploy':
            raise ValueError('--source 仅可用于 deploy 操作。')
        commit = (args.commit or '').strip().lower()
        if not re.fullmatch(r'[0-9a-f]{40}', commit):
            raise ValueError('源码构建部署必须提供完整的 40 位 --commit。')
    if args.action == 'deploy':
        if not args.archive or not re.fullmatch(r'[0-9a-f]{64}', args.digest or '') or not re.fullmatch(r'[0-9A-Za-z-]+', args.release or ''):
            raise ValueError('Invalid release arguments')
        validate_site_url(args.site_url)
    os.umask(0o077)
    BASE.mkdir(parents=True, exist_ok=True)
    with (BASE / '.deploy.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.action == 'deploy':
            activate(args.archive, args.digest, args.release, args.site_url, source=args.source, commit=commit)
        else:
            rollback()


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('发布停止：', error)
        raise SystemExit(1)
