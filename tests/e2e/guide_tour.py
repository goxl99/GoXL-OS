"""User guide page + guided tour: demo mode, then staff / restricted / client sign-ins against the Supabase stand-in."""
import sys, json, os, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"

client = {'id': 'c1', 'code': 'GXL-C-0001', 'name': 'Asha Foods', 'status': 'Active', 'data': {
    'id': 'c1', 'code': 'GXL-C-0001', 'name': 'Asha Foods', 'status': 'Active', 'founder': 'Asha Rao', 'city': 'Surat', 'pm': 'Viraj Desai', 'start': '2026-11-30', 'value': 100000,
    'vision': 'Grow 3x', 'stages': [{'n': 1, 'name': 'Understand', 'tag': 'Diagnose', 'to': 45}], 'deliverables': [], 'weeks': {}, 'deleted': [], 'rnote': ''}}
seed = {'clients': [client], 'client_items': [], 'org_items': [], 'settings': [], 'profiles': [
    {'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None},
    {'id': 'u-team', 'email': 'team@goxl.in', 'name': 'Aarya Kapoor', 'role': 'Team Member', 'status': 'Active', 'access': {'tasks': 'edit', 'clients': 'view', 'documents': 'view'}, 'client_id': None},
    {'id': 'u-client', 'email': 'asha@asha.in', 'name': 'Asha Rao', 'role': 'Client', 'status': 'Active', 'access': {}, 'client_id': 'c1', 'client_role': 'Founder'}]}
users = {e: {'id': i, 'password': 'correct-horse-9'} for e, i in [('admin@goxl.in', 'u-admin'), ('team@goxl.in', 'u-team'), ('asha@asha.in', 'u-client')]}

results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond), detail)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))

def wait(pg, expr, timeout=8):
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate('() => !!(%s)' % expr): return True
        time.sleep(0.1)
    raise AssertionError('timed out waiting for: ' + expr)

def page(b, cfg, fake=False, vp=(1360, 900), flags=None):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]})
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'fonts.g' not in m.text and 'ERR_' not in m.text else None)
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=cfg, content_type='application/javascript'))
    if fake:
        pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=FAKE, content_type='application/javascript'))
        pg.add_init_script('window.__FAKE_SEED=%s;window.__FAKE_USERS=%s;' % (json.dumps(seed), json.dumps(users)))
    return pg, errs

def login(pg, email):
    pg.fill('#ae', email); pg.fill('#ap', 'correct-horse-9'); pg.click('#af button[type=submit]')

def walk_tour(pg):
    """Click Next until the tour ends. Returns (titles, all_in_viewport)."""
    titles, inview = [], True
    for _ in range(30):
        if not pg.query_selector('#tour'): break
        titles.append(pg.inner_text('#tt'))
        box = pg.evaluate("() => { const r = document.querySelector('#tpop').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, innerWidth, innerHeight] }")
        if box[0] < 0 or box[1] < 0 or box[2] > box[4] or box[3] > box[5]: inview = False
        pg.click('#tpop [data-t=next]'); time.sleep(0.05)
    return titles, inview

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    allerrs = []

    # ---------------- demo mode: guide page, search, command bar, tour
    pg, errs = page(b, DEMO)
    pg.goto(BASE); pg.wait_for_selector('#nav .ni')
    check('help links in sidebar', pg.query_selector('#helpnav [data-a=guide]') and pg.query_selector('#helpnav [data-a=tour]'))
    check('demo mode does not auto-start the tour', pg.query_selector('#tour') is None)
    pg.click('#helpnav [data-a=guide]')
    txt = pg.inner_text('#main')
    low = txt.lower()
    check('guide page opens', 'user guide' in low and 'common jobs, step by step' in low and 'roles and access' in low, txt[:200])
    check('guide marks sidebar item active', pg.evaluate("document.querySelector('#helpnav [data-gd=guide]').classList.contains('on')"))
    check('guide lists every module', pg.evaluate("document.querySelectorAll('#main .gd-card').length") >= 25, pg.evaluate("document.querySelectorAll('#main .gd-card').length"))
    check('roles table matches ROLES', all(r in txt for r in ['Super Admin', 'Project Manager', 'Finance', 'Client']))
    pg.fill('#gdq', 'invoice')
    shown = pg.evaluate("[...document.querySelectorAll('#main .gd-card')].filter(c=>!c.hidden).length")
    check('guide search filters cards', 0 < shown < 12, shown)
    pg.fill('#gdq', 'zzzzqqqq')
    check('guide search shows empty note', pg.evaluate("getComputedStyle(document.querySelector('#gdnone')).display") == 'block')
    pg.fill('#gdq', '')
    check('clearing search restores cards', pg.evaluate("[...document.querySelectorAll('#main .gd-card')].every(c=>!c.hidden)"))
    pg.click('#main .gd-card button[data-a=nav][data-v=tasks]')
    check('Open button goes to the module', pg.evaluate("S.page") == 'tasks')

    pg.fill('#gsi', 'tour'); time.sleep(0.2)
    check('command bar finds Take the tour', 'Take the tour' in pg.inner_text('#gres'))
    pg.fill('#gsi', ''); pg.keyboard.press('Escape')

    pg.click('#helpnav [data-a=tour]'); pg.wait_for_selector('#tour')
    check('tour opens centred with welcome', pg.evaluate("document.querySelector('#tour').classList.contains('center')") and 'Welcome' in pg.inner_text('#tt'))
    titles, inview = walk_tour(pg)
    check('tour walks through and closes', pg.query_selector('#tour') is None and len(titles) >= 9, titles)
    check('tour popover always inside the viewport', inview)
    check('tour includes sidebar, search, quick create, AI', all(t in titles for t in ['Your sidebar', 'Search and jump', 'Quick create', 'GoXL Intelligence']), titles)
    pg.click('#helpnav [data-a=tour]'); pg.wait_for_selector('#tour'); pg.keyboard.press('Escape')
    check('Esc closes the tour', pg.query_selector('#tour') is None)
    check('tour does not leave body.nav behind', not pg.evaluate("document.body.classList.contains('nav')"))
    # portal preview guide tab
    pg.evaluate("S.portal=true;S.psign=true;S.ptab='guide';S.cid='c1';render()")
    ptxt = pg.inner_text('#main')
    check('portal Guide tab renders', 'How to use your portal' in ptxt and pg.evaluate("document.querySelector('.tab.on').dataset.v") == 'guide', ptxt[:120])
    pg.click('#main [data-a=tour]'); pg.wait_for_selector('#tour')
    ctitles, cin = walk_tour(pg)
    check('portal tour has client steps', 'My tasks' in ctitles and 'The guide' in ctitles and cin, ctitles)
    check('finishing the tour stores the seen flag', pg.evaluate("localStorage.getItem('gxos.tour.v1.demo')") == '1')
    allerrs.extend(errs)

    # ---------------- small screen: tour opens the sidebar for nav steps
    pg, errs = page(b, DEMO, vp=(420, 800))
    pg.goto(BASE); pg.wait_for_selector('#nav .ni', state='attached')
    pg.evaluate("ACT.tour()"); pg.wait_for_selector('#tour')
    pg.click('#tpop [data-t=next]'); time.sleep(0.4)
    check('mobile: sidebar slides in for sidebar step', pg.evaluate("document.body.classList.contains('nav')") and 'sidebar' in pg.inner_text('#tt').lower())
    titles, inview = walk_tour(pg)
    check('mobile: tour finishes in viewport', pg.query_selector('#tour') is None and inview, titles)
    allerrs.extend(errs)

    # ---------------- Supabase mode: first sign-in auto-starts, then remembers
    pg, errs = page(b, CFG, fake=True)
    pg.goto(BASE); pg.wait_for_selector('#auth.on'); login(pg, 'admin@goxl.in'); pg.wait_for_selector('#nav .ni', timeout=8000)
    pg.wait_for_selector('#tour', timeout=4000)
    check('admin: tour starts by itself on first sign-in', 'Welcome, Viraj' in pg.inner_text('#tt'), pg.inner_text('#tt'))
    pg.click('#tpop [data-t=skip]')
    check('skip stores the seen flag per user', pg.evaluate("localStorage.getItem('gxos.tour.v1.u-admin')") == '1')
    pg.reload(); pg.wait_for_selector('#nav .ni', timeout=8000); time.sleep(1.5)
    check('admin: tour does not return after skipping', pg.query_selector('#tour') is None)
    pg.click('#helpnav [data-a=tour]'); pg.wait_for_selector('#tour')
    titles, _ = walk_tour(pg)
    check('admin tour includes Users & access step', 'Users & access' in titles and 'Tasks' in titles, titles)
    allerrs.extend(errs)

    # ---------------- restricted team member sees only their modules
    pg, errs = page(b, CFG, fake=True)
    pg.goto(BASE); pg.wait_for_selector('#auth.on'); login(pg, 'team@goxl.in'); pg.wait_for_selector('#nav .ni', timeout=8000)
    pg.wait_for_selector('#tour', timeout=4000)
    titles, inview = walk_tour(pg)
    check('team member tour has no Users step', 'Users & access' not in titles and 'Tasks' in titles, titles)
    pg.click('#helpnav [data-a=guide]')
    t = pg.inner_text('#main')
    check('team member guide works despite no "guide" permission', 'User guide' in t and 'No access' not in t, t[:100])
    check('team member guide hides modules they cannot open', 'Invoices' not in t and 'Roles and access' not in t and 'Tasks' in t)
    check('team member guide hides recipes they cannot do', 'Create a login for a team member' not in t and 'Ask GoXL Intelligence' in t)
    allerrs.extend(errs)

    # ---------------- client login
    pg, errs = page(b, CFG, fake=True)
    pg.goto(BASE); pg.wait_for_selector('#auth.on'); login(pg, 'asha@asha.in'); pg.wait_for_selector('.pbanner', timeout=8000)
    pg.wait_for_selector('#tour', timeout=4000)
    check('client: welcome names the portal', 'private GoXL portal' in pg.inner_text('#tb'))
    titles, inview = walk_tour(pg)
    check('client tour covers tasks, support and guide', all(x in titles for x in ['My tasks', 'Need help?', 'The guide']) and inview, titles)
    pg.click('.tab[data-v=guide]')
    check('client Guide tab works', 'How to use your portal' in pg.inner_text('#main'))
    check('client has no staff sidebar help links showing', pg.evaluate("getComputedStyle(document.querySelector('#side')).display")=='none')
    allerrs.extend(errs)

    print('page errors:', allerrs)
    b.close()
    sys.exit(1 if any(not r[1] for r in results) or allerrs else 0)
