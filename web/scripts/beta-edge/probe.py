#!/usr/bin/env python3
"""Check the public Beta boundary (noindex, same-origin redirects, and admin guards)."""
import argparse
import sys
import urllib.error
import urllib.parse
import urllib.request

PATHS = (
    '/',
    '/admin',
    '/api/users/me',
    '/api/beta/version',
    '/api/media/file/__beta_edge_probe__.png',
    '/_next/static/__beta_edge_probe__.js',
    '/robots.txt',
)
ROBOTS = {'noindex', 'nofollow', 'noarchive'}
REDIRECTS = {301, 302, 303, 307, 308}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def origin_url(value):
    parsed = urllib.parse.urlsplit(value)
    if (parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password
            or parsed.path not in ('', '/') or parsed.query or parsed.fragment):
        raise ValueError('Origin must be an HTTPS origin without credentials or a path')
    return value.rstrip('/')


def local_path(value):
    parsed = urllib.parse.urlsplit(value)
    if (not value.startswith('/') or value.startswith('//') or parsed.scheme or parsed.netloc
            or parsed.fragment or '\\' in value or any(ord(c) < 32 for c in value)):
        raise ValueError('Probe path must stay on the same origin')
    return value


def request(origin, path, method='GET', timeout=15):
    headers = {'User-Agent': 'Merak-Beta-Edge-Probe/2', 'Cache-Control': 'no-cache'}
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    req = urllib.request.Request(origin + path, headers=headers, method=method)
    try:
        response = opener.open(req, timeout=timeout)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        body = b'' if method == 'HEAD' else response.read(4096)
        return response.status, response.headers, body


def noindex(headers):
    values = ','.join(headers.get_all('X-Robots-Tag', []))
    return ROBOTS.issubset({part.strip().lower() for part in values.split(',')})


def resolve_redirect(origin, path, headers):
    location = headers.get('Location', '')
    if not location:
        return None
    target = urllib.parse.urljoin(origin + path, location)
    parsed = urllib.parse.urlsplit(target)
    if f'{parsed.scheme}://{parsed.netloc}' != origin or parsed.username or parsed.password:
        return None
    return parsed


def check(origin, media_path=None, timeout=15):
    failures = []
    paths = list(PATHS)
    target_media = local_path(media_path) if media_path else None
    if target_media and target_media not in paths:
        paths.append(target_media)

    seen_get = {}
    for path in paths:
        for method in ('GET', 'HEAD'):
            status, headers, body = request(origin, path, method, timeout=timeout)
            if method == 'GET':
                seen_get[path] = (status, headers, body)
            if not noindex(headers):
                failures.append(f'{method} {path}: missing X-Robots-Tag noindex, nofollow, noarchive (status {status})')
            if status in REDIRECTS and resolve_redirect(origin, path, headers) is None:
                failures.append(f'{method} {path}: redirect leaves origin ({status})')
            if path == '/api/beta/version' and status == 200:
                failures.append(f'{method} {path}: must not be publicly accessible (got 200)')
            if path == '/robots.txt' and method == 'GET' and status == 200:
                if 'Disallow: /' not in body.decode('utf-8', 'replace'):
                    failures.append('GET /robots.txt: missing Disallow: /')

    if target_media:
        robots_status, robots_headers, robots_body = seen_get['/robots.txt']
        if robots_status != 200 or not noindex(robots_headers) or 'Disallow: /' not in robots_body.decode('utf-8', 'replace'):
            failures.append(f'Acceptance /robots.txt: expected 200 with Disallow: / and noindex; got {robots_status}')

        admin_status, admin_headers, _ = seen_get['/admin']
        admin_valid = admin_status == 200
        if admin_status in REDIRECTS:
            parsed = resolve_redirect(origin, '/admin', admin_headers)
            admin_valid = parsed is not None and (parsed.path == '/admin' or parsed.path.startswith('/admin/'))
        if not admin_valid or not noindex(admin_headers):
            failures.append(f'Acceptance /admin: expected 200 or same-origin admin redirect and noindex; got {admin_status}')

        version_status, version_headers, _ = seen_get['/api/beta/version']
        if version_status != 403 or not noindex(version_headers):
            failures.append(f'Acceptance /api/beta/version: expected 403 and noindex; got {version_status}')

        media_status, media_headers, _ = seen_get[target_media]
        content_type = media_headers.get('Content-Type', '').lower()
        if media_status != 200 or not content_type.startswith(('image/', 'video/')) or not noindex(media_headers):
            failures.append(f'Acceptance media: expected 200, image/video Content-Type and noindex; got {media_status}')

    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--origin', default='https://beta.merakt.cn')
    parser.add_argument('--media-path', help='Existing same-origin media path for post-deploy acceptance')
    parser.add_argument('--timeout', type=float, default=15)
    args = parser.parse_args()
    try:
        origin = origin_url(args.origin)
        if args.timeout <= 0:
            raise ValueError('Timeout must be positive')
        failures = check(origin, args.media_path, args.timeout)
    except (ValueError, OSError, urllib.error.URLError):
        print('Beta edge check failed: invalid configuration, TLS or network response', file=sys.stderr)
        return 1
    if failures:
        print('\n'.join(failures), file=sys.stderr)
        return 1
    print('Beta edge boundary passed' + ('; media acceptance passed' if args.media_path else ''))
    return 0


if __name__ == '__main__':
    sys.exit(main())
