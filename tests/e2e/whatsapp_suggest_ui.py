"""Suggest reply in the WhatsApp inbox: GoXL Intelligence drafts from the conversation, a person reads it and sends."""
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
    prompts = []
    pg, errs = page(b, CFG)
    def ai(route):
        hdr = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
        if route.request.method == 'OPTIONS': return route.fulfill(status=200, headers=hdr, body='')
        prompts.append(json.loads(route.request.post_data or '{}'))
        return route.fulfill(status=200, headers=hdr, content_type='application/json', body=json.dumps({'text': '"Hi Asha, thank you for the update. Does 11 am tomorrow suit you?"'}))
    pg.route('**/functions/v1/ai', ai)
    def fn(route):
        hdr = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
        if route.request.method == 'OPTIONS': return route.fulfill(status=200, headers=hdr, body='')
        return route.fulfill(status=200, headers=hdr, content_type='application/json', body=json.dumps({'ok': True, 'id': 'wamid.X', 'sending': True, 'receiving': True, 'missing': []}))
    pg.route('**/functions/v1/whatsapp/**', fn)
    pg.goto(BASE); login(pg)
    pg.evaluate("go('communication')"); pg.click('.tab[data-v=wa]'); wait(pg, "document.querySelector('.wa-li')")
    pg.click('.wa-li:has-text("Asha Foods")'); wait(pg, "document.querySelector('#wa-t')")
    check('a Suggest reply button sits beside Send', pg.locator('[data-a=waSuggest]').count() == 1)
    pg.click('[data-a=waSuggest]'); wait(pg, "document.querySelector('#wa-t') && document.querySelector('#wa-t').value.length>10")
    v = pg.input_value('#wa-t')
    check('the draft lands in the box without surrounding quotes', v == 'Hi Asha, thank you for the update. Does 11 am tomorrow suit you?', v)
    pr = prompts
    check('the prompt carries the conversation and the client, labelled by speaker', len(pr) == 1 and 'will meet tomorrow' in pr[0]['prompt'] and 'GoXL: Great, thank you' in pr[0]['prompt'] and 'Asha Foods' in pr[0]['prompt'], pr[0]['prompt'][:400] if pr else pr)
    check('the prompt forbids invented prices and dates', 'never promise' in pr[0]['prompt'])
    check('nothing was sent by suggesting', pg.evaluate("document.querySelector('#wa-th').innerText").count('Does 11 am') == 0)
    pg.fill('#wa-t', 'edited'); pg.click('[data-a=waSuggest]'); wait(pg, "document.querySelector('#wa-t').value.startsWith('Hi Asha')")
    check('suggesting again replaces the draft', len(prompts) == 2 and prompts[1].get('feature') == 'assistant')
    check('no page errors', not errs, errs)
    # AI switched off: friendly message, draft untouched
    pg.evaluate("DB.ai.features.assistant=false"); pg.fill('#wa-t', 'keep me'); pg.click('[data-a=waSuggest]'); time.sleep(0.5)
    check('with the assistant switched off the draft is left alone', pg.input_value('#wa-t') == 'keep me')
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
