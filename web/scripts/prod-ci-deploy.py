#!/usr/bin/env python3
"""Verify, package source, and manually deploy production from GitHub Actions."""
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
ENVIRONMENT = 'production'
SITE_URL = 'https://merakt.cn'
REQUIRED_SSH_SECRETS = (
    'PROD_SSH_HOST',
    'PROD_SSH_USER',
    'PROD_SSH_KEY',
    'PROD_SSH_KNOWN_HOSTS',
)


def load_beta_ci_module():
    path = Path(__file__).with_name('beta-ci-deploy.py')
    spec = importlib.util.spec_from_file_location('merak_beta_ci', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_notify_module():
    path = Path(__file__).with_name('deploy-notify.py')
    spec = importlib.util.spec_from_file_location('merak_deploy_notify', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def ensure_manual_trigger(event_name, dry_run=False):
    if dry_run:
        return
    if event_name and event_name != 'workflow_dispatch':
        raise RuntimeError('正式站部署仅允许通过 workflow_dispatch 手动触发。')


def parse_ssh_config(env, dry_run=False, shared=None):
    shared = shared or load_beta_ci_module()
    if dry_run or shared.is_truthy(env.get('PROD_DRY_RUN')):
        return None
    values = {key: (env.get(key) or '').strip() for key in REQUIRED_SSH_SECRETS}
    missing = [key for key in REQUIRED_SSH_SECRETS if not values[key]]
    if missing:
        raise ValueError('缺少正式站 SSH Secrets：' + ', '.join(missing))

    host = values['PROD_SSH_HOST']
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', host):
        raise ValueError('PROD_SSH_HOST 格式无效，仅允许主机名或 IPv4 地址。')

    user = values['PROD_SSH_USER']
    if user.startswith('-') or not re.fullmatch(r'[A-Za-z0-9_.-]+', user):
        raise ValueError('PROD_SSH_USER 格式无效。')

    raw_port = (env.get('PROD_SSH_PORT') or '').strip() or '22'
    if not re.fullmatch(r'[0-9]+', raw_port):
        raise ValueError('PROD_SSH_PORT 必须是 1-65535 之间的整数。')
    port = int(raw_port)
    if port < 1 or port > 65535:
        raise ValueError('PROD_SSH_PORT 必须在 1-65535 之间。')

    return {
        'host': host,
        'user': user,
        'port': port,
        'key': values['PROD_SSH_KEY'],
        'known_hosts': values['PROD_SSH_KNOWN_HOSTS'],
    }


def build_source_archive(web_dir, root, assets_dir=None, deploy_mod=None, shared=None):
    shared = shared or load_beta_ci_module()
    deploy_mod = deploy_mod or shared.load_deploy_module()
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
        raise RuntimeError('未找到生成的正式站源码构建包：' + str(gz_archive))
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


def build_and_verify_dry_run(web_dir, commit, root, assets_dir=None, deploy_mod=None, shared=None):
    shared = shared or load_beta_ci_module()
    deploy_mod = deploy_mod or shared.load_deploy_module()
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
        raise RuntimeError('未找到唯一的正式站构建包。')
    archive = archives[0]
    archive_digest = deploy_mod.digest(archive)
    sha_file = archive.with_suffix(archive.suffix + '.sha256')
    if not sha_file.is_file():
        raise RuntimeError('正式站构建包缺少 sha256 校验文件。')
    parts = sha_file.read_text(encoding='utf-8').strip().split()
    if len(parts) < 2 or parts[0] != archive_digest or parts[-1] != archive.name:
        raise RuntimeError('正式站构建包 sha256 校验与文件内容不一致。')
    smoke_root = root / 'smoke'
    smoke_root.mkdir(parents=True, exist_ok=True)
    deploy_mod.smoke(archive, smoke_root, ENVIRONMENT)
    return archive, archive_digest


def upload_and_activate(web_dir, archive, archive_digest, release_id, ssh_config, commit, retry_delay=5, shared=None):
    shared = shared or load_beta_ci_module()
    if not re.fullmatch(r'[0-9A-Za-z-]+', release_id):
        raise ValueError(f'Invalid release ID: {release_id}')
    if not re.fullmatch(r'[0-9a-f]{64}', archive_digest):
        raise ValueError(f'Invalid archive digest: {archive_digest}')
    if not re.fullmatch(r'[0-9a-f]{40}', commit or ''):
        raise ValueError(f'Invalid commit for source mode: {commit}')
    with tempfile.TemporaryDirectory(prefix='merak-prod-ssh-') as ssh_dir:
        os.chmod(ssh_dir, 0o700)
        key_path = Path(ssh_dir) / 'id'
        known_hosts_path = Path(ssh_dir) / 'known_hosts'
        shared.write_private_file(key_path, ssh_config['key'])
        shared.write_private_file(known_hosts_path, ssh_config['known_hosts'])
        target_host = f"{ssh_config['user']}@{ssh_config['host']}"
        remote = f'/tmp/merak-upload-prod-{secrets.token_hex(8)}'
        ssh_args = shared.ssh_options(ssh_config['port'], key_path, known_hosts_path, is_scp=False)
        scp_args = shared.ssh_options(ssh_config['port'], key_path, known_hosts_path, is_scp=True)
        try:
            shared.run_ssh_command('ssh', *ssh_args, target_host, shlex.join(['mkdir', '-m', '700', remote]))
            target_script = web_dir / 'scripts/deploy-target.py'
            for attempt in range(1, 4):
                try:
                    shared.run_ssh_command(
                        'scp', '-q', *scp_args,
                        str(archive), str(target_script), f'{target_host}:{remote}/',
                    )
                    break
                except subprocess.CalledProcessError:
                    if attempt == 3:
                        raise
                    time.sleep(retry_delay)
            activate_cmd = shlex.join([
                'sudo', '-n', '/usr/bin/python3', f'{remote}/deploy-target.py', 'deploy',
                '--archive', f'{remote}/{archive.name}',
                '--digest', archive_digest,
                '--release', release_id,
                '--site-url', SITE_URL,
                '--env', ENVIRONMENT,
                '--source', '--commit', commit,
            ])
            shared.run_ssh_command('ssh', *ssh_args, target_host, activate_cmd)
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
        'deployed': '已校验、构建并部署到正式站',
        'dry-run': '仅构建与预检（dry-run）',
    }
    lines = [
        '## Production Deploy',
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
    parser = argparse.ArgumentParser(description='CI 手动校验、源码上传与云端构建部署正式站。')
    parser.add_argument('--dry-run', action='store_true', help='仅构建与冒烟预检，不上传云端')
    parser.add_argument('--commit', help='显式指定 40 位完整 Git SHA')
    parser.add_argument('--assets', type=Path, help='可选：静态公开素材目录')
    args = parser.parse_args()

    if args.assets is not None and not args.assets.is_dir():
        raise ValueError('--assets 必须指向已存在的目录。')

    shared = load_beta_ci_module()
    is_dry = args.dry_run or shared.is_truthy(os.environ.get('PROD_DRY_RUN'))
    ensure_manual_trigger(os.environ.get('GITHUB_EVENT_NAME', ''), dry_run=is_dry)
    ssh_config = parse_ssh_config(os.environ, dry_run=args.dry_run, shared=shared)
    repo = subprocess.run(
        ['git', '-C', str(WEB), 'rev-parse', '--show-toplevel'],
        check=True,
        text=True,
        stdout=subprocess.PIPE,
    ).stdout.strip()
    commit = shared.resolve_commit(repo, args.commit)
    release_id = time.strftime('%Y%m%d-%H%M%S', time.gmtime()) + '-' + commit[:12] + '-' + secrets.token_hex(2)
    print(f'正式站手动构建提交：{commit}（release={release_id}）', flush=True)

    notify_result = None
    started_at = time.monotonic()

    with tempfile.TemporaryDirectory(prefix='merak-prod-ci-') as temporary:
        if ssh_config is not None:
            notify_mod = load_notify_module()
            commit_subject = notify_mod.read_commit_subject(repo, commit)
            try:
                shared.verify_source(WEB)
                archive, archive_digest = build_source_archive(
                    WEB, Path(temporary), assets_dir=args.assets, shared=shared,
                )
                size_kib = archive.stat().st_size / 1024
                print(f'源码包已生成：{archive.name}（{size_kib:.1f} KiB），准备上传至云端构建并部署正式站。', flush=True)
                upload_and_activate(
                    WEB, archive, archive_digest, release_id, ssh_config, commit=commit, shared=shared,
                )
                mode = 'deployed'
                print(f'正式站手动部署完成：{SITE_URL}', flush=True)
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
            archive, archive_digest = build_and_verify_dry_run(
                WEB, commit, Path(temporary), assets_dir=args.assets, shared=shared,
            )
            mode = 'dry-run'
            print(f'正式站构建与预检完成（mode={mode}）。', flush=True)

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
        print('正式站部署失败：', error, file=sys.stderr)
        raise SystemExit(1)
