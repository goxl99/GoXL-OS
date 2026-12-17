"""Scheduling, confirming, moving and cancelling a meeting queues an email and a WhatsApp message to the client."""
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
    cid = pg.evaluate("DB.clients[0].id")
    pg.evaluate("c=>{const k=ct(C(c));k.email='client@example.com';k.phone='+91 98765 43210';k.wa=true;DB.outbox=[]}", cid)
    pg.evaluate("ACT.planMeet(%s)" % json.dumps(cid + '|2030-01-10')); wait(pg, "document.querySelector('#pm-o')")
    pg.fill('#pm-t', 'Pricing review'); pg.click('button[data-a=planSave]'); time.sleep(0.4)
    ob = pg.evaluate("DB.outbox.filter(m=>m.ev==='meeting_set').map(m=>({ch:m.ch,to:m.toAddr,s:m.subject,b:m.body}))")
    em = [m for m in ob if m['ch'] == 'Email']; wa = [m for m in ob if m['ch'] == 'WhatsApp']
    check('scheduling queues an email to the client', len(em) == 1 and em[0]['to'] == 'client@example.com', ob)
    check('the email has the title, date and time', em and 'Pricing review' in em[0]['b'] and '2030' in em[0]['b'] and '11:00' in em[0]['b'], em)
    check('scheduling queues a WhatsApp message to the client number', len(wa) == 1 and '98765' in wa[0]['to'] and 'Pricing review' in wa[0]['b'], wa)
    mid = pg.evaluate("C(%s).meetings.find(m=>m.title==='Pricing review').id" % json.dumps(cid))
    pg.evaluate("v=>{ACT.mMove(v)}", cid + '|' + mid); wait(pg, "document.querySelector('#mv-d')")
    pg.fill('#mv-d', '2030-01-12'); pg.click('button[data-a=mMoveOk]'); time.sleep(0.3)
    check('rescheduling tells the client again', pg.evaluate("DB.outbox.filter(m=>m.ev==='meeting_set'&&/rescheduled/.test(m.subject+m.body)).length") == 2)
    pg.evaluate("v=>ACT.mCancel(v)", cid + '|' + mid); time.sleep(0.3)
    check('cancelling tells the client', pg.evaluate("DB.outbox.filter(m=>m.ev==='meeting_set'&&/cancelled/.test(m.subject+m.body)).length") == 2)
    # live mode: WhatsApp goes out straight away with the approved template
    pg.evaluate("()=>{DB.live=true;window.__sent=[];GXWA.call=async(r,b)=>{window.__sent.push([r,b]);return {ok:true}};DB.outbox=[]}")
    pg.evaluate("ACT.planMeet(%s)" % json.dumps(cid + '|2030-02-01')); wait(pg, "document.querySelector('#pm-o')")
    pg.fill('#pm-t', 'Live test'); pg.click('button[data-a=planSave]'); time.sleep(0.6)
    sent = pg.evaluate("window.__sent")
    check('live: the template meeting_reminder_v1 is sent to the client number', len(sent) == 1 and sent[0][0] == 'send' and sent[0][1]['template'] == 'meeting_reminder_v1' and sent[0][1]['to'].endswith('9876543210'), sent)
    check('live: four template values, none empty', sent and len(sent[0][1]['params']) == 4 and all(sent[0][1]['params']), sent)
    check('live: the WhatsApp row is marked Sent', pg.evaluate("DB.outbox.find(m=>m.ev==='meeting_set'&&m.ch==='WhatsApp').status") == 'Sent')
    check('the rule shows in Communication settings', pg.evaluate("RULES.some(r=>r[0]==='meeting_set')"))
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
