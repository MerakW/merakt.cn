from email.message import Message
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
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


NOINDEX = headers(X_Robots_Tag='noindex, nofollow, noarchive')


class ProbeTests(unittest.TestCase):
    def test_boundary_checks_every_surface_get_and_head_without_basic_auth(self):
        def pre_deploy(origin, path, method='GET', timeout=15):
            return 502, NOINDEX, b''

        with patch.object(probe, 'request', side_effect=pre_deploy) as request:
            self.assertEqual(probe.check('https://beta.merakt.cn'), [])
        self.assertEqual({call.args[1] for call in request.call_args_list}, set(probe.PATHS))
        self.assertEqual(len(request.call_args_list), len(probe.PATHS) * 2)

        def paused_maintenance(origin, path, method='GET', timeout=15):
            return 503, NOINDEX, b''

        with patch.object(probe, 'request', side_effect=paused_maintenance):
            self.assertEqual(probe.check('https://beta.merakt.cn'), [])

        def live_open(origin, path, method='GET', timeout=15):
            if path == '/api/beta/version':
                return 403, NOINDEX, b''
            if path == '/robots.txt':
                return 200, NOINDEX, b'' if method == 'HEAD' else b'User-Agent: *\nDisallow: /\n'
            return 200, NOINDEX, b''

        with patch.object(probe, 'request', side_effect=live_open):
            self.assertEqual(probe.check('https://beta.merakt.cn'), [])

    def test_guard_rejects_missing_noindex_external_redirects_public_version_and_allow_robots(self):
        def missing_noindex(origin, path, method='GET', timeout=15):
            return (403 if path == '/api/beta/version' else 200), headers(X_Robots_Tag='noindex'), b''

        with patch.object(probe, 'request', side_effect=missing_noindex):
            self.assertTrue(probe.check('https://beta.merakt.cn'))

        def public_version(origin, path, method='GET', timeout=15):
            return 200, NOINDEX, b'Disallow: /' if path == '/robots.txt' and method == 'GET' else b''

        with patch.object(probe, 'request', side_effect=public_version):
            failures = probe.check('https://beta.merakt.cn')
            self.assertTrue(any('/api/beta/version' in item for item in failures))

        def allow_robots(origin, path, method='GET', timeout=15):
            if path == '/api/beta/version':
                return 403, NOINDEX, b''
            if path == '/robots.txt' and method == 'GET':
                return 200, NOINDEX, b'User-Agent: *\nAllow: /\n'
            return 200, NOINDEX, b''

        with patch.object(probe, 'request', side_effect=allow_robots):
            failures = probe.check('https://beta.merakt.cn')
            self.assertTrue(any('/robots.txt' in item for item in failures))

        for location, passes in (('/admin/login', True), ('https://merakt.cn/admin', False), ('//other.example/admin', False)):
            def redirect_response(origin, path, method='GET', timeout=15):
                if path == '/api/beta/version':
                    return 403, NOINDEX, b''
                if path == '/admin':
                    return 302, headers(Location=location, X_Robots_Tag='noindex, nofollow, noarchive'), b''
                if path == '/robots.txt' and method == 'GET':
                    return 200, NOINDEX, b'User-Agent: *\nDisallow: /\n'
                return 200, NOINDEX, b''

            with self.subTest(location=location), patch.object(probe, 'request', side_effect=redirect_response):
                self.assertEqual(not probe.check('https://beta.merakt.cn'), passes)

    def test_media_acceptance_requires_real_media_admin_robots_and_protected_version(self):
        def acceptance_response(media_type='image/webp', admin_location='/admin/login', version_status=403, robots_body=b'User-Agent: *\nDisallow: /\n'):
            def respond(origin, path, method='GET', timeout=15):
                if path == '/api/beta/version':
                    return version_status, NOINDEX, b''
                if path == '/robots.txt':
                    return 200, NOINDEX, b'' if method == 'HEAD' else robots_body
                if path == '/admin':
                    return 302, headers(Location=admin_location, X_Robots_Tag='noindex, nofollow, noarchive'), b''
                if path == '/api/media/file/photo.webp':
                    return 200, headers(Content_Type=media_type, X_Robots_Tag='noindex, nofollow, noarchive'), b''
                return 200, NOINDEX, b''
            return respond

        for media_type in ('image/webp', 'video/mp4'):
            with self.subTest(media_type=media_type), patch.object(probe, 'request', side_effect=acceptance_response(media_type=media_type)):
                self.assertEqual(probe.check('https://beta.merakt.cn', '/api/media/file/photo.webp'), [])

        for kwargs in (
            {'media_type': 'text/html'},
            {'admin_location': '/unrelated'},
            {'version_status': 404},
            {'robots_body': b'User-Agent: *\nAllow: /\n'},
        ):
            with self.subTest(kwargs=kwargs), patch.object(probe, 'request', side_effect=acceptance_response(**kwargs)):
                self.assertTrue(probe.check('https://beta.merakt.cn', '/api/media/file/photo.webp'))

    def test_origin_and_path_validation(self):
        for value in ('http://beta.merakt.cn', 'https://u:p@beta.merakt.cn', 'https://beta.merakt.cn/path'):
            with self.assertRaises(ValueError):
                probe.origin_url(value)
        for value in ('//elsewhere/photo.png', 'https://elsewhere/photo.png', '/\\elsewhere', '/photo\n.png'):
            with self.assertRaises(ValueError):
                probe.local_path(value)

    def test_beta_nginx_conf_serves_noindex_maintenance_page_on_upstream_stop(self):
        conf = (EDGE / 'beta.conf').read_text(encoding='utf-8')
        self.assertIn('proxy_intercept_errors on;', conf)
        self.assertIn('error_page 502 504 =503 /__maintenance.html;', conf)
        self.assertIn('location = /__maintenance.html {', conf)
        maint_block = conf.split('location = /__maintenance.html {', 1)[1]
        self.assertIn('internal;', maint_block)
        self.assertIn('alias /opt/merak-beta/maintenance/in-pit.html;', maint_block)
        self.assertIn('add_header X-Robots-Tag "noindex, nofollow, noarchive" always;', maint_block)
        self.assertIn('add_header Retry-After 30 always;', maint_block)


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
            def respond(self, send_body):
                seen.append(dict(self.headers))
                if self.path == '/missing':
                    status, content_type, body = 404, 'text/html', b'missing'
                elif self.path == '/api/beta/version':
                    status, content_type, body = 403, 'application/json', b'{"error":"Forbidden"}'
                elif self.path == '/robots.txt':
                    status, content_type, body = 200, 'text/plain', b'User-Agent: *\nDisallow: /\n'
                elif self.path.startswith('/api/media/file/'):
                    status, content_type, body = 200, 'image/png', b'upstream'
                else:
                    status, content_type, body = 200, 'text/html', b'upstream'
                self.send_response(status)
                self.send_header('Content-Type', content_type)
                self.end_headers()
                if send_body:
                    self.wfile.write(body)

            def do_GET(self):
                self.respond(True)

            def do_HEAD(self):
                self.respond(False)

            def log_message(self, *args):
                return

        self.upstream = ThreadingHTTPServer(('127.0.0.1', 0), Upstream)
        threading.Thread(target=self.upstream.serve_forever, daemon=True).start()
        self.addCleanup(self.upstream.server_close)
        self.addCleanup(self.upstream.shutdown)
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                        '-subj', '/CN=localhost', '-keyout', str(self.base / 'key.pem'),
                        '-out', str(self.base / 'cert.pem')], check=True, capture_output=True)
        self.http_port, self.port = free_port(), free_port()
        maint_file = self.base / 'maintenance/in-pit.html'
        maint_file.parent.mkdir(parents=True)
        maint_file.write_text('<!doctype html><title>IN PIT</title><p>MERAK BETA IN PIT</p>', encoding='utf-8')
        config = (EDGE / 'beta.conf').read_text()
        config = config.replace('listen 80;', f'listen 127.0.0.1:{self.http_port};').replace('listen [::]:80;', '')
        config = config.replace('listen 443 ssl;', f'listen 127.0.0.1:{self.port} ssl;').replace('listen [::]:443 ssl;', '')
        for source, destination in (
            ('/etc/letsencrypt/live/beta.merakt.cn/fullchain.pem', self.base / 'cert.pem'),
            ('/etc/letsencrypt/live/beta.merakt.cn/privkey.pem', self.base / 'key.pem'),
            ('/var/lib/letsencrypt', self.base / 'acme'),
            ('/opt/merak-beta/maintenance/in-pit.html', maint_file),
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

    def request(self, origin, path, method='GET', timeout=15, extra_headers=None):
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname = False
        context.load_verify_locations(str(self.base / 'cert.pem'))
        connection = http.client.HTTPSConnection('127.0.0.1', self.port, context=context, timeout=timeout)
        values = {'Host': 'beta.merakt.cn', **(extra_headers or {})}
        try:
            connection.request(method, path, headers=values)
            response = connection.getresponse()
            body = b'' if method == 'HEAD' else response.read(4096)
            return response.status, response.headers, body
        finally:
            connection.close()

    def test_actual_nginx_serves_open_beta_strips_version_token_and_adds_noindex(self):
        with patch.object(probe, 'request', side_effect=self.request):
            self.assertEqual(probe.check('https://beta.merakt.cn', '/api/media/file/image.png'), [])
        status, _, _ = self.request(
            '',
            '/api/users/me',
            extra_headers={'Cookie': 'merak-beta-token=cookie', 'X-Beta-Version-Token': 'forged-token'},
        )
        self.assertEqual(status, 200)
        self.assertEqual(self.seen[-1]['Cookie'], 'merak-beta-token=cookie')
        self.assertEqual(self.seen[-1]['X-Forwarded-Proto'], 'https')
        self.assertFalse(any(k.lower() == 'x-beta-version-token' and v for k, v in self.seen[-1].items()))
        status, values, _ = self.request('', '/missing')
        self.assertEqual(status, 404)
        self.assertTrue(probe.noindex(values))
        status, values, _ = self.request('', '/__maintenance.html')
        self.assertEqual(status, 404)
        self.assertTrue(probe.noindex(values))
        self.upstream.shutdown(); self.upstream.server_close()
        status, values, body = self.request('', '/')
        self.assertEqual(status, 503)
        self.assertEqual(values.get('Retry-After'), '30')
        self.assertTrue(probe.noindex(values))
        self.assertIn(b'MERAK BETA IN PIT', body)
        with patch.object(probe, 'request', side_effect=self.request):
            self.assertEqual(probe.check('https://beta.merakt.cn'), [])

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
