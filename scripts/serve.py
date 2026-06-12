#!/usr/bin/env python3
"""Static server for the web app with caching disabled (so JS module edits
show up on plain reload). Usage: python3 scripts/serve.py [port]"""
import http.server
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8741


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory='web', **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


if __name__ == '__main__':
    http.server.ThreadingHTTPServer(('127.0.0.1', PORT), NoCacheHandler).serve_forever()
