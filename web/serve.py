"""Preview the AlmostCAD web version on this PC (no install): serves the site folder beside this file at
http://127.0.0.1:8480/ and opens it in the browser. Close this window to stop it.

A web page that runs WebAssembly must come from a web server (not opened as a file), with .wasm sent as
application/wasm: this does both. Python 3 is all it needs."""
import http.server
import os
import socketserver
import sys
import threading
import webbrowser

PORT = int(os.environ.get("PORT", "8480"))
SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "site")


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
        ".traineddata": "application/octet-stream",
    }

    def __init__(self, *a, **k):
        super().__init__(*a, directory=SITE, **k)

    def log_message(self, *a):
        pass


def main():
    if not os.path.isfile(os.path.join(SITE, "index.html")):
        sys.exit(f"The site folder is not next to this file: {SITE}")
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler) as httpd:
        url = f"http://127.0.0.1:{PORT}/"
        print(f"AlmostCAD web version: {url}  (close this window to stop it)")
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
        httpd.serve_forever()


if __name__ == "__main__":
    main()
