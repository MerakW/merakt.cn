import base64
from email.message import Message
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import shutil
import socket
import ssl
import subprocess
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
EDGE = ROOT / 'scripts/beta-edge'
spec = importlib.util.spec_from_file_location('beta_edge_probe', EDGE / 'probe.py')
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


def headers(**values):
    result = Message()
    for key, value in values.items():
        result[key.replace('_', '-')] = value
    return result


DENIED = headers(WWW_Authenticate='Basic realm="Merak Beta"',
                 X_Robots_Tag='noindex, nofollow, noarchive')


class ProbeTests(unittest.TestCase):
    def test_pre_data_guard_checks_every_surface_get_and_head(self):
        with patch.object(probe, 'request', return_value=(401, DENIED)) as request:
            self.assertEqual(probe.check('https://beta.merakt.cn'), [])
        self.assertEqual({call.args[1] for call in request.call_args_list}, set(probe.PATHS))
        self.assertEqual(len(request.call_args_list), len(probe.PATHS) * 2)
        self.assertTrue(all(call.kwargs.get('authorization') is None for call in request.call_args_list))

    def test_guard_rejects_bypasses_redirects_and_missing_protection(self):
        for status, values in ((200, DENIED), (302, DENIED), (403, DENIED),
                               (401, headers(WWW_Authenticate='Bearer')),
                               (401, headers(WWW_Authenticate='Basic realm="Beta"'))):
            with self.subTest(status=status, headers=values), patch.object(probe, 'request', return_value=(status, values)):
                self.assertTrue(probe.check('https://beta.merakt.cn'))

    def test_private_credentials_are_required(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / 'credentials.json'
            path.write_text(json.dumps({'username': 'beta', 'password': 'secret'}))
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                probe.credentials(path)
            path.chmod(0o600)
            self.assertEqual(probe.credentials(path), 'Basic ' + base64.b64encode(b'beta:secret').decode())
            link = path.with_name('link'); link.symlink_to(path)
            with self.assertRaises(OSError):
                probe.credentials(link)

    def test_authenticated_redirect_never_accepts_an_external_target(self):
        for location, passes in (('/admin/login', True), ('https://merakt.cn/admin', False),
                                 ('//other.example/admin', False), ('/unrelated', False)):
            def response(origin, path, method='GET', authorization=None, timeout=15):
                if authorization:
                    return 302, headers(Location=location, X_Robots_Tag='noindex, nofollow, noarchive')
                return 401, DENIED
            with self.subTest(location=location), patch.object(probe, 'request', side_effect=response):
                self.assertEqual(not probe.check('https://beta.merakt.cn', 'Basic token'), passes)

    def test_media_acceptance_requires_real_image_response(self):
        def response(origin, path, method='GET', authorization=None, timeout=15):
            if not authorization:
                return 401, DENIED
            return 200, headers(Content_Type='text/html', X_Robots_Tag='noindex, nofollow, noarchive')
        with patch.object(probe, 'request', side_effect=response):
            self.assertTrue(probe.check('https://beta.merakt.cn', 'Basic token', '/api/media/file/photo.png'))

    def test_credentials_cannot_be_sent_to_arbitrary_url(self):
        for value in ('http://beta.merakt.cn', 'https://u:p@beta.merakt.cn', 'https://beta.merakt.cn/path'):
            with self.assertRaises(ValueError):
                probe.origin_url(value)
        for value in ('//elsewhere/photo.png', 'https://elsewhere/photo.png', '/\\elsewhere', '/photo\n.png'):
            with self.assertRaises(ValueError):
                probe.local_path(value)


def free_port():
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        return listener.getsockname()[1]


@unittest.skipUnless(shutil.which('nginx') and shutil.which('openssl'), 'nginx and openssl are required')
class NginxIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.seen = []
        seen = self.seen

        class Upstream(BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append(dict(self.headers))
                self.send_response(404 if self.path == '/missing' else 200)
                self.send_header('Content-Type', 'image/png' if self.path.startswith('/api/media/file/') else 'text/html')
                self.end_headers()
                self.wfile.write(b'upstream')

            def log_message(self, *args):
                return

        self.upstream = ThreadingHTTPServer(('127.0.0.1', 0), Upstream)
        threading.Thread(target=self.upstream.serve_forever, daemon=True).start()
        self.addCleanup(self.upstream.server_close)
        self.addCleanup(self.upstream.shutdown)
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                        '-subj', '/CN=localhost', '-keyout', str(self.base / 'key.pem'),
                        '-out', str(self.base / 'cert.pem')], check=True, capture_output=True)
        digest = subprocess.run(['openssl', 'passwd', '-apr1', '-stdin'], input=b'edge-secret\n',
                                check=True, capture_output=True).stdout.decode().strip()
        (self.base / 'htpasswd').write_text('beta:' + digest + '\n')
        self.http_port, self.port = free_port(), free_port()
        config = (EDGE / 'beta.conf').read_text()
        config = config.replace('listen 80;', f'listen 127.0.0.1:{self.http_port};').replace('listen [::]:80;', '')
        config = config.replace('listen 443 ssl;', f'listen 127.0.0.1:{self.port} ssl;').replace('listen [::]:443 ssl;', '')
        for source, destination in (
            ('/etc/letsencrypt/live/beta.merakt.cn/fullchain.pem', self.base / 'cert.pem'),
            ('/etc/letsencrypt/live/beta.merakt.cn/privkey.pem', self.base / 'key.pem'),
            ('/etc/nginx/merak-beta.htpasswd', self.base / 'htpasswd'),
            ('/var/lib/letsencrypt', self.base / 'acme'),
            ('127.0.0.1:3100', f'127.0.0.1:{self.upstream.server_port}')):
            config = config.replace(source, str(destination))
        conf = self.base / 'nginx.conf'
        conf.write_text(f'pid {self.base}/nginx.pid; error_log {self.base}/error.log;\nevents {{}}\nhttp {{ access_log off; {config} }}')
        command = [shutil.which('nginx'), '-p', str(self.base), '-c', str(conf)]
        subprocess.run([*command, '-t'], check=True, capture_output=True)
        self.process = subprocess.Popen([*command, '-g', 'daemon off;'], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        self.addCleanup(self.stop_nginx)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            try:
                with socket.create_connection(('127.0.0.1', self.port), timeout=.1):
                    break
            except OSError:
                if self.process.poll() is not None:
                    self.fail(self.process.stderr.read().decode())
                time.sleep(.02)
        else:
            self.fail('Nginx did not start')

    def stop_nginx(self):
        self.process.terminate()
        self.process.communicate(timeout=5)

    def request(self, origin, path, method='GET', authorization=None, timeout=15, cookie=None):
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname = False
        context.load_verify_locations(str(self.base / 'cert.pem'))
        connection = http.client.HTTPSConnection('127.0.0.1', self.port, context=context, timeout=timeout)
        values = {'Host': 'beta.merakt.cn'}
        if authorization:
            values['Authorization'] = authorization
        if cookie:
            values['Cookie'] = cookie
        try:
            connection.request(method, path, headers=values)
            response = connection.getresponse()
            response.read()
            return response.status, response.headers
        finally:
            connection.close()

    def test_actual_nginx_guards_entire_origin_and_preserves_payload_cookie(self):
        token = 'Basic ' + base64.b64encode(b'beta:edge-secret').decode()
        with patch.object(probe, 'request', side_effect=self.request):
            self.assertEqual(probe.check('https://beta.merakt.cn', token, '/api/media/file/image.png'), [])
        self.assertEqual(self.request('', '/admin', authorization='Basic d3Jvbmc6d3Jvbmc=')[0], 401)
        status, values = self.request('', '/api/users/me', authorization=token, cookie='beta-token=cookie')
        self.assertEqual(status, 200)
        self.assertNotIn('Authorization', self.seen[-1])
        self.assertEqual(self.seen[-1]['Cookie'], 'beta-token=cookie')
        self.assertEqual(self.seen[-1]['X-Forwarded-Proto'], 'https')
        status, values = self.request('', '/missing', authorization=token)
        self.assertEqual(status, 404)
        self.assertTrue(probe.noindex(values))
        self.upstream.shutdown(); self.upstream.server_close()
        status, values = self.request('', '/', authorization=token)
        self.assertEqual(status, 502)
        self.assertTrue(probe.noindex(values))

    def test_http_redirect_and_acme_never_reach_upstream(self):
        challenge = self.base / 'acme/.well-known/acme-challenge/token'
        challenge.parent.mkdir(parents=True)
        challenge.write_text('challenge')
        for path, expected in (('/', 308), ('/api/users/me', 308), ('/.well-known/acme-challenge/token', 200)):
            connection = http.client.HTTPConnection('127.0.0.1', self.http_port)
            try:
                connection.request('GET', path, headers={'Host': 'beta.merakt.cn'})
                response = connection.getresponse(); response.read()
                self.assertEqual(response.status, expected)
                self.assertTrue(probe.noindex(response.headers))
            finally:
                connection.close()
        self.assertEqual(self.seen, [])


if __name__ == '__main__':
    unittest.main()
