"""Client portal: a client can set In progress, Review, Need help and Complete on a task; the team sees it."""
import sys, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
results = []
def check(name, cond, detail=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1360, 'height': 900}).new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=DEMO, content_type='application/javascript'))
    pg.goto(BASE); pg.wait_for_selector('#nav .ni', timeout=8000); time.sleep(0.5)
    cid, tid = pg.evaluate("""(()=>{const c=DB.clients.find(c=>c.stages.length);
      const t={id:'T-900',title:'Status test task',stage:1,deliv:'',owner:'Client',who:c.founder,type:'action',priority:'P2',due:5,status:'week',comments:[]};
      c.tasks.unshift(t);S.psign=true;S.cid=c.id;S.portal=true;S.ptab='tasks';render();return [c.id,t.id]})()""")
    task = "C('%s').tasks.find(t=>t.id==='%s')" % (cid, tid)
    btn = lambda v: '[data-a="pSt"][data-v="%s|%s|%s"]' % (cid, tid, v)
    for v in ('progress', 'review', 'week'):
        pg.click(btn(v)); time.sleep(0.2)
        check(v + ' is saved and highlighted', pg.evaluate(task + '.status') == v and pg.get_attribute(btn(v), 'aria-pressed') == 'true', pg.evaluate(task + '.status'))
    pg.fill('#pc-' + tid, 'Waiting on the vendor'); pg.click(btn('help')); time.sleep(0.2)
    check('need help is saved with the note', pg.evaluate(task + '.status') == 'waiting' and pg.evaluate(task + '.comments.at(-1).text') == 'Help needed: Waiting on the vendor')
    check('need help is highlighted', pg.get_attribute(btn('help'), 'aria-pressed') == 'true')
    check('team label reads Help needed', pg.evaluate('tSt(%s)' % task) == 'Help needed')
    pg.click(btn('progress')); time.sleep(0.2)
    check('moving on closes the help request', pg.evaluate('!isHelp(%s)' % task) and pg.evaluate(task + '.comments.at(-1).help') is False)
    pg.evaluate("c=>{const t=C(c).tasks.find(t=>t.id==='T-900');t.status='waiting';render()}", cid)
    check('a later plain wait is not shown as a help request', pg.evaluate('!isHelp(%s)' % task))
    pg.click('[data-a="pDone"][data-v="%s|%s"]' % (cid, tid)); time.sleep(0.2)
    check('complete still works', pg.evaluate(task + '.status') == 'done')
    long = 'Open the vision board and fill it in. ' * 8 + 'Link: https://example.com/board?a=1&b=2. <b>x</b> "https://example.org/q"'
    pg.evaluate("([c,d])=>{const t=C(c).tasks.find(t=>t.id==='T-900');t.status='week';t.desc=d;render()}", [cid, long]); time.sleep(0.2)
    link = pg.locator('.tk a[href^="https://example.com"]')
    check('a long description shows its full link', link.count() == 1 and link.get_attribute('href') == 'https://example.com/board?a=1&b=2', link.count())
    check('a quoted link stays clean', pg.locator('.tk a[href="https://example.org/q"]').count() == 1)
    check('description markup stays as text', pg.locator('.tk .muted b').count() == 0)
    check('no page errors', not errs, errs)
n = len(results); f = results.count(False)
print('\n%d passed, %d failed' % (n - f, f)); sys.exit(1 if f else 0)
