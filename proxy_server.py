#!/usr/bin/env python3
"""
CinemaOS Local Proxy Server
Serves local static files, proxies everything else to the live server.
"""

from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import unquote, urlparse
from pathlib import Path
import requests
import sys

LIVE_URL = "https://cinemaos.tech"
LOCAL_PORT = 3000
STATIC_DIRS = ('css', 'js', 'images', 'fonts', '_next')

class ProxyHandler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def do_GET(self):
        self.handle_request()

    def do_POST(self):
        self.handle_request()

    def do_OPTIONS(self):
        self.send_cors_preflight()

    def send_cors_preflight(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type,Authorization')
        self.end_headers()

    def handle_request(self):
        path = self.path
        clean_path = path.split('?', 1)[0]
        query = path.split('?', 1)[1] if '?' in path else ''
        decoded_path = unquote(clean_path)

        print(f"\n[{self.command}] {path}")
        if decoded_path != clean_path:
            print(f"  • Decoded path: {decoded_path}")

        if self.should_serve_locally(decoded_path):
            print(f"  ✓ Serve locally ({decoded_path})")
            self.path = decoded_path
            try:
                return super().do_GET()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError) as e:
                print(f"  ! Local send aborted: {e}")
                return

        print("  → Proxying to live backend")
        return self.proxy_to_live(decoded_path, query)

    def should_serve_locally(self, decoded_path):
        if decoded_path in ('', '/', '/index.html'):
            return Path('index.html').is_file()

        local_file = Path(decoded_path.lstrip('/'))
        if local_file.is_file():
            return True

        for directory in STATIC_DIRS:
            if decoded_path.startswith(f'/{directory}/'):
                return False

        return False

    def proxy_to_live(self, decoded_path, query):
        target_url = LIVE_URL.rstrip('/') + decoded_path
        if query:
            target_url += '?' + query

        print(f"  → Live URL: {target_url}")

        headers = {
            key: value
            for key, value in self.headers.items()
            if key.lower() not in {
                'host', 'connection', 'keep-alive', 'proxy-authenticate',
                'proxy-authorization', 'te', 'trailer', 'transfer-encoding',
                'upgrade', 'proxy-connection'
            }
        }
        headers['Host'] = urlparse(LIVE_URL).netloc

        try:
            if self.command == 'GET':
                response = requests.get(target_url, headers=headers, timeout=25, stream=True)
            elif self.command == 'POST':
                length = int(self.headers.get('Content-Length', 0) or 0)
                body = self.rfile.read(length) if length else None
                response = requests.post(target_url, headers=headers, data=body, timeout=25, stream=True)
            else:
                self.send_error(405, 'Method not allowed')
                return

            print(f"  ← Status {response.status_code}")
            self.send_response(response.status_code)
            for key, value in response.headers.items():
                if key.lower() in ('content-encoding', 'transfer-encoding', 'connection', 'keep-alive'):
                    continue
                self.send_header(key, value)
            self.end_headers()

            for chunk in response.iter_content(chunk_size=8192):
                if chunk:
                    self.wfile.write(chunk)

            print(f"  ✓ Proxied {response.status_code}")

        except requests.exceptions.Timeout:
            print("  ✗ Timeout")
            try:
                self.send_error(504, 'Gateway timeout')
            except OSError:
                pass
        except requests.exceptions.ConnectionError as e:
            print(f"  ✗ Connection error: {e}")
            try:
                self.send_error(503, 'Service unavailable')
            except OSError:
                pass
        except Exception as e:
            print(f"  ✗ Error: {e}")
            try:
                self.send_error(502, 'Bad gateway')
            except OSError:
                pass

    def log_message(self, format, *args):
        pass

if __name__ == '__main__':
    print(f"""
╔════════════════════════════════════════════════════════════════╗
║              🚀 CinemaOS Proxy Server (LOCAL + LIVE)           ║
╚════════════════════════════════════════════════════════════════╝

✓ Local:  http://localhost:{LOCAL_PORT}
✓ Live:   {LIVE_URL}

Features:
  • Local static files (css, js, images, fonts, _next)
  • Local file fallback for actual files
  • Live backend proxy for everything else

Try:
  • http://localhost:{LOCAL_PORT}/
  • http://localhost:{LOCAL_PORT}/movie/watch/1084244

Starting server...
""")

    server = ThreadingHTTPServer(('0.0.0.0', LOCAL_PORT), ProxyHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nServer stopped.')
        sys.exit(0)
