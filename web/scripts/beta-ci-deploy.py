#!/usr/bin/env python3
"""Build, smoke-verify, and deploy the Beta environment from GitHub Actions."""
import argparse
import importlib.util
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import sys
import tarfile
import tempfile
import time

WEB = Path(__file__).resolve().parent.parent
ENVIRONMENT = 'beta'
SITE_URL = 'https://beta.merakt.cn'
REQUIRED_SSH_SECRETS = (
    'BETA_SSH_HOST',
    'BETA_SSH_USER',
    'BETA_SSH_KEY',
    'BETA_SSH_KNOWN_HOSTS',
)


def load_deploy_module():
    path = Path(__file__).with_name('deploy.py')
    spec = importlib.util.spec_from_file_location('merak_deploy', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_notify_module():
    path = Path(__file__).with_name('deploy-notify.py')
    spec = importlib.util.spec_from_file_location('merak_deploy_notify', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def is_truthy(value):
    return str(value or '').strip().lower() in ('1', 'true', 'yes')


def resolve_commit(repo, supplied=None):
    if supplied is not None and str(supplied).strip():
        commit = str(supplied).strip().lower()
    else:
        commit = subprocess.run(
            ['git', '-C', str(repo), 'rev-parse', 'HEAD'],
            check=True,
            text=True,
            stdout=subprocess.PIPE,
        ).stdout.strip().lower()
    if not re.fullmatch(r'[0-9a-f]{40}', commit):
        raise ValueError(f'无效的完整 Git SHA：{commit}')
    return commit


def parse_ssh_config(env, dry_run=False, event_name=''):
    if dry_run or is_truthy(env.get('BETA_DRY_RUN')):
        return None
    values = {key: (env.get(key) or '').strip() for key in REQUIRED_SSH_SECRETS}
    missing = [key for key in REQUIRED_SSH_SECRETS if not values[key]]
    if len(missing) == len(REQUIRED_SSH_SECRETS):
        if event_name == 'push':
            print(
                '::warning::未配置 Beta SSH Secrets（'
                + ', '.join(REQUIRED_SSH_SECRETS)
                + '），本次仅执行构建、测试与冒烟预检，跳过云端上传部署。',
                flush=True,
            )
            return None
        raise ValueError('缺少 Beta SSH Secrets：' + ', '.join(missing))
    if missing:
        raise ValueError('Beta SSH Secrets 配置不完整，缺少：' + ', '.join(missing))

    host = values['BETA_SSH_HOST']
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', host):
        raise ValueError('BETA_SSH_HOST 格式无效，仅允许主机名或 IPv4 地址。')

    user = values['BETA_SSH_USER']
    if user.startswith('-') or not re.fullmatch(r'[A-Za-z0-9_.-]+', user):
        raise ValueError('BETA_SSH_USER 格式无效。')

    raw_port = (env.get('BETA_SSH_PORT') or '').strip() or '22'
    if not re.fullmatch(r'[0-9]+', raw_port):
        raise ValueError('BETA_SSH_PORT 必须是 1-65535 之间的整数。')
    port = int(raw_port)
    if port < 1 or port > 65535:
        raise ValueError('BETA_SSH_PORT 必须在 1-65535 之间。')

    return {
        'host': host,
        'user': user,
        'port': port,
        'key': values['BETA_SSH_KEY'],
        'known_hosts': values['BETA_SSH_KNOWN_HOSTS'],
    }


def ssh_options(port, key_path, known_hosts_path, is_scp=False):
    return [
        '-o', 'BatchMode=yes',
        '-o', 'StrictHostKeyChecking=yes',
        '-o', f'UserKnownHostsFile={known_hosts_path}',
        '-o', 'IdentitiesOnly=yes',
        '-i', str(key_path),
        '-o', 'ConnectTimeout=20',
        '-o', 'ServerAliveInterval=15',
        '-o', 'ServerAliveCountMax=4',
        '-P' if is_scp else '-p', str(port),
    ]


def write_private_file(path, content):
    text = content.replace('\r\n', '\n')
    if not text.endswith('\n'):
        text += '\n'
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as stream:
        os.fchmod(stream.fileno(), 0o600)
        stream.write(text)


def verify_source(web_dir):
    cwd = str(web_dir)
    prod_env = {**os.environ, 'SITE_ENV': 'production'}
    subprocess.run(['npm', 'ci', '--prefer-offline', '--no-audit', '--no-fund'], cwd=cwd, check=True, text=True)
    subprocess.run(['npm', 'run', 'typecheck'], cwd=cwd, check=True, text=True)
    subprocess.run(['npm', 'test'], cwd=cwd, check=True, text=True, env=prod_env)
    subprocess.run(['npm', 'run', 'test:flight-worker'], cwd=cwd, check=True, text=True, env=prod_env)
    subprocess.run([sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/deployment'], cwd=cwd, check=True, text=True)
    subprocess.run([sys.executable, '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_beta_*.py'], cwd=cwd, check=True, text=True)


def build_source_archive(web_dir, root, assets_dir=None, deploy_mod=None):
    deploy_mod = deploy_mod or load_deploy_module()
    stage_out = root / 'source-stage'
    stage_out.mkdir(parents=True, exist_ok=True)
    script = web_dir / 'scripts/package-linux.sh'
    command = ['bash', str(script), '--source-only', '--output', str(stage_out)]
    if assets_dir is not None:
        command.extend(['--assets', str(assets_dir)])
    subprocess.run(
        command,
        check=True,
        text=True,
        env={
            **os.environ,
            'SITE_ENV': ENVIRONMENT,
            'SERVER_URL': SITE_URL,
            'NEXT_PUBLIC_LOCAL_MEDIA': '0',
        },
    )
    gz_archive = stage_out / 'merak-source.tar.gz'
    if not gz_archive.is_file():
        raise RuntimeError('未找到生成的源码构建包：' + str(gz_archive))
    xz_archive = root / 'merak-source.tar.xz'
    with tarfile.open(gz_archive, 'r:gz') as src, tarfile.open(xz_archive, 'w:xz', preset=6) as dst:
        for member in src.getmembers():
            extracted = src.extractfile(member) if member.isfile() else None
            try:
                dst.addfile(member, extracted)
            finally:
                if extracted is not None:
                    extracted.close()
    gz_archive.unlink()
    return xz_archive, deploy_mod.digest(xz_archive)


def build_and_verify(web_dir, commit, root, assets_dir=None, deploy_mod=None):
    deploy_mod = deploy_mod or load_deploy_module()
    output = root / 'output'
    output.mkdir(parents=True, exist_ok=True)
    script = web_dir / 'scripts/package-linux.sh'
    command = ['bash', str(script), '--output', str(output)]
    if assets_dir is not None:
        command.extend(['--assets', str(assets_dir)])
    subprocess.run(
        command,
        check=True,
        text=True,
        env={
            **os.environ,
            'GIT_SHA': commit,
            'SITE_ENV': ENVIRONMENT,
            'SERVER_URL': SITE_URL,
            'NEXT_PUBLIC_LOCAL_MEDIA': '0',
        },
    )
    archives = list(output.glob('*.tar.gz'))
    if len(archives) != 1:
        raise RuntimeError('未找到唯一的 Beta 构建包。')
    archive = archives[0]
    archive_digest = deploy_mod.digest(archive)
    sha_file = archive.with_suffix(archive.suffix + '.sha256')
    if not sha_file.is_file():
        raise RuntimeError('Beta 构建包缺少 sha256 校验文件。')
    parts = sha_file.read_text(encoding='utf-8').strip().split()
    if len(parts) < 2 or parts[0] != archive_digest or parts[-1] != archive.name:
        raise RuntimeError('Beta 构建包 sha256 校验与文件内容不一致。')
    smoke_root = root / 'smoke'
    smoke_root.mkdir(parents=True, exist_ok=True)
    deploy_mod.smoke(archive, smoke_root, ENVIRONMENT)
    return archive, archive_digest


def run_ssh_command(*args):
    return subprocess.run(
        [str(a) for a in args],
        check=True,
        text=True,
        stdin=subprocess.DEVNULL,
    )


def retry_ssh_call(fn, retry_delay=5, attempts=3):
    for attempt in range(1, attempts + 1):
        try:
            return fn()
        except subprocess.CalledProcessError:
            if attempt == attempts:
                raise
            time.sleep(retry_delay)


def upload_and_activate(web_dir, archive, archive_digest, release_id, ssh_config, retry_delay=5, commit=None, source_mode=False):
    if not re.fullmatch(r'[0-9A-Za-z-]+', release_id):
        raise ValueError(f'Invalid release ID: {release_id}')
    if not re.fullmatch(r'[0-9a-f]{64}', archive_digest):
        raise ValueError(f'Invalid archive digest: {archive_digest}')
    if source_mode and not re.fullmatch(r'[0-9a-f]{40}', commit or ''):
        raise ValueError(f'Invalid commit for source mode: {commit}')
    with tempfile.TemporaryDirectory(prefix='merak-beta-ssh-') as ssh_dir:
        os.chmod(ssh_dir, 0o700)
        key_path = Path(ssh_dir) / 'id'
        known_hosts_path = Path(ssh_dir) / 'known_hosts'
        write_private_file(key_path, ssh_config['key'])
        write_private_file(known_hosts_path, ssh_config['known_hosts'])
        target_host = f"{ssh_config['user']}@{ssh_config['host']}"
        remote = f'/tmp/merak-upload-beta-{secrets.token_hex(8)}'
        ssh_args = ssh_options(ssh_config['port'], key_path, known_hosts_path, is_scp=False)
        scp_args = ssh_options(ssh_config['port'], key_path, known_hosts_path, is_scp=True)
        try:
            retry_ssh_call(
                lambda: run_ssh_command('ssh', *ssh_args, target_host, shlex.join(['mkdir', '-p', '-m', '700', remote])),
                retry_delay=retry_delay,
            )
            target_script = web_dir / 'scripts/deploy-target.py'
            retry_ssh_call(
                lambda: run_ssh_command(
                    'scp', '-q', *scp_args,
                    str(archive), str(target_script), f'{target_host}:{remote}/',
                ),
                retry_delay=retry_delay,
            )
            activate_args = [
                'sudo', '-n', '/usr/bin/python3', f'{remote}/deploy-target.py', 'deploy',
                '--archive', f'{remote}/{archive.name}',
                '--digest', archive_digest,
                '--release', release_id,
                '--site-url', SITE_URL,
                '--env', ENVIRONMENT,
            ]
            if source_mode:
                activate_args.extend(['--source', '--commit', commit])
            activate_cmd = shlex.join(activate_args)
            run_ssh_command('ssh', *ssh_args, target_host, activate_cmd)
        finally:
            subprocess.run(
                ['ssh', *ssh_args, target_host, shlex.join(['rm', '-rf', remote])],
                check=False,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )


def write_step_summary(summary_path, commit, release_id, archive_digest, mode, site_url=SITE_URL, notify_result=None):
    if not summary_path:
        return
    labels = {
        'deployed': '已构建、预检并部署到 Beta',
        'dry-run': '仅构建与预检（dry-run）',
        'build-only-unconfigured': '仅构建与预检（未配置 Beta SSH Secrets）',
    }
    lines = [
        '## Beta Auto Deploy',
        '',
        f'- **Mode**: `{mode}` ({labels.get(mode, mode)})',
        f'- **Target**: {site_url}',
        f'- **Commit**: `{commit}`',
        f'- **Release ID**: `{release_id}`',
        f'- **Archive SHA-256**: `{archive_digest}`',
    ]
    if notify_result is not None:
        lines.append(f"- **Notifications**: Bark `{notify_result.get('bark', 'skipped')}` · Email `{notify_result.get('email', 'skipped')}`")
    lines.append('')
    with Path(summary_path).open('a', encoding='utf-8') as stream:
        stream.write('\n'.join(lines))


def main():
    parser = argparse.ArgumentParser(description='CI 自动化构建、预检并发布 Beta 测试站。')
    parser.add_argument('--dry-run', action='store_true', help='仅构建与冒烟预检，不上传云端')
    parser.add_argument('--commit', help='显式指定 40 位完整 Git SHA')
    parser.add_argument('--assets', type=Path, help='可选：静态公开素材目录')
    args = parser.parse_args()

    if args.assets is not None and not args.assets.is_dir():
        raise ValueError('--assets 必须指向已存在的目录。')

    ssh_config = parse_ssh_config(
        os.environ,
        dry_run=args.dry_run,
        event_name=os.environ.get('GITHUB_EVENT_NAME', ''),
    )
    repo = subprocess.run(
        ['git', '-C', str(WEB), 'rev-parse', '--show-toplevel'],
        check=True,
        text=True,
        stdout=subprocess.PIPE,
    ).stdout.strip()
    commit = resolve_commit(repo, args.commit)
    release_id = time.strftime('%Y%m%d-%H%M%S', time.gmtime()) + '-' + commit[:12] + '-' + secrets.token_hex(2)
    print(f'Beta 自动构建提交：{commit}（release={release_id}）', flush=True)

    notify_result = None
    started_at = time.monotonic()

    with tempfile.TemporaryDirectory(prefix='merak-beta-ci-') as temporary:
        if ssh_config is not None:
            notify_mod = load_notify_module()
            commit_subject = notify_mod.read_commit_subject(repo, commit)
            try:
                verify_source(WEB)
                archive, archive_digest = build_source_archive(
                    WEB, Path(temporary), assets_dir=args.assets,
                )
                size_kib = archive.stat().st_size / 1024
                print(f'源码包已生成：{archive.name}（{size_kib:.1f} KiB），准备上传至云端构建并部署。', flush=True)
                upload_and_activate(
                    WEB, archive, archive_digest, release_id, ssh_config,
                    commit=commit, source_mode=True,
                )
                mode = 'deployed'
                print(f'Beta 自动部署完成：{SITE_URL}', flush=True)
            except Exception as error:
                notify_mod.notify_deploy(
                    {
                        'environment': ENVIRONMENT,
                        'status': 'failed',
                        'commit': commit,
                        'commit_subject': commit_subject,
                        'release_id': release_id,
                        'site_url': SITE_URL,
                        'duration_seconds': time.monotonic() - started_at,
                        'error': str(error),
                    },
                    os.environ,
                )
                raise
            notify_result = notify_mod.notify_deploy(
                {
                    'environment': ENVIRONMENT,
                    'status': 'success',
                    'commit': commit,
                    'commit_subject': commit_subject,
                    'release_id': release_id,
                    'site_url': SITE_URL,
                    'duration_seconds': time.monotonic() - started_at,
                },
                os.environ,
            )
        else:
            archive, archive_digest = build_and_verify(
                WEB, commit, Path(temporary), assets_dir=args.assets,
            )
            is_dry = args.dry_run or is_truthy(os.environ.get('BETA_DRY_RUN'))
            mode = 'dry-run' if is_dry else 'build-only-unconfigured'
            print(f'Beta 构建与预检完成（mode={mode}）。', flush=True)

    write_step_summary(
        os.environ.get('GITHUB_STEP_SUMMARY'),
        commit=commit,
        release_id=release_id,
        archive_digest=archive_digest,
        mode=mode,
        notify_result=notify_result,
    )


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Beta 自动部署失败：', error, file=sys.stderr)
        raise SystemExit(1)
