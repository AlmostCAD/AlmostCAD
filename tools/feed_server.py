#!/usr/bin/env python3
"""AlmostCAD update server: hands out one folder of AlmostCAD updates to the AlmostCAD copies that check it.

    python feed_server.py --dir <update folder> [--port 8475] [--host 127.0.0.1 | 0.0.0.0]

The folder holds what tools/publish-update.mjs puts there: latest.yml (beta.yml), AlmostCAD-Setup-<version>.exe and its
.blockmap. AlmostCAD reads <channel>.yml, then downloads the installer, asking for parts of it ("Range" requests) so that an
update only fetches the blocks that changed. Only files directly in the folder are served (no listing, no sub-folders),
read-only, GET and HEAD only.

  --host 127.0.0.1   this PC only (the home test feed: AlmostCAD's default update address is http://127.0.0.1:8475/)
  --host 0.0.0.0     every PC on the network (a work server: point AlmostCAD at http://<this PC's name>:8475/ in
                     Preferences > Updates, and allow the port in Windows Firewall for the private network only)

Python 3.8+ standard library only (Windows, Linux).
"""
import argparse
import http.server
import os
import re
import sys
import time

TYPES = {'.yml': 'text/yaml; charset=utf-8', '.yaml': 'text/yaml; charset=utf-8', '.exe': 'application/octet-stream',
         '.blockmap': 'application/octet-stream', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8'}
NAME = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._ +-]{0,200}$')
CHUNK = 1024 * 256


def parse_range(header, size):
    """'bytes=a-b' -> (start, end) inclusive, or None when absent / several ranges, or 'bad' when it cannot be met."""
    if not header:
        return None
    m = re.fullmatch(r'\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*', header)
    if not m:
        return None  # several ranges or another unit: the whole file (allowed by RFC 9110)
    a, b = m.group(1), m.group(2)
    if a == '' and b == '':
        return None
    if a == '':
        n = int(b)
        if n == 0:
            return 'bad'
        return (max(0, size - n), size - 1)
    start = int(a)
    end = int(b) if b else size - 1
    if start >= size or end < start:
        return 'bad'
    return (start, min(end, size - 1))


def make_handler(folder):
    class Handler(http.server.BaseHTTPRequestHandler):
        server_version = 'AlmostCADUpdates/1'
        sys_version = ''

        def log_message(self, fmt, *args):
            sys.stdout.write('%s %s %s\n' % (time.strftime('%Y-%m-%d %H:%M:%S'), self.address_string(), fmt % args))
            sys.stdout.flush()

        def _file(self):
            name = self.path.split('?', 1)[0].split('#', 1)[0].lstrip('/')
            try:
                from urllib.parse import unquote
                name = unquote(name)
            except Exception:
                return None
            if not NAME.fullmatch(name) or '..' in name:
                return None
            full = os.path.join(folder, name)
            return full if os.path.isfile(full) else None

        def _send(self, head_only):
            full = self._file()
            if not full:
                self.send_error(404, 'Not found')
                return
            size = os.path.getsize(full)
            rng = parse_range(self.headers.get('Range'), size)
            if rng == 'bad':
                self.send_response(416)
                self.send_header('Content-Range', 'bytes */%d' % size)
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            start, end = rng if rng else (0, size - 1)
            length = max(0, end - start + 1)
            self.send_response(206 if rng else 200)
            ext = os.path.splitext(full)[1].lower()
            self.send_header('Content-Type', TYPES.get(ext, 'application/octet-stream'))
            self.send_header('Content-Length', str(length))
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Cache-Control', 'no-cache' if ext in ('.yml', '.yaml') else 'public, max-age=300')
            self.send_header('Last-Modified', self.date_time_string(os.path.getmtime(full)))
            if rng:
                self.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
            self.end_headers()
            if head_only or length == 0:
                return
            with open(full, 'rb') as f:
                f.seek(start)
                left = length
                while left > 0:
                    buf = f.read(min(CHUNK, left))
                    if not buf:
                        break
                    try:
                        self.wfile.write(buf)
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                        return
                    left -= len(buf)

        def do_GET(self):
            self._send(False)

        def do_HEAD(self):
            self._send(True)

        def _refuse(self):
            self.send_error(405, 'Read-only')

        do_POST = do_PUT = do_DELETE = do_PATCH = _refuse

    return Handler


def main(argv=None):
    ap = argparse.ArgumentParser(description='AlmostCAD update server: serves one folder of AlmostCAD updates.')
    ap.add_argument('--dir', default=os.path.dirname(os.path.abspath(__file__)), help='the update folder (default: this script\'s folder)')
    ap.add_argument('--port', type=int, default=8475)
    ap.add_argument('--host', default='127.0.0.1', help='127.0.0.1 = this PC only, 0.0.0.0 = the whole network')
    a = ap.parse_args(argv)
    folder = os.path.abspath(a.dir)
    if not os.path.isdir(folder):
        sys.exit('No such folder: %s' % folder)
    srv = http.server.ThreadingHTTPServer((a.host, a.port), make_handler(folder))
    srv.daemon_threads = True
    print('AlmostCAD update server: %s on http://%s:%d/  (Ctrl+C stops it)' % (folder, a.host, a.port), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == '__main__':
    main()
