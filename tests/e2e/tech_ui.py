"""GoXL Tech: a Tech Member gets only the small workspace; a Super Admin gets the GoXL Tech page.
Database access rules are covered by tests/db; this checks the screens call the right functions."""
import sys, json, os, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
# canned answers for the tech_* database functions
FAKE += r"""
;(function(){ const c = window.supabase.createClient(); const rpc = c.rpc;
  const home = { tasks: [{ id: 'TA', title: 'Build the bot', notes: '', status: 'todo', due: '2030-01-05', pri: 'High', projectId: 'TP-T', deps: [{ title: 'Design flows', status: 'todo', due: '2030-01-02', who: 'Pranjal S' }], blocks: [{ title: 'Launch bot', status: 'todo', due: '2030-01-09', who: 'Pranjal S' }] }],
    projects: [{ id: 'TP-T', name: 'Bot project', code: 'GXL-C-0009' }], files: [{ id: 'f1', task_id: 'TA', path: '_tech/u-tech/x/spec.pdf', name: 'spec.pdf', status: 'uploaded', comment: '' }], shared: [], running: null, dash: false };
  c.functions.invoke = async (n, o) => { window.__fake.calls.push({ fn: n, body: o.body }); return { data: { project_id: 'TP-L', tasks: [{ title: 'Set up AWS', who: 'Ayush K', due: '2030-01-03' }] }, error: null }; };
  c.rpc = async (n, a) => { if (n === 'team_people') return { data: [{ id: 'u-admin', name: 'Viraj Desai' }, { id: 'u-tech', name: 'Ayush K' }], error: null };
    if (!n.startsWith('tech_')) return rpc(n, a); window.__fake.calls.push({ rpc: n, args: a });
    if (n === 'tech_home') return { data: JSON.parse(JSON.stringify(home)), error: null };
    if (n === 'tech_set_status') { home.tasks[0].status = a.p_status; home.tasks[0].reason = a.p_reason || null; }
    if (n === 'tech_timer') home.running = a.p_task;
    if (n === 'tech_send_review') home.files[0].status = 'review';
    if (n === 'tech_dashboard') return { data: { projects: 1, open: 2, done: 0, overdue: 0, blocked: 1, people: [{ id: 'u-tech', name: 'Ayush K', hours: 3.5, checkin_hours: 8, status_changes: 2, uploads: 1, reviews: 1 }] }, error: null };
    return { data: null, error: null }; };
})();
"""
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
profiles = [{'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None},
            {'id': 'u-tech', 'email': 'tech@goxl.in', 'name': 'Ayush K', 'role': 'Tech Member', 'status': 'Active', 'access': {}, 'client_id': None}]
import datetime
soon = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()
books = [{'id': 1, 'title': 'Team demo', 'date': soon, 'time': '11:00', 'type': 'Event', 'space': 'tech', 'notes': '', 'by_id': 'u-admin', 'by_name': 'Viraj Desai'},
         {'id': 2, 'title': 'Client day', 'date': soon, 'time': '', 'type': 'Important date', 'space': 'company', 'notes': '', 'by_id': 'u-admin', 'by_name': 'Viraj Desai'}]
# the fake database has no row rules, so the member run is seeded with Tech events only
seed = {'tech_docs': [{'id': 1, 'path': '_tech/review/spec.pdf', 'name': 'Spec.pdf', 'note': '', 'to_user': None, 'by_id': 'u-admin', 'by_name': 'Viraj Desai', 'at': '2026-12-25T10:00:00Z'}], 'calendar_bookings': books[:1], 'clients': [], 'client_items': [], 'org_items': [], 'settings': [], 'profiles': profiles}
users = {'admin@goxl.in': {'id': 'u-admin', 'password': 'correct-horse-9'}, 'tech@goxl.in': {'id': 'u-tech', 'password': 'correct-horse-9'}}
fails = []
def check(name, cond, detail=''):
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))
    if not cond: fails.append(name)
def run(b, email, uid):
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=CFG, content_type='application/javascript'))
    pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=FAKE, content_type='application/javascript'))
    pg.add_init_script('window.__FAKE_SEED=%s;window.__FAKE_USERS=%s;localStorage.setItem("gxos.tour.v1.%s","1")' % (json.dumps(seed), json.dumps(users), uid))
    pg.goto(BASE); pg.wait_for_selector('#auth.on'); pg.fill('#ae', email); pg.fill('#ap', 'correct-horse-9'); pg.click('#af button[type=submit]')
    pg.wait_for_selector('#nav .ni', timeout=8000); time.sleep(2.5)
    return pg, errs
def calls(pg, name): return pg.evaluate("n=>window.__fake.calls.filter(c=>c.rpc===n)", name)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg, errs = run(b, 'tech@goxl.in', 'u-tech')
    nav = pg.locator('#nav .ni').all_inner_texts()
    check('member sees only their Tech screens and Growth Ladder', [n.strip() for n in nav] == ['Overview', 'My tasks', 'Waiting on me', 'Calendar', 'My projects', 'My documents', 'To review (1)', 'Project Lab', 'Tech Chat', 'Tech Ideas', 'Tech Learning', 'Growth Ladder', 'Vision Board', 'Announcements'], nav)
    check('member has no portal, search AI or quick create buttons', not any(pg.locator(s).is_visible() for s in ('#bPortal', '#bAi', '#bQc', '#bBell')))
    o = pg.inner_text('#main')
    check('member lands on an overview of their own work', all(x in o for x in ('Open tasks', 'Today', 'Coming up', 'What is blocking me', 'Who is waiting on me', 'Upcoming Tech events', 'Build the bot', 'Team demo', 'Holding up')), o)
    check('overview shows no Consulting event', 'Client day' not in o)
    pg.screenshot(path='/tmp/overview.png')
    pg.click('#nav button[data-v=calendar]'); time.sleep(0.5)
    pg.click('button[data-a=evNew]'); check('member can only tag Tech', pg.locator('#ev-s option').all_inner_texts() == ['Tech'])
    pg.fill('#ev-t', 'Sprint review'); pg.fill('#ev-d', time.strftime('%Y-%m-%d')); pg.click('button[data-a=evSave]'); time.sleep(0.8)
    booked = pg.evaluate("window.__fake.tables.calendar_bookings.find(b=>b.title==='Sprint review')")
    check('member books a Tech event and sees it', booked and booked['space'] == 'tech' and 'Sprint review' in pg.inner_text('#main'), booked)
    pg.screenshot(path='/tmp/member_calendar.png')
    pg.click('button[data-a=evNew]'); pg.fill('#ev-t', 'One to one'); pg.fill('#ev-h', '16:00'); pg.check('#ev-v'); pg.click('button[data-a=evSave]'); time.sleep(0.8)
    asked = pg.evaluate("window.__fake.tables.calendar_bookings.find(b=>b.title==='One to one')")
    check('member asks for a meeting with Viraj', asked and asked['with_founder'] is True and asked['type'] == 'Meeting', asked)
    pg.click('#nav button[data-v=review]'); time.sleep(0.4)
    check('member sees a document sent for review', 'Spec.pdf' in pg.inner_text('#main'))
    pg.click('button[data-a=tdReply]'); pg.fill('#td-m', 'Please tighten section 2'); pg.click('button[data-a=tdSendReply]'); time.sleep(0.8)
    check('member adds a suggestion', 'Please tighten section 2' in pg.inner_text('#main'))
    check('review document can be downloaded', pg.locator('button[data-a=tmDownload]').count() >= 1)
    pg.click('button[data-a=tdApprove]'); time.sleep(0.6)
    check('member can approve it', any(c.get('rpc') == 'tech_doc_reply' for c in pg.evaluate('window.__fake.calls')))
    pg.click('#nav button[data-v=overview]'); time.sleep(0.4)
    pg.click('button[data-a=evOpen] >> nth=0')
    with pg.expect_download() as dl:
        pg.click('button[data-a=evIcs]')
    body = open(dl.value.path()).read()
    check('add to my calendar gives a calendar file', 'BEGIN:VEVENT' in body and 'SUMMARY:' in body and 'DTSTART' in body, body)
    pg.click('button[data-a=closeM]')
    pg.click('#nav button[data-v=tasks]'); time.sleep(0.4)
    t = pg.inner_text('#main')
    check('own task, project code and dependency shown', all(x in t for x in ('Build the bot', 'GXL-C-0009', 'Design flows')), t)
    pg.click('button[data-a=tmTimer]'); time.sleep(0.4)
    check('timer starts and button turns to Stop', calls(pg, 'tech_timer') and 'Stop timer' in pg.inner_text('#main'))
    pg.click('button[data-v="TA|progress"]'); time.sleep(0.4)
    check('status change goes through tech_set_status', calls(pg, 'tech_set_status')[0]['args'] == {'p_task': 'TA', 'p_status': 'progress'})
    pg.click('button[data-a=tmBlock]'); pg.click('button[data-a=tmSaveBlock]'); time.sleep(0.3)
    check('blocking without a reason is refused', len(calls(pg, 'tech_set_status')) == 1)
    pg.fill('#tm-br', 'waiting for AWS keys'); pg.click('button[data-a=tmSaveBlock]'); time.sleep(0.5)
    check('blocked status is sent with its reason and shown', calls(pg, 'tech_set_status')[-1]['args'] == {'p_task': 'TA', 'p_status': 'blocked', 'p_reason': 'waiting for AWS keys'} and 'waiting for AWS keys' in pg.inner_text('#main'))
    pg.screenshot(path='/tmp/tech_blocked.png')
    pg.click('button[data-a=tmReview]'); time.sleep(0.4)
    check('file is sent for review', 'Waiting for review' in pg.inner_text('#main'))
    pg.set_input_files('input.tm-up', files=[{'name': 'r.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF'}]); time.sleep(0.6)
    add = calls(pg, 'tech_add_file')
    check('upload goes to own folder', add and add[0]['args']['p_path'].startswith('_tech/u-tech/'), add)
    pg.click('button[data-v=waiting]'); time.sleep(0.3)
    check('waiting on me lists the blocked task', 'Launch bot' in pg.inner_text('#main'))
    pg.screenshot(path='/tmp/tech_member.png')
    pg.click('#nav button[data-v=tchat]'); time.sleep(0.6); pg.fill('#tc-in', 'hello <b>team</b>'); pg.press('#tc-in', 'Enter'); time.sleep(0.6)
    check('chat message is sent and shown as plain text', 'hello <b>team</b>' in pg.inner_text('#tc-list'))
    pg.fill('#tc-in', 'half typed'); time.sleep(5.6)
    check('refreshing the chat keeps what is being typed', pg.input_value('#tc-in') == 'half typed')
    pg.fill('#tc-in', ''); pg.click('button[data-a=tsTag][data-v=everyone]'); pg.click('button[data-a=tsTag][data-v=Viraj]')
    check('tag buttons write @ into the message', pg.input_value('#tc-in') == '@everyone @Viraj ', pg.input_value('#tc-in'))
    pg.press('#tc-in', 'Enter'); time.sleep(0.6)
    check('tags are highlighted', pg.locator('#tc-list .ts-at').all_inner_texts() == ['@everyone', '@Viraj'])
    check('messages are posted in the tech room', all(m['space'] == 'tech' for m in pg.evaluate("window.__fake.tables.chat_messages")))
    pg.screenshot(path='/tmp/tech_chat.png')
    pg.evaluate("window.__fake.tables.chat_messages.push({id: 999999, space: 'tech', by_id: 'u-admin', by_name: 'Viraj Desai', body: '@Ayush please check <img src=x onerror=1>', at: new Date().toISOString()})")
    pg.click('#nav button[data-v=lab]'); time.sleep(16)
    check('unread mention shows a badge', pg.inner_text('#nav button[data-v=tchat] .ts-badge') == '1')
    pg.click('#nav button[data-v=tchat]'); time.sleep(0.8)
    check('opening the chat clears the badge and marks my mention', pg.locator('#nav button[data-v=tchat] .ts-badge').count() == 0 and pg.locator('#tc-list .ts-ping', has_text='please check').count() == 1 and pg.locator('#tc-list img').count() == 0)
    pg.click('#nav button[data-v=lab]'); time.sleep(0.6)
    check('member cannot edit skills or undo', pg.locator('button[data-a=lbSkills], button[data-a=lbUndo]').count() == 0)
    pg.fill('#lb-n', 'Lead bot'); pg.set_input_files('#lb-f', files=[{'name': 'brief.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4'}]); pg.click('button[data-a=lbSplit]'); time.sleep(0.8)
    inv = pg.evaluate("window.__fake.calls.filter(c=>c.fn==='project-lab')")
    check('document is sent to be split', inv and inv[0]['body']['name'] == 'Lead bot' and inv[0]['body']['pdf'] and inv[0]['body']['file_name'] == 'brief.pdf', inv)
    check('assigned tasks are listed', 'Set up AWS' in pg.inner_text('#mbg') if pg.locator('#mbg').count() else 'Set up AWS' in pg.inner_text('body'))
    pg.screenshot(path='/tmp/lab_result.png')
    pg.click('button[data-a=lbDone]'); time.sleep(0.8)
    pg.screenshot(path='/tmp/lab_member.png')
    pg.click('#nav button[data-v=tideas]'); time.sleep(0.6); pg.fill('#ti-t', 'Lead scoring bot'); pg.click('button[data-a=tsIdea]'); time.sleep(0.6)
    check('idea is dropped', 'Lead scoring bot' in pg.inner_text('#main'))
    pg.click('#nav button[data-v=thub]'); time.sleep(0.6); pg.fill('#th-t', 'AWS notes'); pg.fill('#th-u', 'javascript:alert(1)'); pg.click('button[data-a=tsShare]'); time.sleep(0.4)
    check('a non-web link is refused', not pg.evaluate("window.__fake.tables.hub_items||[]").__len__())
    pg.fill('#th-u', 'https://aws.amazon.com'); pg.click('button[data-a=tsShare]'); time.sleep(0.6)
    check('learning material is shared', 'AWS notes' in pg.inner_text('#main'))
    check('no ladder send button for a member', pg.click('#nav button[data-v=ladder]') or time.sleep(0.6) or pg.locator('button[data-a=tsNewStep]').count() == 0)
    tables = {c['table'] for c in pg.evaluate("window.__fake.calls.filter(c=>c.table)")}
    check('member app never loads company tables', not (tables & {'clients', 'client_items', 'org_items', 'settings'}), tables)
    check('no script errors (member)', not errs, errs)

    seed['calendar_bookings'] = books + [{'id': 3, 'title': 'Career chat', 'date': soon, 'time': '15:00', 'type': 'Meeting', 'space': 'tech', 'notes': '', 'with_founder': True, 'status': 'requested', 'by_id': 'u-ayush', 'by_name': 'Ayush Kumar'}]
    pg, errs = run(b, 'admin@goxl.in', 'u-admin')
    pg.click('#nav .ni[data-v=calendar]'); time.sleep(1)
    m = pg.inner_text('#main')
    check('lead calendar shows both tags', 'Tech · 11:00 Team demo' in m and 'Consulting · Client day' in m, m[:600])
    pg.click('button[data-a=evTag][data-v=tech]'); time.sleep(0.4); m = pg.inner_text('#main')
    check('GoXL Tech filter hides Consulting', 'Team demo' in m and 'Client day' not in m)
    pg.screenshot(path='/tmp/lead_calendar.png')
    check('founder sees the meeting request', 'Meeting requests for you' in pg.inner_text('#main'))
    pg.click('button[data-a=evAnswer] >> nth=0'); time.sleep(0.8)
    check('founder accepts it', pg.evaluate("window.__fake.tables.calendar_bookings.find(b=>b.id===3).status") == 'accepted')
    pg.click('button[data-a=evTag][data-v=""]')
    pg.click('#nav .ni[data-v=tech]'); time.sleep(1.2)
    pg.click('button[data-a=tdNew]')
    pg.set_input_files('#td-f', files=[{'name': 'Plan.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4'}])
    pg.click('button[data-a=tdSend]'); time.sleep(1)
    check('lead uploads a document for review', 'Plan.pdf' in pg.inner_text('#main') and any(str(c.get('upload', '')).startswith('_tech/review/') for c in pg.evaluate('window.__fake.calls')))
    pg.screenshot(path='/tmp/tech_docs.png')
    pg.click('#nav .ni[data-v=crm]'); time.sleep(0.8)
    pg.click('button[data-a=crmBiz][data-v="GoXL Tech"]'); time.sleep(0.3)
    pg.click('button[data-a=newLead]'); check('new lead on the Tech tab starts as GoXL Tech', pg.input_value('#lbiz') == 'GoXL Tech')
    pg.fill('#lc', 'Robo Works'); pg.click('button[data-a=saveLead]'); time.sleep(0.5)
    check('Tech tab shows the Tech lead', 'Robo Works' in pg.inner_text('#main'))
    pg.screenshot(path='/tmp/crm_tech.png')
    pg.click('button[data-a=crmBiz][data-v="GoXL Consulting"]'); time.sleep(0.3)
    check('Consulting tab hides it', 'Robo Works' not in pg.inner_text('#main'))
    pg.click('button[data-a=crmBiz][data-v=""]'); time.sleep(0.3)
    check('All tab shows it', 'Robo Works' in pg.inner_text('#main'))
    pg.click('#nav .ni[data-v=tech]'); time.sleep(0.8)
    pg.click('button[data-a=tmNewProject]'); pg.fill('#tm-pn', 'Bot project'); pg.fill('#tm-pc', 'GXL-C-0009'); pg.click('button[data-a=tmSaveProject]'); time.sleep(0.4)
    def add_task(title, dep=None):
        pg.click('button[data-a=tmTask][data-v=""]'); pg.fill('#tm-tt', title); pg.select_option('#tm-tw', 'Ayush K')
        if dep: pg.select_option('#tm-dp', label=dep + ' · Ayush K')
        pg.click('button[data-a=tmSaveTask]'); time.sleep(0.4)
    add_task('First'); add_task('Second', 'First')
    pg.evaluate("GXStore.flush()"); time.sleep(0.5)
    rows = pg.evaluate("window.__fake.tables.org_items")
    pr = [r['data'] for r in rows if r['kind'] == 'tproject']; ts = {r['data']['title']: r['data'] for r in rows if r['kind'] == 'ttask'}
    check('project saved with client code', pr and pr[0]['code'] == 'GXL-C-0009' and pr[0]['biz'] == 'GoXL Tech', pr)
    check('task saved with its dependency', ts['Second']['deps'] == [ts['First']['id']], ts)
    pg.click('tr[data-v="%s"]' % ts['First']['id']); pg.select_option('#tm-dp', value=[ts['Second']['id']]); pg.click('button[data-a=tmSaveTask]'); time.sleep(0.3)
    check('a dependency circle is refused', pg.evaluate("DB.ttasks.find(t=>t.title==='First').deps.length") == 0)
    pg.evaluate("closeM()")
    pg.click('button[data-a=tmGrant]'); pg.select_option('#tm-gu', 'u-tech'); pg.select_option('#tm-gw', 'dash||Tech dashboard'); pg.click('button[data-a=tmSaveGrant]'); time.sleep(0.6)
    check('access grant is saved', pg.evaluate("window.__fake.tables.tech_grants") and 'Tech dashboard' in pg.inner_text('#main'))
    check('dashboard shows hours', '3.5' in pg.inner_text('#main'))
    pg.screenshot(path='/tmp/tech_admin.png', full_page=True)
    pg.click('#nav .ni[data-v=ladder]'); time.sleep(0.6); pg.click('button[data-a=tsNewStep]'); pg.fill('#tl-t', 'Deep Work'); pg.click('button[data-a=tsSendStep]'); time.sleep(0.8)
    steps = pg.evaluate("window.__fake.tables.ladder_steps")
    check('send to everyone makes one step per other team member', len(steps) == 1 and steps[0]['user_id'] == 'u-tech' and 'Deep Work' in pg.inner_text('#main'), steps)
    pg.screenshot(path='/tmp/ladder.png')
    check('lead sees both rooms in the menu', [pg.locator('#nav .ni[data-v=%s] .t' % v).inner_text().strip() for v in ('chat', 'lab', 'tchat')] == ['Team Chat', 'Project Lab', 'Tech Chat'])
    pg.click('#nav .ni[data-v=lab]'); time.sleep(0.8)
    pg.fill('.lb-sk[data-id=u-tech]', 'AI and LLM lead'); pg.click('button[data-a=lbSkills]'); time.sleep(0.8)
    check('lead saves who does what', [r['skills'] for r in pg.evaluate("window.__fake.tables.tech_skills")] == ['AI and LLM lead'])
    pg.screenshot(path='/tmp/lab_admin.png', full_page=True)
    pg.evaluate("DB.users.find(u=>u.id==='u-tech').access={crm:'view',team:'view'}; window.__fake.tables.tech_grants=[]; go('users')")
    pg.evaluate("ACT.editUser('u-tech')"); time.sleep(0.8)
    check('a Tech Member shows GoXL Tech settings, not the module grid', 'GoXL Tech settings' in pg.inner_text('#md') and pg.locator('#md [data-uacc]').count() == 0 and pg.locator('#md .tm-ac').count() >= 2)
    pg.screenshot(path='/tmp/user_tech.png')
    pg.locator('#md .tm-ac[value^="dash|"]').check(); pg.click('button[data-a=saveEdit]'); time.sleep(0.8)
    check('saving clears old module levels and stores the extra access', pg.evaluate("Object.keys(window.__fake.tables.profiles.find(p=>p.id==='u-tech').access).length") == 0 and [g['type'] for g in pg.evaluate("window.__fake.tables.tech_grants")] == ['dash'])
    pg.evaluate("ACT.editUser('u-tech')"); time.sleep(0.8)
    pg.locator('#md .tm-ac[value^="dash|"]').uncheck(); pg.click('button[data-a=saveEdit]'); time.sleep(0.8)
    check('unticking removes the extra access', pg.evaluate("window.__fake.tables.tech_grants") == [])
    pg.evaluate("ACT.editUser('u-tech')"); time.sleep(0.5); pg.select_option('#er', 'Team Member')
    check('changing the role brings the grid back', pg.locator('#md [data-uacc]').count() > 10)
    pg.evaluate("closeM()")
    pg.evaluate("DB.users.find(u=>u.id==='u-tech').access={crm:'view',team:'view'}; go('users')")
    check('users table says GoXL Tech only', 'GoXL Tech only' in pg.inner_text('#main'))
    pg.evaluate("ACT.viewAs('u-tech')"); time.sleep(0.3)
    check('View as does not show company pages for a Tech Member', pg.evaluate("S.as") is None and 'cannot open clients' in pg.inner_text('#md'))
    pg.evaluate("closeM()")
    check('no script errors (admin)', not errs, errs)
    b.close()
print('%d failed' % len(fails)); sys.exit(1 if fails else 0)
