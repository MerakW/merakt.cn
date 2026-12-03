import importlib.util
import io
import json
from pathlib import Path
import smtplib
import unittest
from unittest.mock import patch
import urllib.error

ROOT = Path(__file__).resolve().parents[2]


def load_notify():
    path = ROOT / 'scripts/deploy-notify.py'
    spec = importlib.util.spec_from_file_location('deploy_notify', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


notify = load_notify()


class FakeHTTPResponse:
    def __init__(self, status, body):
        self.status = status
        self._body = body.encode('utf-8') if isinstance(body, str) else body

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class DeployNotifyTests(unittest.TestCase):
    def setUp(self):
        self.prod_success = {
            'environment': 'production',
            'status': 'success',
            'commit': 'abcdef1234567890abcdef1234567890abcdef12',
            'commit_subject': 'feat: terminal auth & easter eggs',
            'release_id': '20261203-103000-abcdef123456-01ab',
            'site_url': 'https://merakt.cn',
            'duration_seconds': 134.4,
            'deployed_at': '2026-12-03 18:30:00 UTC+8',
            'run_url': 'https://github.com/MerakW/merakt.cn/actions/runs/12345',
            'actor': 'MerakW',
        }

    def test_sanitize_error_strips_private_keys_and_tokens(self):
        raw = (
            'SSH failed -----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY----- '
            'Authorization: Bearer super-secret-jwt token=xyz123\nmore info'
        )
        cleaned = notify.sanitize_error(raw)
        self.assertNotIn('abc', cleaned)
        self.assertNotIn('super-secret-jwt', cleaned)
        self.assertNotIn('xyz123', cleaned)
        self.assertIn('[REDACTED_KEY]', cleaned)
        self.assertIn('[REDACTED]', cleaned)

    def test_sanitize_error_summarizes_called_process_error_concisely(self):
        raw_mkdir = (
            "Command '['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', "
            "'-i', '/tmp/merak-beta-ssh-xyz/id', 'user@host', 'mkdir -p -m 700 /tmp/merak-upload-beta-123']' "
            "returned non-zero exit status 255."
        )
        summary = notify.sanitize_error(raw_mkdir)
        self.assertEqual(summary, 'ssh (mkdir) 执行失败（exit 255，详见构建日志）')
        self.assertNotIn('/tmp/', summary)

        raw_deploy = "Command '['ssh', 'user@host', 'sudo /usr/bin/python3 /tmp/x/deploy-target.py deploy']' returned non-zero exit status 1."
        self.assertEqual(notify.sanitize_error(raw_deploy), 'ssh (deploy-target.py) 执行失败（exit 1，详见构建日志）')

    def test_bark_skips_when_unconfigured_and_posts_json_without_key_in_url(self):
        self.assertEqual(notify.send_bark(self.prod_success, {}), ('skipped', None))

        captured = {}

        def fake_urlopen(req, timeout=10):
            captured['url'] = req.full_url
            captured['body'] = json.loads(req.data.decode('utf-8'))
            captured['timeout'] = timeout
            return FakeHTTPResponse(200, json.dumps({'code': 200, 'message': 'success'}))

        env = {
            'DEPLOY_BARK_KEY': 'secret-bark-key-123',
            'DEPLOY_BARK_SERVER_URL': 'https://bark.example.com/',
        }
        with patch.object(notify.urllib.request, 'urlopen', side_effect=fake_urlopen):
            status, err = notify.send_bark(self.prod_success, env)

        self.assertEqual((status, err), ('sent', None))
        self.assertEqual(captured['url'], 'https://bark.example.com/push')
        self.assertNotIn('secret-bark-key-123', captured['url'])
        self.assertEqual(captured['body']['device_key'], 'secret-bark-key-123')
        self.assertIn('正式站已上线', captured['body']['title'])
        self.assertEqual(captured['body']['level'], 'timeSensitive')
        self.assertEqual(captured['body']['url'], 'https://merakt.cn')

    def test_bark_rejects_insecure_url_and_handles_http_errors_gracefully(self):
        status, err = notify.send_bark(
            self.prod_success,
            {'DEPLOY_BARK_KEY': 'k', 'DEPLOY_BARK_SERVER_URL': 'http://insecure.example.com'},
        )
        self.assertEqual(status, 'failed')
        self.assertIn('https://', err)

        with patch.object(
            notify.urllib.request,
            'urlopen',
            side_effect=urllib.error.URLError('timed out'),
        ):
            status2, err2 = notify.send_bark(self.prod_success, {'DEPLOY_BARK_KEY': 'k'})
        self.assertEqual(status2, 'failed')
        self.assertIn('URLError', err2)

    def test_build_deploy_email_covers_prod_beta_failure_and_escapes_html(self):
        beta_fail = {
            **self.prod_success,
            'environment': 'beta',
            'status': 'failed',
            'site_url': 'https://beta.merakt.cn',
            'commit_subject': '<script>alert(1)</script>',
            'error': 'health check <500> failed',
        }
        subj, text, html_body = notify.build_deploy_email(beta_fail)
        self.assertIn('RED FLAG', subj)
        self.assertIn('Beta部署失败', subj)
        self.assertIn('https://github.com/MerakW/merakt.cn/actions/runs/12345', text)
        self.assertNotIn('<script>alert(1)</script>', html_body)
        self.assertIn('&lt;script&gt;alert(1)&lt;/script&gt;', html_body)
        self.assertIn('&lt;500&gt;', html_body)

    def test_send_email_supports_ssl_starttls_skip_and_errors(self):
        self.assertEqual(notify.send_email(self.prod_success, {}), ('skipped', None))

        sent_calls = []

        class FakeSMTPSSL:
            def __init__(self, host, port, timeout=15, context=None):
                sent_calls.append(('ssl_init', host, port))

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def login(self, user, password):
                sent_calls.append(('login', user))

            def sendmail(self, mail_from, recipients, raw_msg):
                sent_calls.append(('sendmail', mail_from, recipients, 'PRODUCTION LIVE' in raw_msg))

        env_ssl = {
            'DEPLOY_SMTP_HOST': 'smtp.example.com',
            'DEPLOY_SMTP_PORT': '465',
            'DEPLOY_SMTP_USER': 'bot@example.com',
            'DEPLOY_SMTP_PASS': 'pw',
            'DEPLOY_NOTIFY_EMAIL': 'merak@merakt.cn, ops@merakt.cn',
        }
        with patch.object(notify.smtplib, 'SMTP_SSL', FakeSMTPSSL):
            status, err = notify.send_email(self.prod_success, env_ssl)
        self.assertEqual((status, err), ('sent', None))
        self.assertEqual(sent_calls[0], ('ssl_init', 'smtp.example.com', 465))
        self.assertEqual(sent_calls[1], ('login', 'bot@example.com'))
        self.assertEqual(sent_calls[2][2], ['merak@merakt.cn', 'ops@merakt.cn'])

        with patch.object(notify.smtplib, 'SMTP_SSL', side_effect=smtplib.SMTPException('auth fail')):
            status_err, msg_err = notify.send_email(self.prod_success, env_ssl)
        self.assertEqual(status_err, 'failed')
        self.assertIn('SMTPException', msg_err)

    def test_notify_deploy_never_raises_even_if_channels_fail(self):
        stdout = io.StringIO()
        with (
            patch.object(notify, 'send_bark', side_effect=RuntimeError('boom')),
            patch.object(notify, 'send_email', return_value=('failed', 'smtp down')),
            patch('sys.stdout', stdout),
        ):
            result = notify.notify_deploy(self.prod_success, {})

        self.assertEqual(result['bark'], 'failed')
        self.assertEqual(result['email'], 'failed')
        self.assertEqual(len(result['errors']), 2)
        self.assertIn('::warning::', stdout.getvalue())


if __name__ == '__main__':
    unittest.main()
