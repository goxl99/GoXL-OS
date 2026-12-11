"""Proposal intake: Claude reads the chosen PDF directly (no pasting), shows a summary, and falls back to pasted text."""
import sys, json, os, time, base64
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
seed = {'clients': [{'id': 'cNew', 'code': 'GXL-C-0001', 'name': 'Couple Duo', 'status': 'Onboarding', 'data': {'id': 'cNew', 'code': 'GXL-C-0001', 'name': 'Couple Duo', 'status': 'Onboarding', 'founder': 'Niraj', 'city': 'Surat', 'pm': 'Viraj Desai', 'start': '2026-12-14', 'value': 0, 'vision': '', 'stages': [], 'deliverables': [], 'weeks': {}, 'deleted': [], 'rnote': ''}}], 'client_items': [], 'org_items': [], 'settings': [], 'profiles': [{'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None}]}
users = {'admin@goxl.in': {'id': 'u-admin', 'password': 'correct-horse-9'}}
PLAN = {'summary': 'Couple Duo is a new footwear brand. GoXL runs a 90 day plan for Rs 2,00,000 plus GST. The client must share SKU list and supplier quotes.',
        'client': {'name': 'Couple Duo', 'founder': 'Niraj', 'city': 'Surat', 'industry': 'Footwear', 'vision': 'Launch'}, 'valueExGst': 200000,
        'stages': [{'name': 'Understand', 'tag': 'Diagnose', 'endDay': 45}, {'name': 'Build', 'tag': 'Define', 'endDay': 90}],
        'deliverables': [{'id': 'D1', 'name': 'Plan', 'stage': 1, 'dueDay': 40}], 'payments': [{'milestone': 'Kickoff', 'pct': 100, 'trigger': 'On start', 'deliverableIds': []}],
        'tasks': [{'title': 'Share SKU list', 'stage': 1, 'deliverableId': 'D1', 'owner': 'Client', 'type': 'upload', 'dueDay': 5}]}
results = []
def check(n, c, d=''):
    results.append((n, bool(c), d)); print(('PASS ' if c else 'FAIL ') + n + ('' if c else '  -> ' + str(d)))
def wait(pg, expr, timeout=6):
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate('() => !!(%s)' % expr): return True
        time.sleep(0.1)
    raise AssertionError('timed out waiting for: ' + expr)
PDF = b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}); pg = ctx.new_page(); errs = []; calls = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=CFG, content_type='application/javascript'))
    pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=FAKE, content_type='application/javascript'))
    def ai(route):
        req = route.request
        if req.method == 'OPTIONS': return route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        calls.append(json.loads(req.post_data or '{}'))
        route.fulfill(status=200, headers={'access-control-allow-origin': '*', 'content-type': 'application/json'}, body=json.dumps({'json': PLAN, 'text': ''}))
    pg.route('**/functions/v1/ai', ai)
    pg.add_init_script('window.__FAKE_SEED=%s;window.__FAKE_USERS=%s;' % (json.dumps(seed), json.dumps(users)))
    pg.add_init_script("localStorage.setItem('gxos.tour.v1.u-admin','1')")
    pg.goto(BASE); pg.wait_for_selector('#auth.on'); pg.fill('#ae', 'admin@goxl.in'); pg.fill('#ap', 'correct-horse-9'); pg.click('#af button[type=submit]'); pg.wait_for_selector('#nav .ni', timeout=8000)
    pg.evaluate("ACT.intake('cNew')"); wait(pg, "document.querySelector('#intf')")
    check('no file and no text asks for a PDF or text', (pg.click('button:has-text("Draft the plan with Claude")') or True) and 'Choose the proposal PDF' in pg.inner_text('#md'))
    pg.set_input_files('#intf', files=[{'name': 'Couple_Duo.pdf', 'mimeType': 'application/pdf', 'buffer': PDF}])
    wait(pg, "document.querySelector('#intfs').innerText.includes('Claude will read this PDF')")
    check('choosing a PDF says Claude will read it', 'Couple_Duo.pdf' in pg.inner_text('#intfs'))
    pg.click('button:has-text("Draft the plan with Claude")'); wait(pg, "document.body.innerText.includes('Summary of the proposal')", 8)
    c = calls[-1] if calls else {}
    docs = c.get('documents') or []
    check('the PDF itself is sent to the AI function', len(docs) == 1 and docs[0]['media_type'] == 'application/pdf' and base64.b64decode(docs[0]['data']).startswith(b'%PDF'), str(docs)[:120])
    check('room for a full plan (max_tokens raised)', c.get('max_tokens') == 8000, c.get('max_tokens'))
    check('prompt asks for a summary', '"summary"' in c.get('prompt', ''))
    check('summary shown on the review step', 'Couple Duo is a new footwear brand' in pg.inner_text('#md'))
    check('plan fields filled in', pg.input_value('[data-v="plan.client.name"]') == 'Couple Duo' and pg.locator('[data-v="plan.tasks.0.title"]').input_value() == 'Share SKU list')
    # paste-only path
    pg.evaluate("ACT.intake('cNew')"); wait(pg, "document.querySelector('#intt')")
    pg.fill('#intt', 'Growth plan for Couple Duo. ' * 10); n = len(calls)
    pg.click('button:has-text("Draft the plan with Claude")'); wait(pg, "document.body.innerText.includes('Summary of the proposal')", 8)
    check('pasted text still works and sends no PDF', len(calls) == n + 1 and not calls[-1].get('documents') and 'Couple Duo' in calls[-1]['prompt'])
    # Word file, no text
    pg.evaluate("ACT.intake('cNew')"); wait(pg, "document.querySelector('#intf')")
    pg.set_input_files('#intf', files=[{'name': 'proposal.docx', 'mimeType': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'buffer': b'PK\x03\x04'}])
    time.sleep(0.2); n = len(calls)
    check('Word file shows the paste hint', 'paste its text' in pg.inner_text('#intfs'))
    pg.click('button:has-text("Draft the plan with Claude")'); time.sleep(0.3)
    check('Word file with no text is refused without calling the AI', len(calls) == n and 'paste the proposal text' in pg.inner_text('#md'))
    # oversize PDF
    pg.evaluate("ACT.intake('cNew')"); wait(pg, "document.querySelector('#intf')")
    pg.set_input_files('#intf', files=[{'name': 'big.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF' + b'0' * (6 * 1024 * 1024 + 10)}])
    time.sleep(0.5)
    check('a PDF over 6 MB is refused with a clear message', 'over 6 MB' in pg.inner_text('#md'))
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
