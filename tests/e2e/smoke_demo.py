"""Headless smoke test, demo mode: every module opens without a script error."""
import sys, json
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
PAGES = ['overview','tasks','calendar','support','crm','proposals','contracts','clients','projects','meetings','preport',
         'accdash','invoices','payments','expenses','bills','team','users','reports','documents','communication','integrations','settings']

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1360, 'height': 900}).new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append('pageerror: %s' % e))
    pg.on('console', lambda m: errs.append('console.error: %s' % m.text) if m.type == 'error' and 'fonts.g' not in m.text and 'ERR_' not in m.text else None)
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body="window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}", content_type='application/javascript'))
    pg.goto(BASE); pg.wait_for_selector('#nav .ni', timeout=8000)
    bad = []
    for name in PAGES:
        pg.evaluate("n => go(n)", name)
        txt = pg.inner_text('#main')
        if 'hit a problem' in txt or not txt.strip():
            bad.append((name, txt[:160]))
    print('pages checked:', len(PAGES), 'problems:', bad)
    print('chip:', pg.inner_text('#pvchip'), '| avatar:', pg.inner_text('#av'))
    pg.screenshot(path='/tmp/demo_overview.png')
    print('errors:', errs[:8])
    b.close()
    sys.exit(1 if bad or errs else 0)
