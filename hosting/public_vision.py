#!/usr/bin/env python3
"""Builds the public Vision Board (no login, saved on the visitor's device) from the signed-in page.
Usage: hosting/public_vision.py <out dir>. One source, so the two pages never drift apart."""
import pathlib, shutil, sys

SRC = pathlib.Path(__file__).resolve().parent.parent / "web/goxlos/vision"
URL = "https://www.goxl.in/visionboard"
DESC = "Put your whole year on one board. Pick pictures, add your goals and download it as a wallpaper or print. Free."
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
html = (SRC / "index.html").read_text(encoding="utf-8")

def sub(a, b):
    global html
    assert html.count(a) == 1, "page changed, update public_vision.py: " + a
    html = html.replace(a, b)

sub('<title>GoXL Vision Board</title>', f'<title>Free Vision Board | GoXL Entrepreneurship</title><meta name="description" content="{DESC}">'
    f'<meta property="og:title" content="Build your Vision Board, free"><meta property="og:description" content="{DESC}">'
    f'<meta property="og:type" content="website"><meta property="og:url" content="{URL}"><link rel="canonical" href="{URL}">')
sub('<meta name="robots" content="noindex, nofollow">', '')
sub('<a href="../">&larr; GoXL OS</a>', '<a href="https://goxl.in/">GoXL Entrepreneurship</a>')
sub('<span id="save" role="status"></span></span>', '<span id="save" role="status"></span> <button type="button" id="share">Share this page</button></span>')
sub('Your board is saved to your GoXL login and only you can open it.', 'No sign-up. Your board stays on this phone or computer and is not sent to GoXL. Use "Save a backup" to keep a copy.')
sub('Open this page again any time from GoXL OS.', 'Open this page again on the same phone or computer to continue.')
sub('<script src="../config.js"></script>\n', '<script>window.GX_PUBLIC=1</script>\n')
sub('<script src="../vendor/supabase.js"></script>\n', '')
(out / "index.html").write_text(html, encoding="utf-8")
for f in ("style.js", "system.js"):
    shutil.copy(SRC / f, out / f)
(out / ".htaccess").write_text("""# Public Vision Board: anyone may open it. It talks only to Wikimedia for photos.
<IfModule mod_headers.c>
  Header always set Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https://upload.wikimedia.org https://thumb.wikimedia.org; connect-src https://commons.wikimedia.org; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
  Header always unset X-Robots-Tag
  Header unset X-Robots-Tag
</IfModule>
""", encoding="utf-8")
