"""Client portal: Latest updates feed, bell/tab badge, New markers, seen state."""
import sys, json, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
results = []
def check(name, cond, detail=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=DEMO, content_type='application/javascript'))
    pg.goto(BASE); pg.wait_for_selector('#nav .ni', timeout=8000); time.sleep(0.5)
    cid = pg.evaluate("DB.clients.find(c=>c.stages.length||c.lcc).id")
    pg.evaluate("""c=>{localStorage.clear();const x=C(c);x.founder=x.founder||'Asha Rao';
      x.docs=[{name:'Proposal.pdf',kind:'Proposal',by:'GoXL',date:TODAY_ISO,size:10,shared:true,review:{status:'Pending',ask:TODAY_ISO,askBy:'Viraj',note:'Please confirm the fees'}},
              {name:'Private.pdf',kind:'Other',by:'GoXL',date:TODAY_ISO,size:10,shared:false},
              {name:'Bank statement.pdf',kind:'Client upload',by:x.founder,date:TODAY_ISO,size:10,shared:true,gxCheck:{status:'Query',by:'Viraj',at:TODAY_ISO,note:'Send the last 6 months'}},
              {name:'Old contract.pdf',kind:'Contract',by:'GoXL',date:'2020-01-01',size:10,shared:true}];
      S.psign=true;S.cid=c;S.portal=true;S.ptab='home';render()}""", cid)
    F = pg.evaluate("pFeed(C(%s)).map(x=>x.title+'|'+x.text)" % json.dumps(cid))
    check('feed lists a shared file, the review request and the GoXL comment', any('GoXL shared a document|Proposal.pdf' in x for x in F) and any('asked you to review' in x and 'confirm the fees' in x for x in F) and any('commented on your file' in x and '6 months' in x for x in F), F)
    check('private files never appear', not any('Private.pdf' in x for x in F), F)
    html = pg.evaluate("PORTAL()")
    check('home shows a Latest updates card', 'Latest updates' in html)
    check('the top bell and the Updates tab show the unread count', '🔔 Updates (3)' in html and 'Updates (3)' in html, html.count('Updates ('))
    check('an old item is not counted as new on a first visit', pg.evaluate("feedUnread(C(%s),pFeed(C(%s))).length" % (json.dumps(cid), json.dumps(cid))) == 3)
    pg.evaluate("S.ptab='updates';render()"); time.sleep(0.2)
    page = pg.content()
    check('Updates page shows items with New markers', 'GoXL commented on your file' in page and page.count('>New<') >= 3, page.count('>New<'))
    pg.evaluate("S.ptab='tasks';render()"); time.sleep(0.2)
    check('after opening Updates the unread count clears', 'Updates (' not in pg.content())
    pg.evaluate("c=>{const x=C(c);x.docs[2].gxCheck={status:'Reviewed',by:'Viraj',at:TODAY_ISO,note:'Thanks'};render()}", cid); time.sleep(0.2)
    check('a new event shows up as 1 new', 'Updates (1)' in pg.content(), pg.content().count('Updates ('))
    pg.evaluate("S.ptab='updates';render()"); time.sleep(0.2)
    check('the approval is listed', 'GoXL approved your file' in pg.content())
    check('no page errors', not errs, errs)
n = len(results); f = results.count(False)
print('\n%d passed, %d failed' % (n - f, f)); sys.exit(1 if f else 0)
