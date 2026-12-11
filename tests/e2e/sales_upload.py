"""Upload a proposal or agreement and the form fills itself in (PDF, Word, photo), the company stays a lead until the contract is
signed and the advance is received, then the project code is created and the project plan can be built (the advance is kept)."""
import sys, json, os, time, io, zipfile, base64
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
LEAD = {'id': 'L-1', 'company': 'Zen Foods', 'city': 'Surat', 'founder': 'Ravi', 'stage': 'Discovery meeting', 'src': 'LinkedIn', 'owner': 'Viraj Desai', 'next': '', 'notes': ''}
seed = {'clients': [], 'client_items': [], 'org_items': [{'kind': 'lead', 'key': 'L-1', 'data': LEAD}], 'settings': [],
        'profiles': [{'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None}]}
users = {'admin@goxl.in': {'id': 'u-admin', 'password': 'correct-horse-9'}}
PROPOSAL = {'company': 'Couple Duo Pvt. Ltd.', 'founder': 'Niraj Shah', 'city': 'Surat', 'title': 'Launch plan for Couple Duo', 'valueExGst': 250000, 'dateSent': '2026-12-05',
            'advancePct': 40, 'duration': '90 days', 'summary': 'Couple Duo is a footwear brand. GoXL runs a 90 day launch plan for Rs 2,50,000 plus GST.'}
CONTRACT = {'company': 'Couple Duo', 'founder': 'Niraj Shah', 'city': 'Surat', 'contractNo': 'GoXL/2026-27/044', 'startDate': '2026-12-20', 'endDate': '2027-03-20',
            'valueExGst': 250000, 'signedOn': '2026-12-10', 'advancePct': 40, 'summary': 'Service agreement for a 90 day launch plan.'}
PLAN = {'summary': 'Couple Duo launch.', 'client': {'name': 'Couple Duo', 'founder': 'Niraj Shah', 'city': 'Surat', 'industry': 'Footwear', 'vision': 'Launch'}, 'valueExGst': 250000,
        'stages': [{'name': 'Understand', 'tag': 'Diagnose', 'endDay': 45}, {'name': 'Build', 'tag': 'Define', 'endDay': 90}], 'deliverables': [{'id': 'D1', 'name': 'Plan', 'stage': 1, 'dueDay': 40}],
        'payments': [{'milestone': 'Kickoff', 'pct': 40, 'trigger': 'On start', 'deliverableIds': []}, {'milestone': 'Final', 'pct': 60, 'trigger': 'At the end', 'deliverableIds': ['D1']}],
        'tasks': [{'title': 'Share SKU list', 'stage': 1, 'deliverableId': 'D1', 'owner': 'Client', 'type': 'upload', 'dueDay': 5}]}
results = []
def check(n, c, d=''):
    results.append((n, bool(c), d)); print(('PASS ' if c else 'FAIL ') + n + ('' if c else '  -> ' + str(d)))
def wait(pg, expr, timeout=8):
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate('() => !!(%s)' % expr): return True
        time.sleep(0.1)
    raise AssertionError('timed out waiting for: ' + expr)
def docx(text):
    xml = '<?xml version="1.0"?><w:document xmlns:w="x"><w:body>' + ''.join('<w:p><w:r><w:t>%s</w:t></w:r></w:p>' % l for l in text.split('\n')) + '</w:body></w:document>'
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<Types/>'); z.writestr('word/document.xml', xml)
    return b.getvalue()
PDF = b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
mode = {'fail': False}; calls = []

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1360, 'height': 900}).new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=CFG, content_type='application/javascript'))
    pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=FAKE, content_type='application/javascript'))
    def ai(route):
        req = route.request; h = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
        if req.method == 'OPTIONS': return route.fulfill(status=204, headers=h)
        body = json.loads(req.post_data or '{}'); calls.append(body)
        if mode['fail']: return route.fulfill(status=502, headers={**h, 'content-type': 'application/json'}, body=json.dumps({'error': 'upstream', 'message': 'Claude request failed'}))
        pr = body.get('prompt', '')
        out = PLAN if pr.startswith('You turn a') else CONTRACT if 'service agreement' in pr else PROPOSAL
        route.fulfill(status=200, headers={**h, 'content-type': 'application/json'}, body=json.dumps({'json': out, 'text': ''}))
    pg.route('**/functions/v1/ai', ai)
    pg.add_init_script('window.__FAKE_SEED=%s;window.__FAKE_USERS=%s;' % (json.dumps(seed), json.dumps(users)))
    pg.add_init_script("localStorage.setItem('gxos.tour.v1.u-admin','1')")
    pg.goto(BASE); pg.wait_for_selector('#auth.on'); pg.fill('#ae', 'admin@goxl.in'); pg.fill('#ap', 'correct-horse-9'); pg.click('#af button[type=submit]'); pg.wait_for_selector('#nav .ni', timeout=8000)
    def go(page): pg.evaluate("p=>{S.page=p;render()}", page); time.sleep(0.2)
    def toast(): return pg.inner_text('#toast') if pg.query_selector('#toast') else ''
    def say(): return pg.inner_text('#xs')

    # ---- proposal: PDF ----
    go('proposals'); pg.click('[data-a=propNew][data-v=upload]'); pg.wait_for_selector('#pf')
    check('proposal form has an upload block', pg.locator('#pf').count() == 1 and 'Upload the proposal' in pg.inner_text('#md'))
    pg.set_input_files('#pf', files=[{'name': 'Couple_Duo_Proposal.pdf', 'mimeType': 'application/pdf', 'buffer': PDF}])
    wait(pg, "document.querySelector('#xs').innerText.includes('Filled in')")
    c = calls[-1]
    check('the PDF itself is sent, with a proposal prompt', len(c.get('documents') or []) == 1 and base64.b64decode(c['documents'][0]['data']).startswith(b'%PDF') and 'consulting proposal' in c['prompt'] and c.get('feature') == 'extract', c.get('feature'))
    check('details are filled in from the document', pg.input_value('#pn') == 'Launch plan for Couple Duo' and pg.input_value('#pv') == '250000' and pg.input_value('#pd') == '2026-12-05' and pg.input_value('#padv') == '40', (pg.input_value('#pn'), pg.input_value('#pv'), pg.input_value('#pd'), pg.input_value('#padv')))
    check('notes carry the summary and the file name is set', 'footwear brand' in pg.input_value('#pnt') and pg.input_value('#pfn') == 'Couple_Duo_Proposal.pdf')
    check('a visible summary card is shown on the proposal upload', pg.is_visible('#xsum') and 'footwear brand' in pg.inner_text('#xsum') and 'proposal' in pg.inner_text('#xsum'))
    check('an unknown company becomes a new lead choice', pg.input_value('#pl') == 'N:Couple Duo Pvt. Ltd.' and 'Check each one' in say(), pg.input_value('#pl'))
    check('nothing is saved until Save is pressed', pg.evaluate("DB.proposals.length") == 0 and pg.evaluate("DB.leads.length") == 1)
    pg.select_option('#ps', 'Sent'); pg.click('[data-a=propSave]'); time.sleep(0.4)
    nl = pg.evaluate("DB.leads.find(l=>l.company==='Couple Duo Pvt. Ltd.')"); pr = pg.evaluate("DB.proposals[0]")
    check('saving creates the lead (no client) and links the proposal', nl and not nl.get('cid') and nl['founder'] == 'Niraj Shah' and nl['city'] == 'Surat' and pr['lead'] == nl['id'] and not pr.get('cid') and pg.evaluate("DB.clients.length") == 0, (nl, pr))
    check('lead moved to Proposal sent', nl['stage'] == 'Proposal sent', nl['stage'])
    check('the file is kept in the sales folder (no client folder yet)', str(pr.get('path', '')).startswith('_sales/') and pr['file'] == 'Couple_Duo_Proposal.pdf' and pr['advPct'] == 40, pr)
    # ---- proposal: Word, matches an existing lead ----
    pg.click('[data-a=propNew] >> nth=0'); pg.wait_for_selector('#pf'); n = len(calls)
    PROPOSAL_ZEN = dict(PROPOSAL, company='Zen Foods', title='Plan for Zen Foods'); saved = dict(PROPOSAL)
    PROPOSAL.update(PROPOSAL_ZEN)
    pg.set_input_files('#pf', files=[{'name': 'Zen.docx', 'mimeType': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'buffer': docx('Proposal for Zen Foods\nFee: Rs 2,50,000 plus GST')}])
    wait(pg, "document.querySelector('#xs').innerText.includes('Filled in')")
    c = calls[-1]
    check('a Word file is read in the browser and sent as text (no document)', len(calls) == n + 1 and not c.get('documents') and 'Fee: Rs 2,50,000 plus GST' in c['prompt'] and 'Proposal for Zen Foods' in c['prompt'], c['prompt'][-160:])
    check('a company already in CRM is matched to its lead', pg.input_value('#pl') == 'L:L-1', pg.input_value('#pl'))
    pg.click('[data-a=closeM]')
    # ---- photo, unsupported type, failure ----
    pg.click('[data-a=propNew] >> nth=0'); pg.wait_for_selector('#pf'); n = len(calls)
    pg.set_input_files('#pf', files=[{'name': 'scan.png', 'mimeType': 'image/png', 'buffer': PNG}]); wait(pg, "document.querySelector('#xs').innerText.includes('Filled in')")
    check('a photo is sent as an image', len(calls) == n + 1 and len(calls[-1].get('images') or []) == 1 and calls[-1]['images'][0]['media_type'] == 'image/jpeg')
    n = len(calls); pg.set_input_files('#pf', files=[{'name': 'rates.dwg', 'mimeType': 'application/octet-stream', 'buffer': b'AC1015'}]); wait(pg, "document.querySelector('#xs').innerText.includes('cannot be read')")
    check('an unreadable type is attached but not sent to the AI', len(calls) == n and 'still attached' in say())
    n = len(calls); pg.set_input_files('#pf', files=[{'name': 'big.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF' + b'0' * (6 * 1024 * 1024 + 10)}]); wait(pg, "document.querySelector('#xs').innerText.includes('over 6 MB')")
    check('a PDF over 6 MB is not sent', len(calls) == n)
    mode['fail'] = True; pg.set_input_files('#pf', files=[{'name': 'ok.pdf', 'mimeType': 'application/pdf', 'buffer': PDF}]); wait(pg, "document.querySelector('#xs').className.includes('od')")
    check('when reading fails the form stays usable and says so', 'enter the details by hand' in say() and pg.is_visible('#pn'), say())
    mode['fail'] = False; pg.click('[data-a=closeM]')

    # ---- contract: from the lead, upload fills in, signed date marks it Signed ----
    pg.evaluate("ACT.openLead('%s')" % nl['id']); pg.wait_for_selector('[data-a=leadContract]')
    check('lead shows its steps and a Create project code button', 'Contract signed' in pg.inner_text('#md') and 'Project code' in pg.inner_text('#md') and pg.locator('[data-a=convertLead]').count() == 1)
    pg.click('[data-a=leadContract]'); pg.wait_for_selector('#kf2')
    check('contract form is prefilled from the lead and proposal', pg.input_value('#kn') == 'Couple Duo Pvt. Ltd.' and pg.input_value('#kv') == '250000' and pg.input_value('#kadvp') == '40' and pg.input_value('#kst') == 'Draft', (pg.input_value('#kn'), pg.input_value('#kv'), pg.input_value('#kadvp'), pg.input_value('#kst')))
    pg.set_input_files('#kf2', files=[{'name': 'Agreement_044.pdf', 'mimeType': 'application/pdf', 'buffer': PDF}]); wait(pg, "document.querySelector('#xs').innerText.includes('Filled in')")
    check('agreement prompt is used and number, dates, value, advance % are filled', 'service agreement' in calls[-1]['prompt'] and pg.input_value('#kno') == 'GoXL/2026-27/044' and pg.input_value('#ks') == '2026-12-20' and pg.input_value('#ke') == '2027-03-20' and pg.input_value('#kadvp') == '40')
    check('the agreement shows a summary card and fills its Summary field', pg.is_visible('#xsum') and 'agreement' in pg.inner_text('#xsum') and '90 day launch plan' in pg.input_value('#ksum'))
    check('a signing date in the document sets the status to Signed (and says to check it)', pg.input_value('#kst') == 'Signed' and 'check this' in say())
    check('the lead link is kept (not turned into a new company)', pg.input_value('#klead') == nl['id'] and pg.input_value('#kc') == '')
    pg.click('[data-a=saveContract]'); time.sleep(0.4)
    k = pg.evaluate("DB.contracts[0]")
    check('contract saved against the lead, signed, with no client or project code', k['lead'] == nl['id'] and not k.get('cid') and k['status'] == 'Signed' and pg.evaluate("DB.clients.length") == 0 and str(k.get('path', '')).startswith('_sales/'), k)
    check('the contract record keeps the summary', '90 day launch plan' in (k.get('summary') or ''))
    check('Contracts page says it is waiting for the advance', 'Awaiting advance' in pg.inner_text('#main') and 'no project code yet' in pg.inner_text('#main'))
    check('lead moved to Contract signed', pg.evaluate("DB.leads.find(l=>l.id==='%s').stage" % nl['id']) == 'Contract signed')
    pg.evaluate("ACT.convertLead('%s')" % nl['id']); time.sleep(0.2)
    check('still no project code without the advance', pg.evaluate("DB.clients.length") == 0 and 'advance' in toast())
    # ---- advance received -> project code ----
    pg.click('tr[data-a=contOpen]'); pg.wait_for_selector('#kadva'); pg.fill('#kadva', '118000'); pg.fill('#kadvd', '2026-12-12'); pg.fill('#kadvr', 'UTR-5521'); pg.click('[data-a=saveContract]'); time.sleep(0.3)
    pg.evaluate("ACT.openLead('%s')" % nl['id']); pg.wait_for_selector('[data-a=convertLead]'); pg.click('[data-a=convertLead]'); time.sleep(0.5)
    cl = pg.evaluate("DB.clients[0]")
    check('project code is created from the lead once signed and the advance is in', cl and cl['code'] == 'GXL-C-0001' and cl['name'] == 'Couple Duo Pvt. Ltd.' and cl['contractNo'] == 'GoXL/2026-27/044' and cl['value'] == 250000, cl)
    check('advance is a paid invoice (118000 incl. GST = 100000 + 18%)', abs(cl['invoices'][0]['base'] - 100000) < 0.01 and cl['invoices'][0]['paid'] == 118000 and cl['invoices'][0]['paidOn'] == '2026-12-12')
    check('lead, proposal and contract all point at the client', pg.evaluate("DB.leads.find(l=>l.id==='%s').cid" % nl['id']) == cl['id'] and pg.evaluate("DB.proposals[0].cid") == cl['id'] and pg.evaluate("DB.contracts[0].cid") == cl['id'])
    check('the lead files appear in the client documents', sorted(d['kind'] for d in cl['docs']) == ['Contract', 'Proposal'] and all(d['path'].startswith('_sales/') and d['shared'] is False for d in cl['docs']), cl['docs'])
    check('a lead page now shows the project code step done', (pg.evaluate("ACT.openLead('%s')" % nl['id']) or True) and 'GXL-C-0001' in pg.inner_text('#md')); pg.click('#md [data-a=closeM]')
    # ---- build the project plan keeps the advance ----
    pg.evaluate("ACT.intakeK('%s')" % cl['id']); wait(pg, "document.querySelector('#intt')")
    check('plan dialog offers both ways, with Fetch from the contract selected', 'Build a new plan' in pg.inner_text('#md') and 'Fetch from the contract' in pg.inner_text('#md') and pg.evaluate("INT.src") == 'contract')
    check('the saved contract of this client is offered', 'GoXL/2026-27/044' in pg.inner_text('#md') and 'Signed contract file' in pg.inner_text('#md'))
    pg.fill('#intt', 'Service agreement for Couple Duo. ' * 10); pg.click('[data-a=intExtract]'); wait(pg, "document.querySelector('[data-a=intBack]')")
    check('contract mode asks Claude to read a signed service agreement', 'signed service agreement' in calls[-1]['prompt'] and 'Service agreement for Couple Duo' in calls[-1]['prompt'], calls[-1]['prompt'][:120])
    pg.click('[data-a=intBack]'); pg.evaluate("ACT.intSrc('proposal')"); wait(pg, "document.querySelector('#intt')")
    check('switching back keeps the typed text and shows the proposal wording', 'Service agreement for Couple Duo' in pg.input_value('#intt') and 'Final proposal file' in pg.inner_text('#md') and pg.evaluate("INT.src") == 'proposal')
    pg.evaluate("ACT.intSrc('contract')"); pg.evaluate("ACT.intSrc('proposal')")
    xl = io.BytesIO()
    with zipfile.ZipFile(xl, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<Types/>')
        z.writestr('xl/sharedStrings.xml', '<sst><si><t>Stage</t></si><si><t>Launch &amp; test</t></si></sst>')
        z.writestr('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Days</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2"><v>45</v></c></row></sheetData></worksheet>')
    pg.set_input_files('#intf', files=[{'name': 'Plan.xlsx', 'mimeType': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'buffer': xl.getvalue()}]); time.sleep(0.3)
    check('an Excel file is accepted in the plan dialog', 'Claude will read this file: Plan.xlsx' in pg.inner_text('#intfs'))
    pg.fill('#intt', ''); n0 = len(calls); pg.click('[data-a=intExtract]'); wait(pg, "document.querySelector('[data-a=intBack]')")
    pr = calls[-1]['prompt']
    check('the Excel sheet text reaches Claude, cells in the right columns', len(calls) == n0 + 1 and 'Stage\t\tDays' in pr and 'Launch & test\t\t45' in pr, pr[-200:])
    pg.click('[data-a=intBack]'); wait(pg, "document.querySelector('#intf')")
    pg.set_input_files('#intf', files=[{'name': 'old.xls', 'mimeType': 'application/vnd.ms-excel', 'buffer': b'\xd0\xcf\x11\xe0'}]); time.sleep(0.2); pg.fill('#intt', ''); pg.click('[data-a=intExtract]'); time.sleep(0.4)
    check('an old .xls asks for a newer format instead of failing silently', '.xlsx' in pg.inner_text('#md') and 'Review the plan' not in pg.inner_text('#md').split('1. Upload')[0])
    pg.set_input_files('#intf', files=[]); pg.fill('#intt', 'Service agreement for Couple Duo. ' * 10)
    pg.evaluate("ACT.intake('%s')" % cl['id']); wait(pg, "document.querySelector('#intt')")
    check('Build project plan lists the client with a project code', cl['name'] in pg.inner_text('#intc'))
    pg.fill('#intt', 'Launch plan for Couple Duo. ' * 10); pg.click('[data-a=intExtract]'); wait(pg, "document.body.innerText.includes('Review the plan')"); pg.click('[data-a=intGo]'); time.sleep(0.5)
    cl2 = pg.evaluate("DB.clients[0]")
    check('the plan keeps the advance on the first milestone', len(cl2['invoices']) == 2 and cl2['invoices'][0]['paid'] == 118000 and cl2['invoices'][0]['ref'] == 'UTR-5521' and cl2['invoices'][1]['paid'] == 0, cl2['invoices'])
    check('the existing proposal is reused, not duplicated', pg.evaluate("DB.proposals.length") == 1 and pg.evaluate("DB.proposals[0].imported") is True and pg.evaluate("DB.proposals[0].status") == 'Accepted')
    check('no extra client was created by the plan', pg.evaluate("DB.clients.length") == 1)
    # ---- no client without code: Build project plan with nobody eligible ----
    pg.evaluate("ACT.intake('')"); time.sleep(0.2)
    check('with no client waiting for a plan it explains the rule', 'after the contract is signed and the advance is received' in pg.inner_text('#md'))
    pg.click('#md [data-a=closeM]')
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
