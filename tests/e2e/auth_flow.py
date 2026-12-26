"""Browser test of the sign-in flow and role-specific UI, using the in-memory Supabase stand-in."""
import sys, json, os
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"

client = {'id': 'c1', 'code': 'GXL-C-0001', 'name': 'Asha Foods', 'status': 'Active', 'data': {
    'id': 'c1', 'code': 'GXL-C-0001', 'name': 'Asha Foods', 'status': 'Active', 'founder': 'Asha Rao', 'city': 'Surat', 'pm': 'Viraj Desai', 'start': '2026-11-30', 'value': 100000,
    'vision': 'Grow 3x', 'stages': [{'n': 1, 'name': 'Understand', 'tag': 'Diagnose', 'to': 45}], 'deliverables': [], 'weeks': {}, 'deleted': [], 'rnote': ''}}
def item(kind, key, data): return {'client_id': 'c1', 'kind': kind, 'key': key, 'data': data, 'seq': len(key)}
seed = {
  'clients': [client],
  'client_items': [
    item('task', 'T-001', {'id': 'T-001', 'title': 'Send your balance sheet', 'stage': 1, 'deliv': '', 'owner': 'Client', 'who': 'Asha Rao', 'type': 'upload', 'due': 5, 'status': 'week', 'evidence': '', 'answer': '', 'comments': [], 'desc': ''}),
    item('task', 'T-002', {'id': 'T-002', 'title': 'Internal analysis', 'stage': 1, 'deliv': '', 'owner': 'GoXL', 'who': 'Viraj Desai', 'type': 'action', 'due': 9, 'status': 'week', 'evidence': '', 'answer': '', 'comments': [], 'desc': ''}),
  ],
  'org_items': [], 'settings': [],
  'profiles': [
    {'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None},
    {'id': 'u-team', 'email': 'team@goxl.in', 'name': 'Aarya Kapoor', 'role': 'Team Member', 'status': 'Active', 'access': {'tasks': 'edit', 'clients': 'view', 'documents': 'view'}, 'client_id': None},
    {'id': 'u-client', 'email': 'asha@asha.in', 'name': 'Asha Rao', 'role': 'Client', 'status': 'Active', 'access': {}, 'client_id': 'c1', 'client_role': 'Founder'},
    {'id': 'u-gone', 'email': 'gone@goxl.in', 'name': 'Gone', 'role': 'Team Member', 'status': 'Disabled', 'access': {}, 'client_id': None},
    {'id': 'u-temp', 'email': 'temp@goxl.in', 'name': 'Temp User', 'role': 'Team Member', 'status': 'Active', 'access': {'tasks': 'view'}, 'client_id': None, 'must_change_password': True},
    {'id': 'u-inv', 'email': 'new@goxl.in', 'name': 'New Person', 'role': 'Team Member', 'status': 'Invited', 'access': {'tasks': 'view'}, 'client_id': None},
  ]}
users = {e: {'id': i, 'password': 'correct-horse-9'} for e, i in [('admin@goxl.in', 'u-admin'), ('team@goxl.in', 'u-team'), ('asha@asha.in', 'u-client'), ('gone@goxl.in', 'u-gone'), ('temp@goxl.in', 'u-temp'), ('new@goxl.in', 'u-inv')]}

results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond), detail)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))

def fresh(b):
    ctx = b.new_context(viewport={'width': 1360, 'height': 900})
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=CFG, content_type='application/javascript'))
    pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=FAKE, content_type='application/javascript'))
    pg.add_init_script('window.__FAKE_SEED=%s;window.__FAKE_USERS=%s;' % (json.dumps(seed), json.dumps(users)))
    # the first-sign-in tour has its own test (guide_tour.py); mark it seen here so it does not cover the page
    pg.add_init_script("for (const id of ['u-admin','u-team','u-client','u-temp','u-inv']) localStorage.setItem('gxos.tour.v1.'+id,'1')")
    return pg, errs

import time
def wait(pg, expr, timeout=8):
    # polls with evaluate(): wait_for_function() needs eval, which the page's CSP (rightly) forbids
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate('() => !!(%s)' % expr): return True
        time.sleep(0.1)
    raise AssertionError('timed out waiting for: ' + expr)

def login(pg, email, pw='correct-horse-9'):
    pg.fill('#ae', email); pg.fill('#ap', pw); pg.click('#af button[type=submit]')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    allerrs = []

    # --- staff: super admin
    pg, errs = fresh(b); pg.goto(BASE)
    pg.wait_for_selector('#auth.on')
    check('login screen shows first', 'Sign in to GoXL OS' in pg.inner_text('#auth'))
    check('app is hidden behind login', pg.is_visible('#auth'))
    login(pg, 'admin@goxl.in', 'wrong-password-1')
    wait(pg, """document.querySelector('.authmsg').textContent.length>0""")
    check('wrong password rejected generically', 'did not match' in pg.inner_text('.authmsg'))
    login(pg, 'admin@goxl.in')
    pg.wait_for_selector('#nav .ni', timeout=8000)
    check('super admin sees all modules', pg.locator('#nav .ni').count() >= 20, pg.locator('#nav .ni').count())
    check('avatar shows initials', pg.inner_text('#av') == 'VD', pg.inner_text('#av'))
    check('no demo chip in live mode', pg.inner_text('#pvchip').strip() == '')
    pg.evaluate("go('users')")
    t = pg.inner_text('#main')
    check('users page lists real emails', 'team@goxl.in' in t and 'asha@asha.in' in t)
    check('sign out button visible', pg.is_visible('#bOut'))
    pg.evaluate("() => { window.__fake.calls.length = 0; }")
    pg.evaluate("async () => { GXApp.render(); await GXStore.flush(); }")
    check('loading and rendering writes nothing back', not pg.evaluate("window.__fake.calls.some(c=>c.op&&c.op!=='select')"), pg.evaluate("GXStore.pending()"))
    pg.screenshot(path='/tmp/live_admin.png')
    errs and allerrs.extend(errs)

    # --- team member: restricted nav
    pg, errs = fresh(b); pg.goto(BASE); pg.wait_for_selector('#auth.on'); login(pg, 'team@goxl.in'); pg.wait_for_selector('#nav .ni')
    labels = [x.strip() for x in pg.locator('#nav .ni .t').all_inner_texts()]
    check('team member limited to granted modules', set(labels) == {'Tasks', 'Clients', 'Documents', 'Growth Ladder', 'Idea Lab', 'Learning Hub', 'Team Chat', 'Vision Board', 'Announcements'}, labels)
    pg.evaluate("go('invoices')")
    check('team member blocked from invoices', 'No access' in pg.inner_text('#main'))
    allerrs.extend(errs)

    # --- client: portal only
    pg, errs = fresh(b); pg.goto(BASE); pg.wait_for_selector('#auth.on'); login(pg, 'asha@asha.in'); pg.wait_for_selector('.pbanner', timeout=8000)
    check('client lands in portal', 'Hello' in pg.inner_text('#main'))
    check('client has no staff sidebar', not pg.is_visible('#side'))
    check('client has no staff controls', not any(pg.is_visible(s) for s in ['#bPortal', '#bAi', '#bQc', '#gs']))
    pg.evaluate("ACT.ptab('tasks')")
    check('client sees own to-do', 'Send your balance sheet' in pg.inner_text('#main'))
    pg.set_input_files('#pf-T-001', files=[{'name': 'bs.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 test'}])
    pg.click('[data-a="pDone"]')
    wait(pg, """window.__fake.calls.some(c=>c.upload)""")
    up = pg.evaluate("window.__fake.calls.find(c=>c.upload).upload")
    check('upload goes to the client folder', up.startswith('c1/') and up.endswith('/bs.pdf'), up)
    wait(pg, """window.__fake.tables.client_items.find(r=>r.key==='T-001').data.status==='done'""")
    row = pg.evaluate("window.__fake.tables.client_items.find(r=>r.key==='T-001').data")
    check('task completion saved with file path', row['status'] == 'done' and row.get('evidencePath', '').startswith('c1/'), row)
    check('client never wrote other rows', not pg.evaluate("window.__fake.calls.some(c=>c.table==='org_items'&&c.op!=='select')"))
    pg.click('[data-a="pOut"]'); pg.wait_for_selector('#auth.on')
    check('client sign out returns to login', 'Sign in' in pg.inner_text('#auth'))
    allerrs.extend(errs)

    # --- disabled
    pg, errs = fresh(b); pg.goto(BASE); pg.wait_for_selector('#auth.on'); login(pg, 'gone@goxl.in')
    wait(pg, """document.querySelector('#auth').innerText.includes('No access')""")
    check('disabled login is blocked', 'disabled' in pg.inner_text('#auth'))
    allerrs.extend(errs)

    # --- temporary password must be changed
    pg, errs = fresh(b); pg.goto(BASE); pg.wait_for_selector('#auth.on'); login(pg, 'temp@goxl.in')
    wait(pg, """document.querySelector('#auth').innerText.includes('Choose a password')""")
    pg.fill('#ap', 'short'); pg.fill('#ap2', 'short'); pg.evaluate("document.querySelector('#af').requestSubmit()")
    pg.fill('#ap', 'a-long-new-password'); pg.fill('#ap2', 'different-password'); pg.click('#af button[type=submit]')
    wait(pg, """document.querySelector('.authmsg').textContent.includes('do not match')""")
    check('mismatched passwords rejected', True)
    pg.fill('#ap2', 'a-long-new-password'); pg.click('#af button[type=submit]'); pg.wait_for_selector('#nav .ni', timeout=8000)
    check('forced password change then app opens', pg.evaluate("window.__fake.tables.profiles.find(p=>p.id==='u-temp').must_change_password===false"))
    allerrs.extend(errs)

    # --- invited user activates on first sign-in
    pg, errs = fresh(b); pg.goto(BASE); pg.wait_for_selector('#auth.on'); login(pg, 'new@goxl.in'); pg.wait_for_selector('#nav .ni', timeout=8000)
    check('invited user becomes Active', pg.evaluate("window.__fake.tables.profiles.find(p=>p.id==='u-inv').status")=='Active')
    allerrs.extend(errs)

    print('page errors:', allerrs)
    b.close()
    sys.exit(1 if any(not r[1] for r in results) or allerrs else 0)
