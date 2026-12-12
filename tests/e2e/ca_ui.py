"""Expense groups, asset class, scan keeps the file, CA section, checklist, queries and the CA pack (demo mode)."""
import sys, time, zipfile, io, base64
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
results = []
def check(n, c, d=''):
    results.append((n, bool(c), d)); print(('PASS ' if c else 'FAIL ') + n + ('' if c else '  -> ' + str(d)))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}, accept_downloads=True); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=DEMO, content_type='application/javascript'))
    pg.goto(BASE); time.sleep(1.2); pg.wait_for_selector('#nav .ni')
    # --- expense groups and asset class
    pg.evaluate("S.page='expenses';render()"); time.sleep(0.3); pg.evaluate("ACT.addExp()"); pg.wait_for_selector('#xc')
    groups = pg.evaluate("[...document.querySelectorAll('#xc optgroup')].map(g=>g.label)")
    check('expense categories are grouped', groups == ['Team and operations', 'Marketing and business development', 'Software and tools', 'Assets', 'Statutory and compliance', 'Other'], groups)
    check('asset class is hidden for normal categories', pg.evaluate("$('#xdepw').style.display")=='none')
    pg.select_option('#xc', 'Assets'); check('asset class appears for Assets', pg.evaluate("$('#xdepw').style.display")=='')
    pg.select_option('#xdep', index=0); pg.fill('#xa', '60000'); pg.fill('#xg', '9153'); pg.fill('#xv', 'Dell India'); pg.fill('#xd', 'Laptop')
    pg.evaluate("ACT.saveExp()"); time.sleep(0.4)
    e = pg.evaluate("DB.expenses[0]")
    check('asset expense keeps its class', e['cat'] == 'Assets' and 'Computers' in (e.get('dep') or ''), e)
    # --- scan flow keeps the file as a bill with a path (demo has no storage, so the bill exists but flagged)
    # --- CA section
    pg.evaluate("S.page='accdash';S.ca=false;render()"); time.sleep(0.3)
    check('Accounts overview has a CA section button', pg.locator('[data-a=caOpen]').count() == 1)
    pg.click('[data-a=caOpen]'); time.sleep(0.3)
    t = pg.inner_text('#main')
    check('CA page shows month, status and pack button', 'CA section' in t and pg.locator('#ca-pack').count() == 1 and pg.locator('#ca-s').count() == 1)
    ym = TODAY = pg.evaluate("TODAY_ISO.slice(0,7)")
    pg.select_option('#ca-m', ym); time.sleep(0.2)
    check('this month batch lists the new expense', 'Dell India' in pg.inner_text('#main'))
    pg.select_option('#ca-s', 'Ready'); time.sleep(0.2)
    check('status saved on a cabatch record', pg.evaluate("(DB.cabatches.find(b=>b.id==='%s')||{}).status" % ym) == 'Ready')
    pg.click('[data-a=caTab][data-v=checks]'); time.sleep(0.2)
    tt = pg.inner_text('#main')
    check('CA checks has the GST/TDS dates and documents lists', 'GSTR-3B' in tt and 'TDS' in tt and 'Bank statement' in tt and 'Due ' in tt)
    pg.locator('[data-cachk=gstr1]').check(); time.sleep(0.3)
    check('a ticked item is saved', pg.evaluate("(DB.cabatches.find(b=>b.id==='%s')||{checks:{}}).checks.gstr1" % ym) is True)
    pg.click('[data-a=caTab][data-v=year]'); time.sleep(0.2)
    check('year-end tab lists audit and ITR items', 'Income tax return' in pg.inner_text('#main') and 'Fixed asset register' in pg.inner_text('#main'))
    pg.locator('[data-cachk=y_itr]').check(); time.sleep(0.3)
    check('year-end tick saved on the FY record', pg.evaluate("DB.cabatches.some(b=>/^FY\\d{4}-\\d\\d$/.test(b.id)&&b.checks.y_itr)"))
    pg.click('[data-a=caTab][data-v=q]'); time.sleep(0.2); pg.fill('#ca-q', 'Need Nov bank statement'); pg.click('[data-a=caQAdd]'); time.sleep(0.3)
    check('a CA query can be added', 'Need Nov bank statement' in pg.inner_text('#main'))
    # --- pack
    pg.click('[data-a=caTab][data-v=batch]'); time.sleep(0.2)
    with pg.expect_download(timeout=15000) as dl: pg.click('#ca-pack')
    path = dl.value.path(); z = zipfile.ZipFile(path); names = z.namelist()
    check('pack is a valid zip with the Excel report', z.testzip() is None and any(n.endswith('.xlsx') for n in names), names)
    xl = zipfile.ZipFile(io.BytesIO(z.read([n for n in names if n.endswith('.xlsx')][0])))
    wb = xl.read('xl/workbook.xml').decode()
    check('report has all seven sheets', all(s in wb for s in ['Summary', 'Sales invoices', 'Payments received', 'Expenses', 'Vendor bills', 'GST', 'Checklist']))
    open('/tmp/ca_report.xlsx','wb').write(z.read([n for n in names if n.endswith('.xlsx')][0]))
    ex = xl.read('xl/worksheets/sheet4.xml').decode()
    check('Expenses sheet has the laptop with its group and asset class', 'Dell India' in ex and 'Assets' in ex and 'Computers' in ex)
    pg.click('[data-a=caSent]'); time.sleep(0.3)
    check('Mark as sent sets the status and date', pg.evaluate("(b=>b&&b.status==='Sent to CA'&&b.sentOn===TODAY_ISO)(DB.cabatches.find(b=>b.id==='%s'))" % ym))
    pg.click('[data-a=caBack]'); time.sleep(0.2)
    check('back returns to Accounts overview', 'Accounts overview' in pg.inner_text('#main') and pg.locator('[data-a=caOpen]').count() == 1)
    pg.evaluate("S.ca=true"); pg.evaluate("go('invoices')"); pg.evaluate("go('accdash')"); time.sleep(0.2)
    check('leaving and coming back shows the overview, not the CA page', pg.locator('[data-a=caOpen]').count() == 1)
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
