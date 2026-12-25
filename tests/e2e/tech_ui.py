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
  c.rpc = async (n, a) => { if (!n.startsWith('tech_')) return rpc(n, a); window.__fake.calls.push({ rpc: n, args: a });
    if (n === 'tech_home') return { data: JSON.parse(JSON.stringify(home)), error: null };
    if (n === 'tech_set_status') home.tasks[0].status = a.p_status;
    if (n === 'tech_timer') home.running = a.p_task;
    if (n === 'tech_send_review') home.files[0].status = 'review';
    if (n === 'tech_dashboard') return { data: { projects: 1, open: 2, done: 0, overdue: 0, blocked: 1, people: [{ id: 'u-tech', name: 'Ayush K', hours: 3.5, checkin_hours: 8, status_changes: 2, uploads: 1, reviews: 1 }] }, error: null };
    return { data: null, error: null }; };
})();
"""
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
profiles = [{'id': 'u-admin', 'email': 'admin@goxl.in', 'name': 'Viraj Desai', 'role': 'Super Admin', 'status': 'Active', 'access': {}, 'client_id': None},
            {'id': 'u-tech', 'email': 'tech@goxl.in', 'name': 'Ayush K', 'role': 'Tech Member', 'status': 'Active', 'access': {}, 'client_id': None}]
seed = {'clients': [], 'client_items': [], 'org_items': [], 'settings': [], 'profiles': profiles}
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
    check('member sees only their Tech and Team Space screens', [n.strip() for n in nav] == ['My tasks', 'Waiting on me', 'My projects', 'My documents', 'Growth Ladder', 'Idea Lab', 'Learning Hub', 'Team Chat'], nav)
    check('member has no portal, search AI or quick create buttons', not any(pg.locator(s).is_visible() for s in ('#bPortal', '#bAi', '#bQc', '#bBell')))
    t = pg.inner_text('#main')
    check('own task, project code and dependency shown', all(x in t for x in ('Build the bot', 'GXL-C-0009', 'Design flows')), t)
    pg.click('button[data-a=tmTimer]'); time.sleep(0.4)
    check('timer starts and button turns to Stop', calls(pg, 'tech_timer') and 'Stop timer' in pg.inner_text('#main'))
    pg.click('button[data-v="TA|progress"]'); time.sleep(0.4)
    check('status change goes through tech_set_status', calls(pg, 'tech_set_status')[0]['args'] == {'p_task': 'TA', 'p_status': 'progress'})
    pg.click('button[data-a=tmReview]'); time.sleep(0.4)
    check('file is sent for review', 'Waiting for review' in pg.inner_text('#main'))
    pg.set_input_files('input.tm-up', files=[{'name': 'r.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF'}]); time.sleep(0.6)
    add = calls(pg, 'tech_add_file')
    check('upload goes to own folder', add and add[0]['args']['p_path'].startswith('_tech/u-tech/'), add)
    pg.click('button[data-v=waiting]'); time.sleep(0.3)
    check('waiting on me lists the blocked task', 'Launch bot' in pg.inner_text('#main'))
    pg.screenshot(path='/tmp/tech_member.png')
    pg.click('#nav button[data-v=chat]'); time.sleep(0.6); pg.fill('#tc-in', 'hello <b>team</b>'); pg.press('#tc-in', 'Enter'); time.sleep(0.6)
    check('chat message is sent and shown as plain text', 'hello <b>team</b>' in pg.inner_text('#tc-list'))
    pg.fill('#tc-in', 'half typed'); time.sleep(5.6)
    check('refreshing the chat keeps what is being typed', pg.input_value('#tc-in') == 'half typed')
    pg.click('#nav button[data-v=ideas]'); time.sleep(0.6); pg.fill('#ti-t', 'Lead scoring bot'); pg.click('button[data-a=tsIdea]'); time.sleep(0.6)
    check('idea is dropped', 'Lead scoring bot' in pg.inner_text('#main'))
    pg.click('#nav button[data-v=hub]'); time.sleep(0.6); pg.fill('#th-t', 'AWS notes'); pg.fill('#th-u', 'javascript:alert(1)'); pg.click('button[data-a=tsShare]'); time.sleep(0.4)
    check('a non-web link is refused', not pg.evaluate("window.__fake.tables.hub_items||[]").__len__())
    pg.fill('#th-u', 'https://aws.amazon.com'); pg.click('button[data-a=tsShare]'); time.sleep(0.6)
    check('learning material is shared', 'AWS notes' in pg.inner_text('#main'))
    check('no ladder send button for a member', pg.click('#nav button[data-v=ladder]') or time.sleep(0.6) or pg.locator('button[data-a=tsNewStep]').count() == 0)
    tables = {c['table'] for c in pg.evaluate("window.__fake.calls.filter(c=>c.table)")}
    check('member app never loads company tables', not (tables & {'clients', 'client_items', 'org_items', 'settings'}), tables)
    check('no script errors (member)', not errs, errs)

    pg, errs = run(b, 'admin@goxl.in', 'u-admin')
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
    check('no script errors (admin)', not errs, errs)
    b.close()
print('%d failed' % len(fails)); sys.exit(1 if fails else 0)
