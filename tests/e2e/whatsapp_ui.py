"""WhatsApp inbox in Communication: threads, unread badges, replying, the 24-hour rule, and the Integrations card."""
import sys, json, os, time
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"

now = datetime.now(timezone.utc)
iso = lambda d: d.isoformat()
client = {'id': 'c1', 'code': 'GXL-C-0001', 'name': 'Asha Foods', 'status': 'Active', 'data': {
    'id': 'c1', 'code': 'GXL-C-0001', 'name': 'Asha Foods', 'status': 'Active', 'founder': 'Asha Rao', 'city': 'Surat', 'pm': 'Viraj Desai', 'start': '2026-11-30', 'value': 100000,
    'vision': 'Grow 3x', 'stages': [{'n': 1, 'name': 'Understand', 'tag': 'Diagnose', 'to': 45}], 'deliverables': [], 'weeks': {}, 'deleted': [], 'rnote': ''}}
contacts = {'key': 'db.contacts', 'data': {'v': {'me': {'email': '', 'phone': ''}, 'c': {'c1': {'email': '', 'phone': '+91 98765 43210', 'wa': True}}}}}
def msg(i, wa, d, body, ts, **k): return dict({'id': i, 'wa_id': wa, 'direction': d, 'body': body, 'kind': 'text', 'profile_name': None, 'status': 'received' if d == 'in' else 'sent', 'error': None, 'read_at': None, 'ts': iso(ts)}, **k)
messages = [
    msg(1, '919876543210', 'in', 'Hello, sending the file today', now - timedelta(hours=5)),
    msg(2, '919876543210', 'out', 'Great, thank you', now - timedelta(hours=4), status='read', read_at=iso(now)),
    msg(3, '919876543210', 'in', 'will meet tomorrow', now - timedelta(minutes=30)),
    msg(4, '911111111111', 'in', 'Is this GoXL?', now - timedelta(minutes=10), profile_name='Rahul Mehta'),
    msg(5, '922222222222', 'in', 'old message', now - timedelta(days=3), profile_name='Old Contact', read_at=iso(now)),
]
seed = {'clients': [client], 'client_items': [], 'org_items': [], 'settings': [contacts], 'whatsapp_messages': messages, 'profiles': [
    {'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None}]}
users = {'admin@goxl.in': {'id': 'u-admin', 'password': 'correct-horse-9'}}

results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond), detail)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))

def page(b, cfg, fake=True, extra=''):
    ctx = b.new_context(viewport={'width': 1360, 'height': 900})
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'fonts.g' not in m.text and 'ERR_' not in m.text and 'Failed to load resource' not in m.text else None)
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=cfg, content_type='application/javascript'))
    if fake:
        pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=FAKE, content_type='application/javascript'))
        pg.add_init_script('window.__FAKE_SEED=%s;window.__FAKE_USERS=%s;%s' % (json.dumps(seed), json.dumps(users), extra))
        pg.add_init_script("localStorage.setItem('gxos.tour.v1.u-admin','1')")
    return pg, errs

def login(pg):
    pg.wait_for_selector('#auth.on'); pg.fill('#ae', 'admin@goxl.in'); pg.fill('#ap', 'correct-horse-9'); pg.click('#af button[type=submit]'); pg.wait_for_selector('#nav .ni', timeout=8000)

def wait(pg, expr, timeout=6):
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate('() => !!(%s)' % expr): return True
        time.sleep(0.1)
    raise AssertionError('timed out waiting for: ' + expr)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    allerrs = []

    pg, errs = page(b, CFG)
    sent = []
    def fn(route):
        req = route.request; path = req.url.split('/functions/v1/whatsapp/')[1]
        body = json.loads(req.post_data or '{}'); sent.append((path, body))
        hdr = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
        if req.method == 'OPTIONS': return route.fulfill(status=200, headers=hdr, body='')
        if path == 'status': return route.fulfill(status=200, headers=hdr, content_type='application/json', body=json.dumps({'sending': True, 'receiving': False, 'webhook': 'https://fake.supabase.co/functions/v1/whatsapp/webhook', 'missing': ['WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN']}))
        if path == 'send' and body.get('to') == '922222222222' and body.get('text'):
            return route.fulfill(status=409, headers=hdr, content_type='application/json', body=json.dumps({'code': 'window_closed', 'message': 'More than 24 hours. Use a template.'}))
        return route.fulfill(status=200, headers=hdr, content_type='application/json', body=json.dumps({'ok': True, 'id': 'wamid.X'}))
    pg.route('**/functions/v1/whatsapp/**', fn)
    pg.goto(BASE); login(pg)

    # ---- tab, threads, unread
    pg.evaluate("go('communication')")
    check('Communication has a WhatsApp tab', pg.query_selector('.tab[data-v=wa]') is not None)
    wait(pg, "document.querySelector('#nav .ni[data-v=communication] .cnt')", 8)
    pg.click('.tab[data-v=wa]'); wait(pg, "document.querySelector('.wa-li')")
    names = pg.evaluate("[...document.querySelectorAll('.wa-li b')].map(x=>x.textContent)")
    check('threads: client matched by phone, unknown sender shown by WhatsApp name', 'Asha Foods' in names and 'Rahul Mehta' in names and 'Old Contact' in names, names)
    check('newest conversation is first', names[0] in ('Asha Foods', 'Rahul Mehta'), names)
    check('different phone formats match (+91 98765 43210 = 919876543210)', 'Asha Foods' in names and '+919876543210' not in ' '.join(names))
    pg.click('.wa-li:has-text("Asha Foods")'); wait(pg, "document.querySelector('#wa-th').innerText.includes('will meet tomorrow')")
    pg.screenshot(path='/tmp/wa_inbox.png')
    th = pg.inner_text('#wa-th')
    check('selected thread shows both directions in order', 'sending the file today' in th and 'Great, thank you' in th and th.index('Great') < th.index('will meet tomorrow'), th)
    check('read receipt text on our message', 'Read' in th)
    pg.click('.wa-li:has-text("Rahul Mehta")'); wait(pg, "document.querySelector('#wa-th').innerText.includes('Is this GoXL')")
    check('opening a thread marks it read', any(c.get('rpc') == 'wa_mark_read' and c['args']['p_wa'] == '911111111111' for c in pg.evaluate('window.__fake.calls')))
    wait(pg, "!document.querySelector('.wa-li:has(b)') || true")
    pg.click('.wa-li:has-text("Asha Foods")'); time.sleep(0.4)
    badge = pg.evaluate("(document.querySelector('#nav .ni[data-v=communication] .cnt')||{}).textContent||''")
    check('sidebar unread badge clears once everything is read', badge == '', badge)

    # ---- reply inside 24h
    pg.click('.wa-li:has-text("Asha Foods")'); wait(pg, "document.querySelector('#wa-t')")
    check('free text box shown inside the 24-hour window', pg.query_selector('#wa-t') is not None and pg.query_selector('#wa-tn') is None)
    pg.fill('#wa-t', 'See you tomorrow at 11'); pg.click('[data-a=waSend]'); time.sleep(0.6)
    s = [x for x in sent if x[0] == 'send']
    check('reply posts to the function with the full number and text', s and s[-1][1] == {'to': '919876543210', 'text': 'See you tomorrow at 11'}, s)
    check('toast confirms', 'Sent on WhatsApp' in pg.inner_text('#toast'))

    # ---- after 24h: template only
    pg.click('.wa-li:has-text("Old Contact")'); wait(pg, "document.querySelector('#wa-tn')")
    check('after 24 hours only the template form is offered', pg.query_selector('#wa-t') is None and 'more than 24 hours' in pg.inner_text('#main').lower())
    pg.fill('#wa-tn', 'task_reminder'); pg.fill('#wa-tp', 'Fenil, Balance sheet'); pg.click('[data-a=waSendTpl]'); time.sleep(0.6)
    s = [x for x in sent if x[0] == 'send' and x[1].get('template')]
    check('template send posts name, language and variables', s and s[-1][1] == {'to': '922222222222', 'template': 'task_reminder', 'lang': 'en', 'params': ['Fenil', 'Balance sheet']}, s)
    check('template name is remembered for next time', pg.evaluate("localStorage.getItem('gxos.wa.tpl')") == 'task_reminder')

    # ---- number without country code is flagged
    pg.evaluate("DB.contacts.c.c1.phone='9876543210'; render()")
    check('threads for a number without country code are still found by last 10 digits', 'Asha Foods' in pg.evaluate("[...document.querySelectorAll('.wa-li b')].map(x=>x.textContent)"))
    pg.evaluate("DB.contacts.c.c1.phone='+91 98765 43210'; render()")

    # ---- team members: Contacts rows, a thread, and a task reminder
    pg.evaluate("DB.team=[{n:'Aarya Kapoor',role:'Research and QA',dept:'Delivery',access:'Team Member'}]; DB.clients[0].tasks=[{id:'T1',title:'Balance sheet, review',owner:'GoXL',who:'Aarya Kapoor',due:3,status:'todo'}]; S.ct='contacts'; render()")
    check('Contacts lists the GoXL team', 'Aarya Kapoor' in pg.inner_text('#main') and 'GoXL team' in pg.inner_text('#main'))
    pg.evaluate("tmSet(0,'phone','+91 90000 11111'); tmSet(0,'wa',true); S.ct='wa'; render()")
    pg.evaluate("GXWA.state.sel='919000011111'; render()")
    check('team member with a saved number appears as a conversation', 'Aarya Kapoor' in pg.evaluate("[...document.querySelectorAll('.wa-li b')].map(x=>x.textContent)"))
    check('team number is stored in contacts', pg.evaluate("DB.contacts.t['Aarya Kapoor'].phone") == '+91 90000 11111')
    pg.click('.wa-li:has-text("Aarya Kapoor")'); wait(pg, "document.querySelector('[data-a=waRemind]')")
    pg.click('[data-a=waRemind]'); time.sleep(0.3)
    check('no window yet: reminder fills the template variables without commas inside the task', pg.evaluate("document.querySelector('#wa-tp').value").startswith('Aarya, Balance sheet - review (Asha Foods) due '), pg.evaluate("(document.querySelector('#wa-tp')||{}).value"))

    pg.evaluate("DB.team=[]; DB.users=[{id:'u1',name:'Sumit Suman',role:'Project Manager',status:'Active'},{id:'u2',name:'Old Hand',role:'Team Member',status:'Disabled'}]; S.ct='contacts'; render()")
    check('team list also comes from sign-in users (live data), skipping disabled ones', 'Sumit Suman' in pg.inner_text('#main') and 'Old Hand' not in pg.inner_text('#main'))

    # ---- Other people: a number with no sign-in
    pg.evaluate("S.ct='contacts'; render()")
    pg.click('[data-a=otAdd]'); time.sleep(0.2)
    pg.fill('#main input[placeholder=Name]', 'Ravi Driver'); pg.fill('#main input[placeholder="+91…"] >> nth=-1', '+91 91111 22222'); pg.keyboard.press('Tab'); time.sleep(0.2)
    o = pg.evaluate("DB.contacts.o")
    check('adding a person saves name and number without any sign-in', len(o) == 1 and o[0]['name'] == 'Ravi Driver' and o[0]['phone'] == '+91 91111 22222', o)
    pg.evaluate("S.ct='wa'; render()")
    check('that person shows up as a WhatsApp conversation', 'Ravi Driver' in pg.evaluate("[...document.querySelectorAll('.wa-li b')].map(x=>x.textContent)"))
    pg.click('.wa-li:has-text("Ravi Driver")'); wait(pg, "document.querySelector('#wa-tn')")
    check('no task-reminder button for people without tasks', pg.query_selector('[data-a=waRemind]') is None)
    pg.evaluate("S.ct='contacts'; render()"); pg.click('[data-a=otDel]'); time.sleep(0.2)
    check('person can be removed', pg.evaluate("DB.contacts.o.length") == 0)

    # ---- Integrations card
    pg.evaluate("go('integrations')"); wait(pg, "document.querySelector('.wa-info')", 8)
    card = pg.evaluate("[...document.querySelectorAll('#main .card h3')].find(h=>/^WhatsApp/.test(h.textContent.trim())).textContent")
    txt = pg.evaluate("document.querySelector('.wa-info').innerText")
    check('Integrations card shows Partly set up with webhook URL and missing secrets', 'Partly set up' in card and '/functions/v1/whatsapp/webhook' in txt and 'WHATSAPP_APP_SECRET' in txt and 'WHATSAPP_TOKEN' not in txt, (card, txt))
    allerrs.extend(errs)

    # ---- not installed yet (table missing)
    pg, errs = page(b, CFG, extra='window.__NO_WA=true;')
    pg.route('**/functions/v1/whatsapp/**', lambda r: r.fulfill(status=404, content_type='application/json', body='{}'))
    pg.goto(BASE); login(pg); pg.evaluate("S.ct='wa';go('communication')")
    wait(pg, "document.querySelector('#main').innerText.includes('not set up yet')", 8)
    check('missing table gives a plain "not set up yet" message, no crash', True)
    allerrs.extend(errs)

    # ---- demo mode
    pg, errs = page(b, DEMO, fake=False)
    pg.goto(BASE); pg.wait_for_selector('#nav .ni'); pg.evaluate("S.ct='wa';go('communication')")
    check('demo mode explains WhatsApp is not available', 'not available in demo' in pg.inner_text('#main'))
    pg.evaluate("go('integrations')"); time.sleep(0.5)
    check('demo Integrations card does not call the function', 'Not available in demo' in pg.evaluate("[...document.querySelectorAll('#main .card h3')].find(h=>/^WhatsApp/.test(h.textContent.trim())).textContent"))
    allerrs.extend(errs)

    print('page errors:', allerrs)
    b.close()
    sys.exit(1 if any(not r[1] for r in results) or allerrs else 0)
