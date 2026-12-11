"""Demo mode: add a contract by hand for a brand-new client and for an existing one; both show on Contracts and Clients."""
import sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1360, 'height': 900}).new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body="window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}", content_type='application/javascript'))
    pg.goto(BASE); pg.wait_for_selector('#nav .ni', timeout=8000)
    pg.evaluate("go('contracts')")
    assert 'Add contract' in pg.inner_text('#main')
    # new client
    pg.click('[data-a=addContract]')
    pg.fill('#kn', 'Blissnack Test'); pg.fill('#kf', 'Parth Test'); pg.fill('#kno', 'GoXL/2026-27/901')
    pg.fill('#ks', '2026-10-01'); pg.fill('#ke', '2027-03-31'); pg.fill('#kv', '150000')
    pg.click('[data-a=saveContract]')
    txt = pg.inner_text('#main')
    assert 'GoXL/2026-27/901' in txt and 'Blissnack Test' in txt, txt[:300]
    # existing client, duplicate number refused, then a good one
    pg.click('[data-a=addContract]')
    pg.select_option('#kc', 'c1'); pg.fill('#kno', 'GoXL/2026-27/901'); pg.fill('#ks', '2026-11-30'); pg.fill('#ke', '2027-05-28')
    pg.click('[data-a=saveContract]')
    assert pg.is_visible('#kno'), 'duplicate number should keep the form open'
    pg.fill('#kno', 'GoXL/2026-27/902'); pg.click('[data-a=saveContract]')
    assert 'GoXL/2026-27/902' in pg.inner_text('#main')
    pg.evaluate("go('clients')")
    assert 'Blissnack Test' in pg.inner_text('#main')
    print('contract entry PASS; page errors:', errs)
    b.close(); sys.exit(1 if errs else 0)
