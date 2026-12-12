"""Journey so far: shows on a client's Overview, add / sort / delete, validation (demo mode)."""
import sys, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
results = []
def check(n, c, d=''):
    results.append((n, bool(c), d)); print(('PASS ' if c else 'FAIL ') + n + ('' if c else '  -> ' + str(d)))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1360, 'height': 900}).new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=DEMO, content_type='application/javascript'))
    pg.goto(BASE); time.sleep(1.2); pg.wait_for_selector('#nav .ni')
    ids = pg.evaluate("DB.clients.map(c=>c.id)")
    for cid in ids[:2]:
        pg.evaluate("a=>{S.portal=false;S.page='clients';S.cid=a;S.tab='overview';render()}", cid); time.sleep(0.3)
        check('Journey so far shows on the Overview of ' + cid, 'Journey so far' in pg.inner_text('#main'))
    cid = ids[0]
    pg.evaluate("a=>{S.page='clients';S.cid=a;S.tab='overview';render()}", cid); time.sleep(0.3)
    def add(d, t, s='done'):
        pg.click('[data-a=jnAdd]'); pg.wait_for_selector('#jn-t'); pg.fill('#jn-d', d); pg.fill('#jn-t', t); pg.select_option('#jn-s', s); pg.click('[data-a=jnSave]'); time.sleep(0.3)
    add('2026-09-14', 'ZZ Factory launched'); add('2025-04', 'ZZ Started working with GoXL'); add('', 'ZZ Date unknown item', 'stuck'); add('2026-12-31', 'ZZ Commercial production starts', 'next')
    order = pg.evaluate("[...document.querySelectorAll('#main .tk')].map(e=>e.innerText).filter(t=>t.includes('ZZ')).map(t=>t.split('\\n').find(x=>x.includes('ZZ')))")
    check('milestones are in date order, unknown date last', order == ['ZZ Started working with GoXL', 'ZZ Factory launched', 'ZZ Commercial production starts', 'ZZ Date unknown item'], order)
    t = pg.inner_text('#main')
    check('a month-only date shows as month and year, unknown as not recorded', 'Apr 2025' in t and 'Date not recorded' in t and '14 Sept 2026' in t.replace('Sep ', 'Sept ') or '14 Sep 2026' in t, t[:300])
    pg.click('[data-a=jnAdd]'); pg.wait_for_selector('#jn-t'); pg.fill('#jn-d', '14/09/2026'); pg.fill('#jn-t', 'ZZ bad date'); pg.click('[data-a=jnSave]'); time.sleep(0.2)
    check('a badly written date is refused', 'YYYY-MM' in pg.inner_text('#toast') and 'ZZ bad date' not in pg.inner_text('#main'))
    pg.click('[data-a=closeM]')
    n = pg.evaluate("(a=>C(a).journey.length)", cid)
    pg.locator('[data-a=jnDel]').first.click(); time.sleep(0.3)
    check('a milestone can be removed', pg.evaluate("(a=>C(a).journey.length)", cid) == n - 1)
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
