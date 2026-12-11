"""Demo mode: a contract for a new company stays a lead (no client, no project code) until it is Signed and the advance is
received; then "Create project code" makes the client. A contract for an existing client works as before."""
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
    # new company: stays a lead
    pg.click('[data-a=addContract]')
    pg.fill('#kn', 'Blissnack Test'); pg.fill('#kf', 'Parth Test'); pg.fill('#kno', 'GoXL/2026-27/901')
    pg.fill('#ks', '2026-10-01'); pg.fill('#ke', '2027-03-31'); pg.fill('#kv', '150000')
    pg.select_option('#kst', 'Signed')
    pg.click('[data-a=saveContract]')
    txt = pg.inner_text('#main')
    assert 'GoXL/2026-27/901' in txt and 'Lead: Blissnack Test' in txt, txt[:400]
    assert 'Awaiting advance' in txt, txt[:400]
    assert not pg.evaluate("DB.clients.some(c=>c.name==='Blissnack Test')"), 'no client before the advance'
    assert pg.evaluate("DB.leads.some(l=>l.company==='Blissnack Test')"), 'a lead should exist'
    # signed but no advance: no project code
    pg.click('tr[data-a=contOpen]:has-text("901")')
    assert pg.locator('[data-a=contActivate]').count() == 0, 'no project code button before the advance'
    pg.fill('#kadva', '177000'); pg.fill('#kadvd', '2026-10-02'); pg.fill('#kadvr', 'UTR123'); pg.click('[data-a=saveContract]')
    assert 'ready for project code' in pg.inner_text('#main')
    pg.click('tr[data-a=contOpen]:has-text("901")'); pg.click('[data-a=contActivate]')
    cl = pg.evaluate("DB.clients.find(c=>c.name==='Blissnack Test')")
    assert cl and cl['code'].startswith('GXL-C-') and cl['contractNo'] == 'GoXL/2026-27/901', cl
    inv = cl['invoices'][0]
    assert inv['paid'] == 177000 and abs(inv['base'] - 150000) < 0.01 and inv['ref'] == 'UTR123', inv
    assert pg.evaluate("DB.leads.find(l=>l.company==='Blissnack Test').cid") == cl['id']
    # existing client, duplicate number refused, then a good one
    pg.evaluate("go('contracts')")
    pg.click('[data-a=addContract] >> nth=0')
    pg.select_option('#kc', 'c1'); pg.fill('#kno', 'GoXL/2026-27/901'); pg.fill('#ks', '2026-11-30'); pg.fill('#ke', '2027-05-28')
    pg.click('[data-a=saveContract]')
    assert pg.is_visible('#kno'), 'duplicate number should keep the form open'
    pg.fill('#kno', 'GoXL/2026-27/902'); pg.click('[data-a=saveContract]')
    assert 'GoXL/2026-27/902' in pg.inner_text('#main')
    pg.evaluate("go('clients')")
    assert 'Blissnack Test' in pg.inner_text('#main')
    print('contract entry PASS; page errors:', errs)
    b.close(); sys.exit(1 if errs else 0)
