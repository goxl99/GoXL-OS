"""Team Hub: meeting owner picker, document attached to a team task, hub shows meetings, tasks and documents."""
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
    pg, errs = page(b, DEMO, None, fake=False); pg.goto(BASE)
    pg.wait_for_selector('#nav .ni', timeout=8000); time.sleep(0.5)
    pg.evaluate("localStorage.setItem('gxos.tour.v1.demo','1')")
    cid = pg.evaluate("DB.clients[0].id")
    # 1. meeting owner
    pg.evaluate("ACT.planMeet(%s)" % json.dumps(cid + '|2030-01-10')); wait(pg, "document.querySelector('#pm-o')")
    opts = pg.locator('#pm-o option').all_inner_texts()
    check('Plan a meeting has an owner picker listing the team', len(opts) >= 2, opts)
    owner = opts[-1]
    pg.fill('#pm-t', 'Hub owner test'); pg.select_option('#pm-o', owner); pg.click('button[data-a=planSave]'); time.sleep(0.3)
    by = pg.evaluate("DB.clients.flatMap(c=>c.meetings).find(m=>m.title==='Hub owner test').by")
    check('the chosen owner is saved on the meeting', by == owner, by)
    # 2. team task with a document
    pg.evaluate("S.page='tasks';S.tmode='team';render()"); time.sleep(0.2)
    pg.click('button[data-a=ttNew]'); wait(pg, "document.querySelector('#tt-files')")
    pg.fill('#tt-title', 'Prepare pitch deck'); pg.select_option('#tt-who', owner)
    pg.set_input_files('#tt-files', {'name': 'pitch.pptx', 'mimeType': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'buffer': b'PK fake'})
    pg.click('button[data-a=ttCreate]'); time.sleep(0.6)
    fl = pg.evaluate("(DB.ttasks.find(t=>t.title==='Prepare pitch deck')||{}).files")
    check('the document is attached to the task', fl and fl[0]['name'] == 'pitch.pptx', fl)
    check('the card shows a document count', '1 document' in pg.inner_text('.tt-card:has-text("Prepare pitch deck")'))
    # 3. hub
    pg.click('.tt-mode button:has-text("Team Hub")'); wait(pg, "document.querySelector('.ph h1').innerText==='Team Hub'")
    txt = pg.inner_text('#main')
    check('Team Hub lists the meeting with its owner', 'Hub owner test' in txt and owner in txt)
    check('Team Hub lists the task and its document', 'Prepare pitch deck' in txt and 'pitch.pptx' in txt)
    pg.click('.th-people .sc:has-text("%s")' % owner); time.sleep(0.2)
    check('filtering by person keeps their items', 'pitch.pptx' in pg.inner_text('#main'))
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
