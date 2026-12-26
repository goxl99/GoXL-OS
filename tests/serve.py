#!/usr/bin/env python3
"""Tiny static server for local testing. Serves web/ and applies the rules in web/_headers like Cloudflare Pages does."""
import http.server, os, re, sys, socketserver
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web')
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8788

def rules():
    out, cur = [], None
    for line in open(os.path.join(ROOT, '_headers'), encoding='utf8'):
        if not line.strip() or line.lstrip().startswith('#'): continue
        if not line.startswith((' ', '\t')): cur = (line.strip(), []); out.append(cur)
        elif line.strip().startswith('!'): cur[1].append((line.strip()[1:].strip(), None))   # detach an inherited header
        else:
            k, v = line.strip().split(':', 1); cur[1].append((k.strip(), v.strip()))
    return out
RULES = rules()

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def end_headers(self):
        path = self.path.split('?')[0]
        out = {}
        for pat, hs in RULES:
            rx = '^' + re.escape(pat).replace('\\*', '.*') + '$'
            if re.match(rx, path):
                for k, v in hs:
                    if v is None: out.pop(k, None)
                    else: out[k] = v
        for k, v in out.items(): self.send_header(k, v)
        super().end_headers()
    def log_message(self, *a): pass

socketserver.TCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
socketserver.ThreadingTCPServer.allow_reuse_address = True
with socketserver.ThreadingTCPServer(('', PORT), H) as s: s.serve_forever()
