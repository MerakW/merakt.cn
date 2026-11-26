#!/usr/bin/env python3
"""Check the public Beta boundary before loading private data."""
import argparse
import base64
import json
import os
from pathlib import Path
import re
import stat
import sys
import urllib.error
import urllib.parse
import urllib.request

PATHS = ('/', '/admin', '/api/users/me', '/api/media/file/__beta_edge_probe__.png',
         '/_next/static/__beta_edge_probe__.js', '/robots.txt')
ROBOTS = {'noindex', 'nofollow', 'noarchive'}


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


def credentials(path):
    fd = os.open(Path(path), os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd) as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077:
            raise ValueError('Credentials must be a private regular file (mode 0600 or 0400)')
        values = json.load(stream)
    if not isinstance(values, dict):
        raise ValueError('Credentials must be a JSON object')
    username, password = values.get('username'), values.get('password')
    if (not isinstance(username, str) or not username or ':' in username
            or not isinstance(password, str) or not password):
        raise ValueError('Credentials require username and password strings')
    token = base64.b64encode(f'{username}:{password}'.encode()).decode('ascii')
    return 'Basic ' + token


def request(origin, path, method='GET', authorization=None, timeout=15):
    headers = {'User-Agent': 'Merak-Beta-Edge-Probe/1', 'Cache-Control': 'no-cache'}
    if authorization:
        headers['Authorization'] = authorization
    # Never inherit workstation proxies or follow a redirect with private credentials.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    req = urllib.request.Request(origin + path, headers=headers, method=method)
    try:
        response = opener.open(req, timeout=timeout)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.headers


def noindex(headers):
    values = ','.join(headers.get_all('X-Robots-Tag', []))
    return ROBOTS.issubset({part.strip().lower() for part in values.split(',')})


def check(origin, authorization=None, media_path=None, timeout=15):
    failures = []
    paths = list(PATHS)
    if media_path:
        paths.append(local_path(media_path))
    for path in paths:
        for method in ('GET', 'HEAD'):
            status, headers = request(origin, path, method, timeout=timeout)
            challenge = ','.join(headers.get_all('WWW-Authenticate', []))
            if status != 401 or not re.search(r'\bBasic\s+realm=', challenge, re.I) or not noindex(headers):
                failures.append(f'{method} {path}: expected 401, Basic challenge and noindex; got {status}')
    if authorization:
        status, headers = request(origin, '/admin', authorization=authorization, timeout=timeout)
        valid = status == 200
        if status in (301, 302, 303, 307, 308):
            location = urllib.parse.urljoin(origin + '/admin', headers.get('Location', ''))
            parsed = urllib.parse.urlsplit(location)
            valid = (bool(headers.get('Location')) and f'{parsed.scheme}://{parsed.netloc}' == origin
                     and (parsed.path == '/admin' or parsed.path.startswith('/admin/'))
                     and not parsed.username and not parsed.password)
        if not valid or not noindex(headers):
            failures.append(f'Authenticated /admin: expected 200 or same-origin admin redirect and noindex; got {status}')
        if media_path:
            status, headers = request(origin, media_path, authorization=authorization, timeout=timeout)
            if status != 200 or not headers.get('Content-Type', '').lower().startswith('image/') or not noindex(headers):
                failures.append(f'Authenticated media: expected 200, image Content-Type and noindex; got {status}')
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--origin', default='https://beta.merakt.cn')
    parser.add_argument('--credentials-file', type=Path)
    parser.add_argument('--media-path', help='Existing same-origin image path for authenticated acceptance')
    parser.add_argument('--timeout', type=float, default=15)
    args = parser.parse_args()
    try:
        origin = origin_url(args.origin)
        if args.timeout <= 0:
            raise ValueError('Timeout must be positive')
        if args.media_path and not args.credentials_file:
            raise ValueError('--media-path requires --credentials-file')
        authorization = credentials(args.credentials_file) if args.credentials_file else None
        failures = check(origin, authorization, args.media_path, args.timeout)
    except (ValueError, OSError, urllib.error.URLError):
        print('Beta edge check failed: invalid configuration, credentials, TLS or network response', file=sys.stderr)
        return 1
    if failures:
        print('\n'.join(failures), file=sys.stderr)
        return 1
    print('Beta edge boundary passed' + ('; authenticated acceptance passed' if authorization else ''))
    return 0


if __name__ == '__main__':
    sys.exit(main())
