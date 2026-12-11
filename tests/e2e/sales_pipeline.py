"""Leads, proposals and contracts: add, edit, status flow, lead sync, contract from proposal, mark signed, printable agreement,
delete, duplicate/invalid input, deleted-client safety, persistence to Supabase rows, view-only role, demo mode."""
import sys, json, os, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
def profiles(lvl):
    return [{'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None},
            {'id': 'u-view', 'email': 'view@goxl.in', 'name': 'Aarya Kapoor', 'role': 'External Collaborator', 'status': 'Active', 'access': {'proposals': lvl, 'contracts': lvl, 'crm': lvl}, 'client_id': None}]
def seed(lvl='edit'):
    return {'clients': [], 'client_items': [], 'org_items': [{'kind': 'lead', 'key': 'L-1', 'data': {'id': 'L-1', 'company': 'Zen Foods', 'city': 'Surat', 'founder': 'Ravi', 'stage': 'Discovery meeting', 'src': 'LinkedIn', 'owner': 'Viraj Desai', 'next': '', 'notes': ''}}],
            'settings': [], 'profiles': profiles(lvl)}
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
def go(pg, p): pg.evaluate("p=>{S.page=p;render()}", p); time.sleep(0.2)
def rows(pg, kind): return pg.evaluate("k=>window.__fake.tables.org_items.filter(r=>r.kind===k).map(r=>r.data)", kind)
def flush(pg): pg.evaluate("GXStore.flush()"); time.sleep(0.4)
def toast(pg): return pg.inner_text('#toast') if pg.query_selector('#toast') else ''
def lead(pg, id): return pg.evaluate("id=>DB.leads.find(l=>l.id===id)", id)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    # ---------------- Supabase mode, Super Admin ----------------
    pg, errs = page(b, CFG, seed()); pg.goto(BASE); login(pg)
    go(pg, 'proposals')
    check('Proposals page has New proposal and Upload buttons', pg.locator('[data-a=propNew]').count() == 2 and pg.locator('[data-a=intake]').count() == 1)
    check('empty Proposals page explains itself', 'No proposals yet' in pg.inner_text('#main'))
    pg.click('[data-a=propNew]'); pg.wait_for_selector('#pn')
    pg.click('[data-a=propSave]'); check('a proposal needs a name', 'Enter a proposal name' in toast(pg))
    pg.fill('#pn', 'Growth plan for Zen Foods'); pg.select_option('#pl', 'L:L-1'); pg.fill('#pv', '-5')
    pg.click('[data-a=propSave]'); check('a negative value is refused', 'number' in toast(pg) and pg.is_visible('#pn'))
    pg.fill('#pv', '250000'); pg.select_option('#ps', 'Sent')
    pg.click('[data-a=propSave]'); time.sleep(0.3)
    check('proposal appears in the list as Sent with its value', 'Growth plan for Zen Foods' in pg.inner_text('#main') and '2,50,000' in pg.inner_text('#main') and 'Sent' in pg.inner_text('#main'))
    check('lead moved forward to Proposal sent', lead(pg, 'L-1')['stage'] == 'Proposal sent', lead(pg, 'L-1')['stage'])
    pr = pg.evaluate("DB.proposals[0]")
    check('sent date defaulted to today', pr['sent'] and len(pr['sent']) == 10, pr)
    # moving to Negotiating then back to Sent must not move the lead backwards
    pg.click('tr[data-a=propOpen]'); pg.wait_for_selector('#ps'); pg.select_option('#ps', 'Negotiating'); pg.click('[data-a=propSave]'); time.sleep(0.2)
    check('Negotiating moves lead to Negotiation', lead(pg, 'L-1')['stage'] == 'Negotiation', lead(pg, 'L-1')['stage'])
    pg.click('tr[data-a=propOpen]'); pg.wait_for_selector('#ps'); pg.select_option('#ps', 'Sent'); pg.click('[data-a=propSave]'); time.sleep(0.2)
    check('lead never moves backwards', lead(pg, 'L-1')['stage'] == 'Negotiation', lead(pg, 'L-1')['stage'])
    flush(pg); rr = rows(pg, 'proposal')
    check('proposal row is stored in Supabase', len(rr) == 1 and rr[0]['name'] == 'Growth plan for Zen Foods' and rr[0]['value'] == 250000, rr)
    # accept, then contract from proposal for a lead with no client yet -> new client
    pg.click('tr[data-a=propOpen]'); pg.wait_for_selector('#ps'); pg.select_option('#ps', 'Accepted'); pg.click('[data-a=propSave]'); time.sleep(0.2)
    pg.click('tr[data-a=propOpen]'); pg.wait_for_selector('[data-a=propContract]'); pg.click('[data-a=propContract]'); pg.wait_for_selector('#kno')
    check('contract form is prefilled from the proposal', pg.input_value('#kn') == 'Zen Foods' and pg.input_value('#kv') == '250000' and pg.input_value('#kno').startswith('GoXL/'), (pg.input_value('#kn'), pg.input_value('#kv'), pg.input_value('#kno')))
    pg.fill('#ks', '2026-12-15'); pg.fill('#ke', '2026-12-01'); pg.click('[data-a=saveContract]')
    check('end before start is refused', 'end date after' in toast(pg) and pg.is_visible('#kno'))
    pg.fill('#ke', '2027-06-15'); pg.select_option('#kst', 'Sent'); pg.click('[data-a=saveContract]'); time.sleep(0.3)
    check('contract saved and listed', 'Zen Foods' in pg.inner_text('#main') and 'GoXL/2026-27/001' in pg.inner_text('#main'), pg.inner_text('#main')[:400])
    check('no client and no project code yet: the company is still a lead', pg.evaluate("DB.clients.length") == 0 and pg.evaluate("DB.contracts[0].lead") == 'L-1' and not pg.evaluate("DB.contracts[0].cid"))
    check('Contracts page shows it against the lead', 'Lead: Zen Foods' in pg.inner_text('#main') and 'no project code yet' in pg.inner_text('#main'))
    check('lead moved to Contract sent', lead(pg, 'L-1')['stage'] == 'Contract sent', lead(pg, 'L-1')['stage'])
    # open, mark signed
    pg.click('tr[data-a=contOpen]'); pg.wait_for_selector('[data-a=contSign]'); pg.click('[data-a=contSign]'); time.sleep(0.2)
    k = pg.evaluate("DB.contracts[0]")
    check('mark as signed sets status, signed date and lead stage', k['status'] == 'Signed' and k['signedOn'] and lead(pg, 'L-1')['stage'] == 'Contract signed', (k, lead(pg, 'L-1')['stage']))
    check('Contracts KPI row counts the signed one', 'Signed 1' in pg.inner_text('#main') and '2,50,000' in pg.inner_text('#main'))
    check('signed contract is waiting for the advance', 'awaiting advance' in pg.inner_text('#main') and pg.evaluate("DB.clients.length") == 0)
    # the project code needs the advance: refused from the lead, no button on the contract
    pg.evaluate("ACT.convertLead('L-1')"); time.sleep(0.2)
    check('project code refused before the advance is recorded', 'No project code yet' in toast(pg) and 'advance' in toast(pg) and pg.evaluate("DB.clients.length") == 0, toast(pg))
    pg.click('tr[data-a=contOpen]'); pg.wait_for_selector('#kadva')
    check('no Create project code button before the advance', pg.locator('[data-a=contActivate]').count() == 0)
    pg.fill('#kadva', '295000'); pg.click('[data-a=saveContract]'); check('advance amount needs a date', 'date the advance' in toast(pg) and pg.is_visible('#kadva'))
    pg.fill('#kadvd', '2026-12-12'); pg.fill('#kadvr', 'UTR-778'); pg.fill('#kadvp', '100'); pg.fill('#kv', '250000'); pg.click('[data-a=saveContract]'); time.sleep(0.3)
    check('with the advance recorded the contract is ready for a project code', 'ready for project code' in pg.inner_text('#main') and pg.evaluate("DB.clients.length") == 0)
    pg.click('tr[data-a=contOpen]'); pg.wait_for_selector('[data-a=contActivate]'); pg.click('[data-a=contActivate]'); time.sleep(0.4)
    cl = pg.evaluate("DB.clients[0]")
    check('project code issued: a client with the next code, linked to the lead and contract', cl and cl['code'] == 'GXL-C-0001' and cl['name'] == 'Zen Foods' and pg.evaluate("DB.contracts[0].cid") == cl['id'] and lead(pg, 'L-1')['cid'] == cl['id'], cl)
    check('lead moved to Client onboarding', lead(pg, 'L-1')['stage'] == 'Client onboarding', lead(pg, 'L-1')['stage'])
    check('the advance is recorded as a paid invoice', cl['invoices'][0]['paid'] == 295000 and cl['invoices'][0]['ref'] == 'UTR-778' and cl['invoices'][0]['advance'] is True, cl['invoices'])
    check('the proposal now belongs to the client', pg.evaluate("DB.proposals[0].cid") == cl['id'])
    go(pg, 'contracts')
    # duplicate number refused; edit works
    pg.click('[data-a=addContract]'); pg.wait_for_selector('#kno'); pg.select_option('#kc', pg.evaluate("DB.clients[0].id")); pg.fill('#kno', 'GoXL/2026-27/001'); pg.fill('#ke', '2027-01-01')
    pg.click('[data-a=saveContract]'); check('duplicate contract number is refused', 'already used' in toast(pg) and pg.is_visible('#kno'))
    pg.click('[data-a=closeM]')
    pg.click('tr[data-a=contOpen]'); pg.wait_for_selector('#kv'); pg.fill('#kv', '275000'); pg.fill('#kver', 'v2'); pg.click('[data-a=saveContract]'); time.sleep(0.2)
    check('editing a contract keeps one record and updates it', pg.evaluate("DB.contracts.length") == 1 and pg.evaluate("DB.contracts[0].value") == 275000 and pg.evaluate("DB.contracts[0].version") == 'v2')
    # printable agreement renders without error
    pg.evaluate("void (window.print=function(){window.__printed=document.getElementById('pr').innerText})")
    pg.click('tr[data-a=contOpen]'); pg.wait_for_selector('[data-a=contAgreement]'); pg.click('[data-a=contAgreement]'); time.sleep(0.2)
    printed = pg.evaluate("window.__printed||''")
    check('printable agreement has parties, term, fees and signatures', all(s in printed for s in ['SERVICE AGREEMENT', 'Zen Foods', 'Term', 'Fees and payment', '2,75,000', 'Governing law']), printed[:300])
    pg.click('#md [data-a=closeM]')
    flush(pg); kr = rows(pg, 'contract')
    check('contract row is stored in Supabase', len(kr) == 1 and kr[0]['status'] == 'Signed' and kr[0]['version'] == 'v2', kr)
    # contracts page survives a missing client (used to crash the whole page)
    pg.evaluate("DB.contracts.push({id:'K-9',cid:'gone',no:'GoXL/2026-27/009',status:'Draft',start:'2026-12-01',end:''}); render()")
    check('Contracts page still renders when a contract has no client or end date', 'Client removed' in pg.inner_text('#main') and 'problem' not in pg.inner_text('#main'))
    pg.evaluate("DB.contracts=DB.contracts.filter(k=>k.id!=='K-9'); render()")
    # delete contract
    pg.click('tr[data-a=contOpen]'); pg.wait_for_selector('[data-a=contDel]'); pg.click('[data-a=contDel]'); pg.click('[data-a=contDelGo]'); time.sleep(0.3)
    check('contract can be deleted and client keeps existing', pg.evaluate("DB.contracts.length") == 0 and pg.evaluate("DB.clients.length") == 1 and 'No contracts yet' in pg.inner_text('#main'))
    flush(pg); check('deleted contract is removed from Supabase', len(rows(pg, 'contract')) == 0)
    # proposal delete
    go(pg, 'proposals'); pg.click('tr[data-a=propOpen]'); pg.wait_for_selector('[data-a=propDel]'); pg.click('[data-a=propDel]'); pg.click('[data-a=propDelGo]'); time.sleep(0.3)
    check('proposal can be deleted', pg.evaluate("DB.proposals.length") == 0)
    # Rejected sends the lead to Lost
    go(pg, 'crm'); pg.click('[data-a=newLead]'); pg.wait_for_selector('#lc'); pg.fill('#lc', 'Moon Textiles'); pg.click('[data-a=saveLead]'); time.sleep(0.2)
    nl = pg.evaluate("DB.leads[0]")
    check('new lead gets a unique id, an owner and a follow-up date 3 days out', nl['id'] != 'L-1' and nl['owner'] and len(nl['next']) == 10 and nl['next'] > pg.evaluate("TODAY_ISO"), nl)
    pg.evaluate("ACT.openLead('%s')" % nl['id']); pg.wait_for_selector('[data-a=leadProposal]'); pg.click('[data-a=leadProposal]'); pg.wait_for_selector('#pn')
    check('Create proposal from a lead prefills name and link', pg.input_value('#pn') == 'Proposal for Moon Textiles' and pg.input_value('#pl') == 'L:' + nl['id'])
    pg.select_option('#ps', 'Rejected'); pg.click('[data-a=propSave]'); time.sleep(0.2)
    check('Rejected proposal moves the lead to Lost / On hold', lead(pg, nl['id'])['stage'] == 'Lost / On hold', lead(pg, nl['id'])['stage'])
    # lead edit / convert twice / delete
    pg.evaluate("ACT.openLead('%s')" % nl['id']); pg.wait_for_selector('#lc'); pg.fill('#lci', 'Ahmedabad'); pg.select_option('#ls', 'Contacted'); pg.click('[data-a=saveLeadStage]'); time.sleep(0.2)
    check('lead can be edited in full', lead(pg, nl['id'])['city'] == 'Ahmedabad' and lead(pg, nl['id'])['stage'] == 'Contacted')
    pg.evaluate("ACT.convertLead('%s')" % nl['id']); time.sleep(0.2)
    check('a lead without a signed contract and advance cannot become a client', pg.evaluate("DB.clients.filter(c=>c.name==='Moon Textiles').length") == 0 and 'No project code yet' in toast(pg), toast(pg))
    codes = pg.evaluate("DB.clients.map(c=>c.code)")
    check('client codes are unique', len(set(codes)) == len(codes), codes)
    pg.evaluate("DB.clients=DB.clients.filter(c=>c.name!=='Moon Textiles'); render()")   # a delete must not cause a duplicate code next time
    pg.evaluate("ACT.openLead('L-1')"); pg.wait_for_selector('[data-a=delLead]'); pg.click('[data-a=delLead]'); pg.click('[data-a=delLeadGo]'); time.sleep(0.2)
    check('lead can be deleted', pg.evaluate("DB.leads.filter(l=>l.id==='L-1').length") == 0)
    check('no page errors (admin)', not errs, errs)

    # ---------------- view-only role ----------------
    pg2, errs2 = page(b, CFG, {**seed('view'), 'org_items': seed('view')['org_items'] + [{'kind': 'proposal', 'key': 'P-1', 'data': {'id': 'P-1', 'name': 'Existing', 'value': 1000, 'status': 'Sent', 'sent': '2026-12-01', 'file': ''}}]}); pg2.goto(BASE); login(pg2, 'view@goxl.in')
    go(pg2, 'proposals')
    check('view-only: no New proposal / Upload buttons', pg2.locator('[data-a=propNew]').count() == 0 and pg2.locator('[data-a=intake]').count() == 0)
    pg2.click('tr[data-a=propOpen]'); pg2.wait_for_selector('#pn')
    check('view-only: proposal opens read-only with no Save/Delete', pg2.locator('#pn[disabled]').count() == 1 and pg2.locator('[data-a=propSave]').count() == 0 and pg2.locator('[data-a=propDel]').count() == 0)
    pg2.evaluate("ACT.propSave('P-1')"); check('view-only: save action is refused', 'view this page' in toast(pg2))
    go(pg2, 'contracts'); check('view-only: no Add contract button', pg2.locator('[data-a=addContract]').count() == 0)
    check('no page errors (view-only)', not errs2, errs2)

    # ---------------- demo mode ----------------
    pg3, errs3 = page(b, DEMO, fake=False); pg3.goto(BASE); pg3.wait_for_selector('#nav .ni', timeout=8000)
    go(pg3, 'contracts')
    check('demo: seeded Aspire contract opens in the editor', pg3.locator('tr[data-a=contOpen]').count() >= 1)
    pg3.click('tr[data-a=contOpen]'); pg3.wait_for_selector('#kno'); check('demo: editor shows number and status', 'GoXL/2026-27' in pg3.input_value('#kno') and pg3.input_value('#kst') == 'Signed')
    pg3.click('[data-a=closeM]'); go(pg3, 'proposals')
    check('demo: seeded imported proposal is listed and opens', pg3.locator('tr[data-a=propOpen]').count() >= 1)
    pg3.click('[data-a=propNew]'); pg3.fill('#pn', 'Demo proposal'); pg3.fill('#pv', '90000'); pg3.click('[data-a=propSave]'); time.sleep(0.2)
    check('demo: new proposal saved', 'Demo proposal' in pg3.inner_text('#main'))
    check('no page errors (demo)', not errs3, errs3)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
