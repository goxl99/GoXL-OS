"""Projects page lists every client: planned ones with the timeline, the others with a clear next step (demo mode)."""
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
    pg.evaluate("DB.clients.push({id:'cNP',code:'GXL-C-9',name:'ZZ No Plan Co',founder:'Z',city:'',industry:'',pm:'Sumit Suman',status:'Active',start:'2026-12-01',value:100000,stages:[],deliverables:[],tasks:[],meetings:[],invoices:[],sessions:[],support:[],docs:[],activity:[]});S.page='projects';render()"); time.sleep(0.3)
    names = pg.evaluate("DB.clients.map(c=>c.name)"); t = pg.inner_text('#main')
    check('every client appears on the Projects page', all(n in t for n in names), [n for n in names if n not in t])
    check('a client without a plan gets a Build the project plan button', pg.locator('[data-a=intake][data-v=cNP]').count() == 1)
    check('planned clients keep the timeline', pg.locator('.gantt').count() >= 1)
    pg.click('[data-a=intake][data-v=cNP]'); time.sleep(0.4)
    check('the button starts the plan builder for that client', 'proposal' in pg.inner_text('#md').lower() or 'plan' in pg.inner_text('#md').lower())
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
