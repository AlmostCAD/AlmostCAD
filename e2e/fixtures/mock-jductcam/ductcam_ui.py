"""A stand-in for JDuctCAM's server, for the hub's tests: `python ductcam_ui.py --port N --no-browser` serves a small
page (it calls prompt(), opens its first-cut checklist in a new window) and /api/options, like the real one; and the
job API JD Takeoff sends to: POST /api/jobs/import (reads a job, saves nothing) and /api/jobs/save (a name taken: 409),
each saved job written to saved/<name>.json next to this file; the page opens a saved job with JDJF.openJob as the
real page does (window.openedJob says which).
Test switches: a file `fail_now` next to it = stop at once with a Python error (as a missing module would);
GET /api/quit = stop on its own a moment later (exit code 3), as a crash would."""
import argparse
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PAGE = """<!doctype html><html><head><meta charset="utf-8"><title>JDuctCAM (test)</title></head>
<body style="font:14px sans-serif">
<h1 id="h">JDuctCAM test page</h1>
<button id="etch" onclick="window.lastPrompt = window.prompt('Etch text:', 'A1')">Etch</button>
<button id="check" onclick="window.open('/api/first_cut_checklist', '_blank')">Checklist</button>
<a id="out" href="https://example.com/">outside</a>
<script>window.__jd = {}; window.JDJF = { openJob: function (c, name) { window.openedJob = name; } };</script>
</body></html>"""
SAVED = {}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype):
        b = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path == '/api/quit':
            def stop():
                print('stopping on request', file=sys.stderr, flush=True)
                os._exit(3)
            threading.Timer(0.2, stop).start()
            return self.send(200, '{"ok": true}', 'application/json')
        if self.path == '/api/options':
            # where a host told it to keep its files (the hub's carried program: AlmostCAM's hosted mode)
            return self.send(200, json.dumps({'version': 'test', 'pid': os.getpid(), 'supported_types': [],
                                              'data_dir': os.environ.get('JDUCTCAM_DATA_DIR', ''),
                                              'out_dir': os.environ.get('JDUCTCAM_OUT_DIR', ''),
                                              'cwd': os.getcwd()}), 'application/json')
        if self.path == '/api/first_cut_checklist':
            return self.send(200, '<!doctype html><title>First cut checklist</title><p>checklist</p>', 'text/html; charset=utf-8')
        if self.path in ('/', '/index.html'):
            return self.send(200, PAGE, 'text/html; charset=utf-8')
        return self.send(404, 'not found', 'text/plain')

    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0)
        try:
            body = json.loads(self.rfile.read(n) or b'null')
        except ValueError:
            return self.send(400, json.dumps({'error': 'that file is not valid JSON'}), 'application/json')
        if self.path == '/api/jobs/import':
            items = body.get('items') if isinstance(body, dict) else None
            if not isinstance(items, list):
                return self.send(400, json.dumps({'error': 'not a job'}), 'application/json')
            bad = [i for i, it in enumerate(items) if not isinstance(it, dict) or not it.get('type')]
            doc = {'format': 'jductcam-job', 'schema_version': 1, 'engine': body, 'name': ''}
            return self.send(200, json.dumps({'source': 'engine-job', 'items_total': len(items), 'items_ok': len(items) - len(bad),
                                               'item_errors': [{'index': i, 'message': 'no type'} for i in bad], 'items_asked': 0, 'doc': doc}), 'application/json')
        if self.path == '/api/jobs/save':
            name = (body or {}).get('name') or ''
            if name in SAVED and not body.get('overwrite'):
                return self.send(409, json.dumps({'error': "a job named '%s' is already saved" % name}), 'application/json')
            SAVED[name] = body.get('doc')
            os.makedirs('saved', exist_ok=True)
            with open(os.path.join('saved', name + '.json'), 'w', encoding='utf-8') as fh:
                json.dump(body.get('doc'), fh)
            return self.send(200, json.dumps({'ok': True, 'name': name, 'file': name + '.jdjob'}), 'application/json')
        return self.send(404, json.dumps({'error': 'not found'}), 'application/json')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8474)
    ap.add_argument('--no-browser', action='store_true')
    a = ap.parse_args()
    if os.path.exists('fail_now'):
        print('Traceback (most recent call last):', file=sys.stderr)
        print('  File "ductcam_ui.py", line 1, in <module>', file=sys.stderr)
        print("ModuleNotFoundError: No module named 'shapely'", file=sys.stderr, flush=True)
        sys.exit(1)
    # MOCK_DELAY=<seconds>: wait before answering, so a test can see the hub's "starting" panel
    import time
    time.sleep(float(os.environ.get('MOCK_DELAY', '0') or 0))
    ThreadingHTTPServer(('127.0.0.1', a.port), H).serve_forever()
