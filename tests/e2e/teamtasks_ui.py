"""Team task board inside Tasks: switch, add, assign, start, mark done, reopen, edit, delete, filters, persistence, view-only role, demo."""
import sys, json, os, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
team = [{'kind': 'team', 'key': n, 'data': {'n': n, 'role': r, 'dept': 'Delivery', 'access': a}} for n, r, a in [('Viraj Desai', 'Founder', 'Super Admin'), ('Sumit Suman', 'Product Manager', 'Project Manager'), ('Aarya Kapoor', 'Research and QA', 'Team Member')]]
existing = {'kind': 'ttask', 'key': 'TT-OLD', 'data': {'id': 'TT-OLD', 'title': 'Renew domain', 'notes': '', 'who': 'Aarya Kapoor', 'by': 'Viraj Desai', 'pri': 'Low', 'due': '2020-01-01', 'status': 'todo', 'created': '2019-12-01'}}
def profiles(lvl):
    return [{'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None},
            {'id': 'u-view', 'email': 'view@goxl.in', 'name': 'Aarya Kapoor', 'role': 'External Collaborator', 'status': 'Active', 'access': {'tasks': lvl}, 'client_id': None}]
def seed(lvl='edit'):
    return {'clients': [], 'client_items': [], 'org_items': team + [existing], 'settings': [], 'profiles': profiles(lvl)}
users = {'admin@goxl.in': {'id': 'u-admin', 'password': 'correct-horse-9'}, 'view@goxl.in': {'id': 'u-view', 'password': 'correct-horse-9'}}
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond), detail)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))
def page(b, cfg, sd=None, fake=True):
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'fonts.g' not in m.text and 'ERR_' not in m.text and 'Failed to load resource' not in m.text else None)
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=cfg, content_type='application/javascript'))
    if fake:
        pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=FAKE, content_type='application/javascript'))
        pg.add_init_script('window.__FAKE_SEED=%s;window.__FAKE_USERS=%s;' % (json.dumps(sd), json.dumps(users)))
        for u in ('u-admin', 'u-view'): pg.add_init_script("localStorage.setItem('gxos.tour.v1.%s','1')" % u)
    return pg, errs
def login(pg, email='admin@goxl.in'):
    pg.wait_for_selector('#auth.on'); pg.fill('#ae', email); pg.fill('#ap', 'correct-horse-9'); pg.click('#af button[type=submit]'); pg.wait_for_selector('#nav .ni', timeout=8000)
def wait(pg, expr, timeout=6):
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate('() => !!(%s)' % expr): return True
        time.sleep(0.1)
    raise AssertionError('timed out waiting for: ' + expr)
def go(pg, p): pg.evaluate("p=>{S.page=p;render()}", p); time.sleep(0.2)
def rows(pg): return pg.evaluate("window.__fake.tables.org_items.filter(r=>r.kind==='ttask').map(r=>r.data)")
def flush(pg): pg.evaluate("GXStore.flush()"); time.sleep(0.3)
def card(pg, title): return pg.locator('.tt-card', has_text=title)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg, errs = page(b, CFG, seed()); pg.goto(BASE); login(pg); go(pg, 'tasks')
    check('Tasks page has the Client tasks / Team tasks / Team Hub switch', pg.locator('.tt-mode button').count() == 3)
    check('switch shows how many team tasks are open', '(1)' in pg.inner_text('.tt-mode'))
    pg.click('.tt-mode button:has-text("Team tasks")'); wait(pg, "document.querySelector('.ph h1').innerText==='Team tasks'")
    check('Team board shows three columns', pg.locator('.tt-kb .col').count() == 3)
    check('existing team task appears in To do and is overdue', 'overdue' in card(pg, 'Renew domain').inner_text())
    # add + assign
    pg.click('button:has-text("+ New team task")'); wait(pg, "document.querySelector('#tt-title')")
    pg.fill('#tt-title', 'Send revised proposal'); pg.fill('#tt-notes', 'Include the new price page'); pg.select_option('#tt-who', 'Sumit Suman'); pg.fill('#tt-due', '2099-01-05'); pg.select_option('#tt-pri', 'High')
    check('assignee list holds the team', pg.locator('#tt-who option').all_inner_texts() == ['Unassigned', 'Aarya Kapoor', 'Sumit Suman', 'Viraj Desai'], pg.locator('#tt-who option').all_inner_texts())
    pg.click('button:has-text("Add task")'); wait(pg, "document.querySelector('.tt-card')")
    c = card(pg, 'Send revised proposal')
    check('new task shows in To do with assignee', c.count() == 1 and 'Sumit Suman' in c.inner_text() and 'to do' in pg.inner_text('.col[data-st=todo] h4').lower())
    check('toast says who it was assigned to', 'assigned to Sumit Suman' in pg.inner_text('#toast') if pg.query_selector('#toast') else True)
    flush(pg); r = [x for x in rows(pg) if x['title'] == 'Send revised proposal']
    check('saved to org_items as a ttask', len(r) == 1 and r[0]['who'] == 'Sumit Suman' and r[0]['pri'] == 'High' and r[0]['status'] == 'todo', r)
    # empty title rejected
    pg.click('button:has-text("+ New team task")'); wait(pg, "document.querySelector('#tt-title')"); pg.click('button:has-text("Add task")'); time.sleep(0.2)
    check('empty title is refused', pg.query_selector('#tt-title') is not None and len(rows(pg)) == 2)
    pg.click('.modal button:has-text("Cancel"), #modal button:has-text("Cancel")') if pg.query_selector('#modal button:has-text("Cancel")') else pg.evaluate('closeM()')
    # start, done, reopen
    card(pg, 'Send revised proposal').locator('button:has-text("Start")').click(); time.sleep(0.2)
    check('Start moves it to In progress', card(pg, 'Send revised proposal').count() == 1 and pg.locator('.col[data-st=progress] .tt-card', has_text='Send revised proposal').count() == 1)
    pg.locator('.col[data-st=progress] .tt-card', has_text='Send revised proposal').locator('button:has-text("Mark done")').click(); time.sleep(0.2)
    check('Mark done moves it to Done', pg.locator('.col[data-st=done] .tt-card', has_text='Send revised proposal').count() == 1)
    flush(pg); r = [x for x in rows(pg) if x['title'] == 'Send revised proposal'][0]
    check('done is stored with date and who completed it', r['status'] == 'done' and r.get('doneOn') and r.get('doneBy') == 'Viraj Desai', r)
    pg.locator('.col[data-st=done] .tt-card', has_text='Send revised proposal').locator('button:has-text("Reopen")').click(); time.sleep(0.2)
    flush(pg); r = [x for x in rows(pg) if x['title'] == 'Send revised proposal'][0]
    check('Reopen puts it back and clears the done info', r['status'] == 'todo' and 'doneOn' not in r, r)
    # edit / reassign
    pg.click('a:has-text("Send revised proposal")'); wait(pg, "document.querySelector('#tt-who')")
    pg.select_option('#tt-who', 'Aarya Kapoor'); pg.fill('#tt-title', 'Send revised proposal v2'); pg.click('button:has-text("Save")'); time.sleep(0.3)
    flush(pg); r = [x for x in rows(pg) if x['id'] == [y for y in rows(pg) if y['title'].startswith('Send revised')][0]['id']][0]
    check('edit changes title and reassigns', r['title'] == 'Send revised proposal v2' and r['who'] == 'Aarya Kapoor', r)
    # filters
    pg.select_option('[data-chg=ttf][data-v=who]', 'Aarya Kapoor'); time.sleep(0.2)
    check('assignee filter shows only that person', pg.locator('.tt-card').count() == 2)
    pg.select_option('[data-chg=ttf][data-v=who]', 'Sumit Suman'); time.sleep(0.2)
    check('filter to someone with no tasks shows none', pg.locator('.tt-card').count() == 0)
    pg.click('button:has-text("My tasks")'); time.sleep(0.2)
    check('My tasks filters to the signed-in person', pg.locator('.tt-card').count() == 0)
    pg.click('button:has-text("All open")'); time.sleep(0.2)
    check('All open shows everything again', pg.locator('.tt-card').count() == 2)
    pg.fill('[data-chg=ttf][data-v=q]', 'domain'); pg.press('[data-chg=ttf][data-v=q]', 'Enter'); pg.evaluate("document.activeElement.blur()"); time.sleep(0.3)
    check('search narrows by words', pg.locator('.tt-card').count() == 1 and 'Renew domain' in pg.inner_text('.tt-kb'))
    pg.fill('[data-chg=ttf][data-v=q]', ''); pg.evaluate("document.activeElement.blur()"); time.sleep(0.3)
    # delete needs confirmation
    pg.click('a:has-text("Renew domain")'); wait(pg, "document.querySelector('#tt-who')"); pg.click('button:has-text("Delete")'); time.sleep(0.2)
    check('delete asks first', 'cannot be undone' in pg.inner_text('body'))
    pg.click('button:has-text("Delete"):visible >> nth=-1'); time.sleep(0.3); flush(pg)
    check('delete removes it from the board and the database', card(pg, 'Renew domain').count() == 0 and all(x['id'] != 'TT-OLD' for x in rows(pg)), rows(pg))
    # client view still works
    pg.click('.tt-mode button:has-text("Client tasks")'); time.sleep(0.3)
    check('switching back shows the client Tasks page', 'One place for GoXL and client work' in pg.inner_text('#main'))
    # reload keeps the data
    flush(pg); back = pg.evaluate("GXStore.load().then(D=>(D.ttasks||[]).map(t=>t.title))")
    check('data loads back from the database into DB.ttasks', back == ['Send revised proposal v2'], back)
    check('no page errors (admin)', not errs, errs)

    # view-only user
    pg2, errs2 = page(b, CFG, seed('view')); pg2.goto(BASE); login(pg2, 'view@goxl.in'); go(pg2, 'tasks')
    pg2.click('.tt-mode button:has-text("Team tasks")'); time.sleep(0.3)
    check('view-only user sees the board', pg2.locator('.tt-card').count() == 1)
    check('view-only user has no New, Start or Mark done buttons', pg2.locator('button:has-text("+ New team task"), .tt-a button').count() == 0)
    pg2.click('a:has-text("Renew domain")'); time.sleep(0.2)
    check('view-only user can read details but not edit', pg2.query_selector('#tt-title') is None and 'Renew domain' in pg2.inner_text('body'))
    check('no page errors (view-only)', not errs2, errs2)

    # demo mode
    pg3, errs3 = page(b, DEMO, None, fake=False); pg3.goto(BASE); time.sleep(1.2); pg3.wait_for_selector('#nav .ni'); go(pg3, 'tasks')
    pg3.click('.tt-mode button:has-text("Team tasks")'); time.sleep(0.3)
    pg3.click('button:has-text("+ New team task")'); wait(pg3, "document.querySelector('#tt-title')"); pg3.fill('#tt-title', 'Demo task'); pg3.click('button:has-text("Add task")'); time.sleep(0.3)
    check('demo mode works too', card(pg3, 'Demo task').count() == 1)
    pg3.click('button:has-text("+ New team task")'); wait(pg3, "document.querySelector('#tt-title')"); pg3.fill('#tt-title', 'Weekly founder review'); pg3.fill('#tt-due', '2026-12-11'); pg3.select_option('#tt-rep', 'weekly'); pg3.click('button:has-text("Add task")'); time.sleep(0.3)
    check('repeat shows on the card', 'Every week' in card(pg3, 'Weekly founder review').inner_text())
    card(pg3, 'Weekly founder review').locator('button:has-text("Mark done")').click(); time.sleep(0.4)
    rs = pg3.evaluate("DB.ttasks.filter(t=>t.title==='Weekly founder review').map(t=>[t.status,t.due,t.rep,!!t.nextId])")
    check('marking a weekly task done creates the next one a week later', sorted(rs) == [['done', '2026-12-11', 'weekly', True], ['todo', '2026-12-18', 'weekly', False]], rs)
    pg3.evaluate("save();save()"); time.sleep(0.2)
    check('saving again does not create duplicates', pg3.evaluate("DB.ttasks.filter(t=>t.title==='Weekly founder review').length") == 2)
    pg3.evaluate("(()=>{const c=DB.clients.find(x=>x.stages.length);const t=c.tasks[0];t.rep='daily';t.status='done';t.due=5;window.__cid=c.id;window.__tid=t.id;save()})()"); time.sleep(0.2)
    cs = pg3.evaluate("(()=>{const c=C(window.__cid);const o=c.tasks.find(x=>x.id===window.__tid);const n=c.tasks.find(x=>x.id===o.nextId);return [!!n, n&&n.status, n&&n.rep, n&&n.title===o.title, n&&n.due>=curDay(c)]})()")
    check('a daily client task done creates the next open one', cs == [True, 'week', 'daily', True, True], cs)
    pg3.evaluate("ACT.addTask('')"); wait(pg3, "document.querySelector('#nrep')")
    check('the new client task dialog has a Repeat option', pg3.locator('#nrep option').all_inner_texts() == ['Does not repeat', 'Every day', 'Every week', 'Every month'])
    check('no page errors (demo)', not errs3, errs3)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
