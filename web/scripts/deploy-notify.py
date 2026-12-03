#!/usr/bin/env python3
"""Send Production and Beta deployment notifications via Bark and F1 Race Control email."""
import argparse
from datetime import datetime, timedelta, timezone
from email.header import Header
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr, parseaddr
import html
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import subprocess
import sys
import urllib.error
from urllib.parse import urlparse
import urllib.request

CST = timezone(timedelta(hours=8))
DEFAULT_BARK_SERVER = 'https://api.day.app/'
DEFAULT_AVATAR_ICON = 'https://merakt.cn/images/card/avatar.webp'
DEFAULT_MAIL_FROM = 'noreply@merakt.cn'
DEFAULT_MAIL_FROM_NAME = 'Merak · Race Control'


def format_cst_timestamp(ts=None):
    dt = datetime.now(CST) if ts is None else datetime.fromtimestamp(float(ts), CST)
    return dt.strftime('%Y-%m-%d %H:%M:%S UTC+8')


def format_duration(seconds=None):
    if seconds is None:
        return '--'
    try:
        total = max(0, int(round(float(seconds))))
    except (TypeError, ValueError):
        return '--'
    minutes, secs = divmod(total, 60)
    hours, minutes = divmod(minutes, 60)
    if hours:
        return f'{hours}h {minutes}m {secs}s'
    if minutes:
        return f'{minutes}m {secs}s'
    return f'{secs}s'


def sanitize_error(message, max_len=240):
    if not message:
        return ''
    text = str(message)
    text = re.sub(
        r'-----BEGIN [A-Z0-9 ]+PRIVATE KEY-----.*?-----END [A-Z0-9 ]+PRIVATE KEY-----',
        '[REDACTED_KEY]',
        text,
        flags=re.DOTALL,
    )
    text = re.sub(r'(?i)(authorization\s*:\s*\S+\s+)\S+', r'\1[REDACTED]', text)
    text = re.sub(r'(?i)\b(bearer|token|device_key|password|secret)\b\s*[:=]\s*\S+', r'\1=[REDACTED]', text)
    text = re.sub(r'\s+', ' ', text).strip()
    cmd_match = re.match(
        r"^Command\s+'?\[['\"]([^'\"]+)['\"](?:,.*)?\]'?\s+returned non-zero exit status\s+(\d+)\.?$",
        text,
    )
    if cmd_match:
        binary = Path(cmd_match.group(1)).name
        code = cmd_match.group(2)
        hint = ''
        if 'deploy-target.py' in text:
            hint = ' (deploy-target.py)'
        elif 'mkdir' in text:
            hint = ' (mkdir)'
        text = f'{binary}{hint} 执行失败（exit {code}，详见构建日志）'
    if len(text) > max_len:
        return text[: max_len - 3].rstrip() + '...'
    return text


def read_commit_subject(repo_dir, commit):
    if not repo_dir or not commit:
        return ''
    try:
        result = subprocess.run(
            ['git', '-C', str(repo_dir), 'log', '-1', '--pretty=%s', str(commit)],
            check=True,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=5,
        )
        return re.sub(r'\s+', ' ', result.stdout).strip()[:140]
    except Exception:
        return ''


def build_run_url(env):
    server = (env.get('GITHUB_SERVER_URL') or '').strip().rstrip('/')
    repo = (env.get('GITHUB_REPOSITORY') or '').strip().strip('/')
    run_id = (env.get('GITHUB_RUN_ID') or '').strip()
    if not server or not repo or not run_id:
        return ''
    parsed = urlparse(server)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
        return ''
    if not re.fullmatch(r'[A-Za-z0-9._-]+/[A-Za-z0-9._-]+', repo):
        return ''
    if not re.fullmatch(r'[0-9]+', run_id):
        return ''
    return f'{server}/{repo}/actions/runs/{run_id}'


def _first_env(env, *keys, default=''):
    for key in keys:
        val = (env.get(key) or '').strip()
        if val:
            return val
    return default


def _normalize_bark_push_url(raw_url):
    text = (raw_url or DEFAULT_BARK_SERVER).strip()
    if any(c in text for c in '\r\n\t '):
        raise ValueError('Bark server URL contains invalid whitespace')
    parsed = urlparse(text)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('Bark server URL must use https:// without embedded credentials')
    base_path = parsed.path.rstrip('/')
    if not base_path.endswith('/push'):
        base_path = f'{base_path}/push'
    return parsed._replace(path=base_path, params='', query='', fragment='').geturl()


def build_bark_payload(event, device_key):
    env_name = (event.get('environment') or 'production').lower()
    is_prod = env_name == 'production'
    is_success = (event.get('status') or 'success') == 'success'

    if is_prod and is_success:
        title = '🟢 正式站已上线 · Merakt.cn'
    elif is_prod and not is_success:
        title = '🔴 正式站部署失败 · Merakt.cn'
    elif is_success:
        title = '🔵 Beta 已上线 · beta.merakt.cn'
    else:
        title = '🟠 Beta 部署失败 · beta.merakt.cn'

    commit = (event.get('commit') or '')[:7] or 'LOCAL'
    subject = (event.get('commit_subject') or '').strip()
    commit_line = f'提交：{commit}' + (f' · {subject}' if subject else '')
    release_id = event.get('release_id') or '--'
    duration = format_duration(event.get('duration_seconds'))
    deployed_at = event.get('deployed_at') or format_cst_timestamp()

    body_lines = [
        commit_line,
        f'版本：{release_id}',
        f'耗时：{duration} · {deployed_at}',
    ]
    if not is_success:
        err = sanitize_error(event.get('error'))
        if err:
            body_lines.append(f'原因：{err}')

    site_url = event.get('site_url') or ('https://merakt.cn' if is_prod else 'https://beta.merakt.cn')
    run_url = event.get('run_url') or ''
    target_url = site_url if is_success else (run_url or site_url)

    return {
        'device_key': device_key,
        'title': title,
        'body': '\n'.join(body_lines),
        'group': 'MerakDeploy',
        'url': target_url,
        'level': 'timeSensitive' if (is_prod or not is_success) else 'active',
        'icon': DEFAULT_AVATAR_ICON,
    }


def send_bark(event, env, timeout=10):
    device_key = _first_env(env, 'DEPLOY_BARK_KEY', 'BARK_KEY')
    if not device_key:
        return ('skipped', None)
    try:
        push_url = _normalize_bark_push_url(
            _first_env(env, 'DEPLOY_BARK_SERVER_URL', 'BARK_SERVER_URL', default=DEFAULT_BARK_SERVER)
        )
        payload = json.dumps(build_bark_payload(event, device_key)).encode('utf-8')
        request = urllib.request.Request(
            push_url,
            data=payload,
            method='POST',
            headers={'Content-Type': 'application/json; charset=utf-8'},
        )
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status_code = getattr(response, 'status', 200)
            body = json.loads(response.read().decode('utf-8') or '{}')
            if status_code != 200 or body.get('code') != 200:
                return ('failed', f'Bark returned status={status_code} code={body.get("code")}')
        return ('sent', None)
    except urllib.error.HTTPError as error:
        return ('failed', f'Bark HTTP {error.code}')
    except Exception as error:
        return ('failed', sanitize_error(f'{type(error).__name__}: {error}', max_len=140))


def build_deploy_email(event):
    env_name = (event.get('environment') or 'production').lower()
    is_prod = env_name == 'production'
    is_success = (event.get('status') or 'success') == 'success'
    site_url = event.get('site_url') or ('https://merakt.cn' if is_prod else 'https://beta.merakt.cn')
    run_url = event.get('run_url') or ''
    commit = (event.get('commit') or '')[:7] or 'LOCAL'
    subject_line = (event.get('commit_subject') or '').strip()
    commit_display = f'{commit} · {subject_line}' if subject_line else commit
    release_id = event.get('release_id') or '--'
    duration = format_duration(event.get('duration_seconds'))
    deployed_at = event.get('deployed_at') or format_cst_timestamp()
    actor = (event.get('actor') or '').strip() or 'GitHub Actions'
    err = sanitize_error(event.get('error'))

    if is_prod and is_success:
        subject = f'RACE CONTROL · 正式站已上线 ({commit}) / Production Live'
        flag = '#2fd07b'
        livery = '#e10600'
        chip = 'GREEN FLAG'
        banner = 'RACE CONTROL · PRODUCTION DEPLOY'
        env_badge = 'PRODUCTION · MERAKT.CN'
        title = 'PRODUCTION LIVE'
        title_zh = '新版本已正式上线'
        radio = 'Green flag, green flag. 正式站新版本已通过健康检查并完成切换。'
        zh_lines = [
            f'正式站 {site_url} 已完成云端构建、健康检查与无缝切换，当前已对外提供服务。',
            f'本次上线提交：{commit_display}',
        ]
        en_lines = [
            f'Production ({site_url}) passed health checks and switched live cleanly.',
        ]
        cta_label = '访问正式站 / Open Merakt.cn'
        cta_url = site_url
    elif not is_prod and is_success:
        subject = f'RACE CONTROL · Beta 已上线 ({commit}) / Beta Live'
        flag = '#2f7fe0'
        livery = '#2349ed'
        chip = 'BLUE FLAG · BETA'
        banner = 'RACE CONTROL · BETA AUTO DEPLOY'
        env_badge = 'BETA · TEST ENVIRONMENT'
        title = 'BETA LIVE'
        title_zh = 'Beta 测试站已更新上线'
        radio = 'Copy that. Beta 测试站已完成构建与快照刷新。'
        zh_lines = [
            f'Beta 测试环境 {site_url} 已完成构建、验收与数据快照刷新。',
            f'本次测试提交：{commit_display}',
        ]
        en_lines = [
            f'Beta ({site_url}) completed build verification and snapshot refresh.',
        ]
        cta_label = '访问 Beta 站 / Open Beta'
        cta_url = site_url
    else:
        env_title = '正式站' if is_prod else 'Beta'
        subject = f'RED FLAG · {env_title}部署失败 ({commit}) / Deploy Aborted'
        flag = '#e5304a'
        livery = '#e10600'
        chip = 'RED FLAG'
        banner = 'RACE CONTROL · DEPLOY ABORTED'
        env_badge = 'PRODUCTION · MERAKT.CN' if is_prod else 'BETA · TEST ENVIRONMENT'
        title = 'DEPLOY ABORTED'
        title_zh = f'{env_title}部署流程中止'
        radio = 'Red flag, red flag. 部署未通过校验或切换中止，请查看构建日志。'
        zh_lines = [
            f'{env_title}（{site_url}）在本次构建或发布阶段中止，线上上一可用版本与数据备份保持保留。',
            f'错误摘要：{err}' if err else '请打开 GitHub Actions 运行日志查看详细报错。',
        ]
        en_lines = [
            f'Deployment to {site_url} aborted before cutover; previous healthy release remains preserved.',
        ]
        cta_label = '查看构建日志 / View Workflow Run' if run_url else '查看站点 / Open Site'
        cta_url = run_url or site_url

    sheet_rows = [
        ('ENV 环境', 'PRODUCTION' if is_prod else 'BETA'),
        ('TARGET 目标', site_url),
        ('COMMIT 提交', commit_display),
        ('RELEASE 版本', release_id),
        ('DURATION 耗时', duration),
        ('TIME 时间', deployed_at),
        ('ACTOR 触发者', actor),
    ]
    if not is_success and err:
        sheet_rows.append(('ERROR 原因', err))

    text_lines = [
        f'{chip} · {banner}',
        env_badge,
        '',
        f'{title} — {title_zh}',
        '',
        f'TEAM RADIO · RACE CONTROL -> MERAK',
        f'“{radio}”',
        '',
        *zh_lines,
        '',
        *[f'{label}: {val}' for label, val in sheet_rows],
        '',
        *en_lines,
        '',
        f'{cta_label}: {cta_url}',
        *( [f'Actions Run: {run_url}'] if run_url and cta_url != run_url else [] ),
        '',
        '— Merak · 数字围场 · Race Control CI',
    ]
    text_body = '\n'.join(text_lines)

    body_font = "-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Segoe UI',Arial,sans-serif"
    mono_font = "'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace"
    display_font = "Formula1,'Arial Black','Helvetica Neue',Arial,sans-serif"
    e = html.escape

    def cell(style, content, attrs=''):
        extra = f' {attrs}' if attrs else ''
        return f'<td{extra} style="{style}">{content}</td>'

    chequer = ''.join(
        '<tr>'
        + ''.join(
            f'<td bgcolor="{"#ffffff" if (row + col) % 2 else "#0d121b"}" style="height:7px;line-height:7px;font-size:0">&nbsp;</td>'
            for col in range(40)
        )
        + '</tr>'
        for row in range(2)
    )

    sheet_html = ''.join(
        '<tr>'
        + cell(
            f'padding:10px 14px;{"border-top:1px solid #e3e7ee;" if idx else ""}font:11px/1.4 {mono_font};letter-spacing:.06em;color:#6b7280;width:38%',
            e(label),
        )
        + cell(
            f'padding:10px 14px;{"border-top:1px solid #e3e7ee;" if idx else ""}font:600 13px/1.4 {mono_font};color:#15171c;word-break:break-word',
            e(val),
        )
        + '</tr>'
        for idx, (label, val) in enumerate(sheet_rows)
    )

    run_footer_link = (
        f'<br><a href="{e(run_url)}" target="_blank" style="color:#2349ed;word-break:break-all">GitHub Actions: {e(run_url)}</a>'
        if run_url
        else ''
    )

    html_body = f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><style>@media (max-width:520px){{.rc-mid{{display:none!important}}.hero-tla{{font-size:48px!important}}.px{{padding-left:22px!important;padding-right:22px!important}}}}</style><title>{e(subject)}</title></head>
<body style="margin:0;padding:0;background:#e9edf4;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">{e(radio)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e9edf4"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:600px;border-radius:10px;overflow:hidden;border-collapse:separate">

<tr><td bgcolor="#0d121b" style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
{cell(f'padding:11px 16px;background:#141b27;border-right:1px solid #1e2838;font:600 11px/1 {mono_font};letter-spacing:.08em;color:#ffffff;white-space:nowrap', f'<span style="display:inline-block;width:16px;height:10px;margin-right:9px;vertical-align:-1px;border-radius:1px;background:{flag}"></span>{e(chip)}', 'bgcolor="#141b27"')}
{cell(f'padding:11px 14px;font:11px/1.3 {mono_font};letter-spacing:.08em;color:#7d8aa0', e(banner), 'class="rc-mid"')}
{cell(f'padding:11px 16px;font:11px/1 {mono_font};letter-spacing:.04em;color:#c3cddd;white-space:nowrap', e(deployed_at), 'align="right"')}
</tr></table></td></tr>

<tr><td bgcolor="#0a0f19" style="padding:0;background:#0a0f19 repeating-linear-gradient(135deg,rgba(255,255,255,.035) 0 12px,transparent 12px 40px)"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="10" bgcolor="{livery}" style="width:10px;background:{livery};font-size:0">&nbsp;</td><td width="3" bgcolor="#ffd400" style="width:3px;background:#ffd400;font-size:0">&nbsp;</td>
<td style="padding:28px 28px 30px">
<div style="font:600 11px/1 {mono_font};letter-spacing:.16em;color:#7f95ff">{e(env_badge)}</div>
<div class="hero-tla" style="margin:16px 0 4px;font:italic 900 58px/.98 {body_font};letter-spacing:-.02em;color:#f2f5fb">{e(commit)}</div>
<div style="font:700 17px/1.4 {body_font};color:#c3cddd">{e(subject_line or release_id)}</div>
<div style="margin-top:22px;padding-top:16px;border-top:1px solid #1e2838">
<span style="font:700 21px/1.2 {display_font};letter-spacing:.03em;color:#ffffff;text-transform:uppercase">{e(title)}</span>
<span style="display:inline-block;width:8px;height:8px;margin-left:8px;background:{flag};vertical-align:2px"></span>
<div style="margin-top:4px;font:14px/1.4 {body_font};color:#93a1b8">{e(title_zh)}</div></div>
</td></tr></table></td></tr>

<tr><td class="px" style="padding:28px 32px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="border-left:3px solid {livery};padding:2px 0 2px 14px">
<div style="font:600 10.5px/1.4 {mono_font};letter-spacing:.1em;color:#6b7280">TEAM RADIO · RACE CONTROL &rarr; MERAK</div>
<div style="margin-top:6px;font:italic 600 18px/1.5 {body_font};color:#15171c">“{e(radio)}”</div>
</td></tr></table></td></tr>

<tr><td class="px" style="padding:18px 32px 0;font:15px/1.8 {body_font};color:#15171c">{''.join(f'<p style="margin:0 0 10px">{e(line)}</p>' for line in zh_lines)}</td></tr>

<tr><td class="px" style="padding:10px 32px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="#ffd400" style="border-radius:4px;background:#ffd400"><a href="{e(cta_url)}" target="_blank" style="display:inline-block;padding:14px 24px;font:700 15px/1 {body_font};letter-spacing:.02em;color:#111111;text-decoration:none">{e(cta_label)} &rarr;</a></td>
</tr></table></td></tr>

<tr><td class="px" style="padding:24px 32px 0">
<div style="margin-bottom:8px;font:600 10.5px/1 {mono_font};letter-spacing:.14em;color:#9ca3af">DEPLOYMENT TIMING SHEET</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e3e7ee;border-collapse:separate;border-radius:6px">{sheet_html}</table>
</td></tr>

<tr><td class="px" style="padding:22px 32px 0;font:13px/1.7 {body_font};color:#6b7280">{''.join(f'<p style="margin:0 0 6px">{e(line)}</p>' for line in en_lines)}</td></tr>

<tr><td class="px" style="padding:14px 32px 30px;font:12px/1.6 {body_font};color:#9ca3af">链接地址 / Direct URL:<br><a href="{e(cta_url)}" target="_blank" style="color:#2349ed;word-break:break-all">{e(cta_url)}</a>{run_footer_link}</td></tr>

<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed">{chequer}</table></td></tr>
<tr><td class="px" bgcolor="#0d121b" style="padding:18px 32px 20px">
<div style="font:600 11px/1.4 {mono_font};letter-spacing:.12em;color:#c3cddd">MERAK · 数字围场 &nbsp;<span style="color:#e10600">&#9670;</span>&nbsp; <a href="{e(site_url)}" target="_blank" style="color:#c3cddd;text-decoration:none">{e(site_url.replace('https://', '').upper())}</a></div>
<div style="margin-top:6px;font:12px/1.6 {body_font};color:#7d8aa0">此邮件由 GitHub Actions 部署流水线自动发送。 Automated Race Control deployment notice.</div>
</td></tr>

</table></td></tr></table></body></html>"""

    return subject, text_body, html_body


def send_email(event, env, timeout=15):
    raw_recipients = _first_env(env, 'DEPLOY_NOTIFY_EMAIL')
    smtp_host = _first_env(env, 'DEPLOY_SMTP_HOST', 'SMTP_HOST')
    if not raw_recipients or not smtp_host:
        return ('skipped', None)

    recipients = []
    for item in raw_recipients.split(','):
        _, addr = parseaddr(item.strip())
        if addr and '@' in addr and not any(c in addr for c in '\r\n'):
            recipients.append(addr)
    if not recipients:
        return ('failed', 'DEPLOY_NOTIFY_EMAIL has no valid recipient addresses')

    raw_port = _first_env(env, 'DEPLOY_SMTP_PORT', 'SMTP_PORT', default='465')
    if not re.fullmatch(r'[0-9]+', raw_port):
        return ('failed', 'Invalid SMTP port')
    port = int(raw_port)
    secure_raw = _first_env(env, 'DEPLOY_SMTP_SECURE', 'SMTP_SECURE')
    use_ssl = (secure_raw in ('1', 'true', 'yes')) if secure_raw else (port == 465)

    smtp_user = _first_env(env, 'DEPLOY_SMTP_USER', 'SMTP_USER')
    smtp_pass = _first_env(env, 'DEPLOY_SMTP_PASS', 'SMTP_PASS')
    mail_from = _first_env(env, 'DEPLOY_MAIL_FROM', 'MAIL_FROM') or smtp_user or DEFAULT_MAIL_FROM
    mail_from_name = _first_env(env, 'DEPLOY_MAIL_FROM_NAME', 'MAIL_FROM_NAME', default=DEFAULT_MAIL_FROM_NAME)

    subject, text_body, html_body = build_deploy_email(event)
    msg = MIMEMultipart('alternative')
    msg['Subject'] = str(Header(subject, 'utf-8'))
    msg['From'] = formataddr((str(Header(mail_from_name, 'utf-8')), mail_from))
    msg['To'] = ', '.join(recipients)
    msg.attach(MIMEText(text_body, 'plain', 'utf-8'))
    msg.attach(MIMEText(html_body, 'html', 'utf-8'))

    try:
        context = ssl.create_default_context()
        if use_ssl:
            with smtplib.SMTP_SSL(smtp_host, port, timeout=timeout, context=context) as client:
                if smtp_user and smtp_pass:
                    client.login(smtp_user, smtp_pass)
                client.sendmail(mail_from, recipients, msg.as_string())
        else:
            with smtplib.SMTP(smtp_host, port, timeout=timeout) as client:
                client.ehlo()
                client.starttls(context=context)
                client.ehlo()
                if smtp_user and smtp_pass:
                    client.login(smtp_user, smtp_pass)
                client.sendmail(mail_from, recipients, msg.as_string())
        return ('sent', None)
    except Exception as error:
        return ('failed', sanitize_error(f'{type(error).__name__}: {error}', max_len=140))


def notify_deploy(event, env=None):
    env_map = os.environ if env is None else env
    enriched = dict(event)
    enriched.setdefault('deployed_at', format_cst_timestamp())
    if not enriched.get('run_url'):
        enriched['run_url'] = build_run_url(env_map)
    if not enriched.get('actor'):
        enriched['actor'] = (env_map.get('GITHUB_ACTOR') or '').strip() or 'GitHub Actions'

    errors = []
    try:
        bark_status, bark_err = send_bark(enriched, env_map)
    except Exception as error:
        bark_status, bark_err = ('failed', sanitize_error(str(error), max_len=140))
    if bark_err:
        errors.append(f'Bark: {bark_err}')

    try:
        email_status, email_err = send_email(enriched, env_map)
    except Exception as error:
        email_status, email_err = ('failed', sanitize_error(str(error), max_len=140))
    if email_err:
        errors.append(f'Email: {email_err}')

    print(f'[notify] Bark={bark_status} Email={email_status}', flush=True)
    for item in errors:
        print(f'::warning::部署通知发送异常（不影响发布流程）：{item}', flush=True)

    return {'bark': bark_status, 'email': email_status, 'errors': errors}


def main():
    parser = argparse.ArgumentParser(description='Send or preview deployment notifications (Bark + Email).')
    parser.add_argument('--env', choices=('production', 'beta'), default='production')
    parser.add_argument('--status', choices=('success', 'failed'), default='success')
    parser.add_argument('--commit', default='local000')
    parser.add_argument('--subject', default='')
    parser.add_argument('--release', default='manual-test')
    parser.add_argument('--site-url', default='')
    parser.add_argument('--duration', type=float, default=42.0)
    parser.add_argument('--error', default='')
    parser.add_argument('--actor', default='manual')
    parser.add_argument('--dry-run', action='store_true', help='Print rendered Bark & email previews without sending')
    args = parser.parse_args()

    site_url = args.site_url or ('https://merakt.cn' if args.env == 'production' else 'https://beta.merakt.cn')
    event = {
        'environment': args.env,
        'status': args.status,
        'commit': args.commit,
        'commit_subject': args.subject or read_commit_subject(Path(__file__).resolve().parents[2], args.commit),
        'release_id': args.release,
        'site_url': site_url,
        'duration_seconds': args.duration,
        'error': args.error,
        'actor': args.actor,
        'deployed_at': format_cst_timestamp(),
        'run_url': build_run_url(os.environ),
    }

    if args.dry_run:
        bark_preview = build_bark_payload(event, '<REDACTED>')
        subject, text_body, _ = build_deploy_email(event)
        print('=== BARK PAYLOAD ===')
        print(json.dumps(bark_preview, ensure_ascii=False, indent=2))
        print('\n=== EMAIL SUBJECT ===')
        print(subject)
        print('\n=== EMAIL TEXT ===')
        print(text_body)
        return 0

    result = notify_deploy(event, os.environ)
    return 0 if not result['errors'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
