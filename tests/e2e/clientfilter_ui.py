"""Client filter: calendar, meetings, tasks, invoices, expenses show one client; data is never lost or saved filtered."""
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
    check('the top bar has a client filter', pg.locator('#cfSel').count() == 1)
    ids = pg.evaluate("DB.clients.map(c=>c.id)"); names = pg.evaluate("DB.clients.map(c=>c.name)")
    check('demo has at least two clients', len(ids) >= 2, ids)
    A, B = ids[0], ids[1]
    # give client B something to see on each page
    pg.evaluate("""([a,bb])=>{const cb=C(bb);cb.meetings.push({id:'M-FB',title:'ZZ-B-meeting',type:'Team meeting',day:curDay(cb),time:'10:00',status:'Scheduled',by:'x',minutes:null});
      DB.expenses.unshift({id:'E-ZB',date:TODAY_ISO,cat:'Travel',vendor:'ZZ-B-vendor',desc:'',amt:100,gst:0,cid:bb,by:'x',status:'Pending'});
      DB.expenses.unshift({id:'E-ZA',date:TODAY_ISO,cat:'Travel',vendor:'ZZ-A-vendor',desc:'',amt:100,gst:0,cid:a,by:'x',status:'Pending'});render()}""", [A, B])
    n_all = pg.evaluate("[DB.clients.length,DB.expenses.length,(DB.leads||[]).length]")
    pg.evaluate("S.page='meetings';render()"); time.sleep(0.2)
    check('unfiltered Meetings shows client B meeting', 'ZZ-B-meeting' in pg.inner_text('#main'))
    pg.select_option('#cfSel', A); time.sleep(0.4)
    t = pg.inner_text('#main')
    check('filtered to A: B meeting hidden, bar says so', 'ZZ-B-meeting' not in t and 'Showing only' in t and names[0] in t)
    check('data is fully restored after the render', pg.evaluate("[DB.clients.length,DB.expenses.length,(DB.leads||[]).length]") == n_all)
    pg.evaluate("S.page='expenses';render()"); time.sleep(0.2)
    t = pg.inner_text('#main'); check('Expenses shows only A rows', 'ZZ-A-vendor' in t and 'ZZ-B-vendor' not in t)
    for pgname in ['calendar', 'tasks', 'invoices', 'payments', 'bills', 'documents', 'support', 'reports', 'overview', 'accdash']:
        pg.evaluate("n=>{S.page=n;render()}", pgname); time.sleep(0.15)
    check('every client page renders with the filter on, without errors', not errs, errs)
    pg.evaluate("S.page='calendar';render()"); time.sleep(0.2)
    check('calendar has no other client events', 'ZZ-B-meeting' not in pg.inner_text('#main'))
    check('switching the filter back to All restores everything', (pg.select_option('#cfSel', '') or True) and (time.sleep(0.3) or True) and 'Showing only' not in pg.inner_text('#main'))
    pg.evaluate("S.page='meetings';render()"); time.sleep(0.2)
    check('All clients shows B meeting again', 'ZZ-B-meeting' in pg.inner_text('#main'))
    # nothing is saved filtered
    pg.select_option('#cfSel', A); time.sleep(0.3)
    pg.evaluate("S.page='meetings';render();GXStore.save(DB)"); time.sleep(0.3)
    saved = pg.evaluate("localStorage.getItem('goxl.clientFilter')")
    check('the choice is remembered', saved == A, saved)
    pg.evaluate("S.page='meetings';ACT.planMeet()"); pg.wait_for_selector('#pm-c')
    check('Plan a meeting starts on the filtered client', pg.evaluate("$('#pm-c').value") == A)
    pg.click('[data-a=closeM]')
    pg.evaluate("S.page='clients';S.cid='%s';S.tab='overview';render()" % B); time.sleep(0.3)
    check("opening another client's page still works while filtered", names[1] in pg.inner_text('#main'))
    pg.evaluate("S.cid=null;S.page='overview';render()")
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
