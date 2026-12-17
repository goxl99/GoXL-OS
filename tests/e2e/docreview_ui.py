"""Document review: GoXL asks a client to review and approve; client uploads carry a GoXL checked status."""
import sys, json, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
results = []
def check(name, cond, detail=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  -> ' + str(detail)))
def wait(pg, expr, timeout=6):
    end = time.time() + timeout
    while time.time() < end:
        if pg.evaluate('() => !!(%s)' % expr): return True
        time.sleep(0.1)
    raise AssertionError('timed out: ' + expr)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=DEMO, content_type='application/javascript'))
    pg.goto(BASE); pg.wait_for_selector('#nav .ni', timeout=8000); time.sleep(0.5)
    cid = pg.evaluate("DB.clients[0].id")
    pg.evaluate("c=>{const x=C(c);x.docs=[{name:'Proposal.pdf',kind:'Proposal',by:'GoXL',date:TODAY_ISO,size:1000,shared:true},{name:'Private.pdf',kind:'Other',by:'GoXL',date:TODAY_ISO,size:10,shared:false},{name:'Bank statement.pdf',kind:'Client upload',by:'Asha Rao',date:TODAY_ISO,size:2000,shared:true,gxCheck:{status:'Pending'}}]}", cid)
    pg.evaluate("c=>{S.page='documents';S.cid=c;render()}", cid); time.sleep(0.4)
    html = pg.inner_html('#view') if pg.query_selector('#view') else pg.content()
    check('GoXL doc table offers Request review for a shared GoXL file', 'docAsk' in html)
    check('a private file has no Request review button', html.count('data-a="docAsk"') == 1, html.count('data-a="docAsk"'))
    check('a client upload shows Needs GoXL check', 'Needs GoXL check' in html)
    # raise the review request
    pg.evaluate("ACT.docAsk(%s)" % json.dumps(cid + '|0')); wait(pg, "document.querySelector('#da-n')")
    pg.fill('#da-n', 'Please confirm the fees'); pg.click('button[data-a=docAsk2]'); time.sleep(0.3)
    st = pg.evaluate("C(%s).docs[0].review" % json.dumps(cid))
    check('request saved as Pending with note', st and st['status'] == 'Pending' and st['note'] == 'Please confirm the fees', st)
    check('the client is notified', pg.evaluate("DB.outbox.some(m=>/review and approve/i.test(m.subject||''))"))
    html = pg.content()
    check('GoXL table shows Waiting for client review', 'Waiting for client review' in html)
    # mark client upload reviewed
    pg.evaluate("ACT.docChk(%s)" % json.dumps(cid + '|2')); wait(pg, "document.querySelector('#dc-n')")
    pg.fill('#dc-n', 'Numbers match'); pg.click('button[data-a=docChk2]'); time.sleep(0.3)
    g = pg.evaluate("C(%s).docs[2].gxCheck" % json.dumps(cid))
    check('client upload marked Reviewed by GoXL with who and when', g and g['status'] == 'Reviewed' and g['by'] and g['at'] and g['note'] == 'Numbers match', g)
    check('table shows Checked by GoXL', 'Checked by GoXL' in pg.content())
    # portal side
    pg.evaluate("c=>{window.__pc=c}", cid)
    html = pg.evaluate("(()=>{const c=C(window.__pc);const m=[];return pDocs(c,m)})()")
    check('portal shows a Please review badge and Approve button', 'Please review' in html and 'pDocOk' in html and 'pDocNo' in html)
    check('portal hides private docs', 'Private.pdf' not in html)
    check('portal shows own upload as Checked by GoXL', 'Checked by GoXL' in html)
    pg.evaluate("ACT.pDocNo(%s)" % json.dumps(cid + '|0')); wait(pg, "document.querySelector('#pdc-t')")
    pg.click('button[data-a=pDocNo2]'); time.sleep(0.2)
    check('asking for changes needs a comment', pg.evaluate("C(%s).docs[0].review.status" % json.dumps(cid)) == 'Pending')
    pg.fill('#pdc-t', 'Fee in section 2 is wrong'); pg.click('button[data-a=pDocNo2]'); time.sleep(0.2)
    r = pg.evaluate("C(%s).docs[0].review" % json.dumps(cid))
    check('changes requested keeps the request and stores the comment', r['status'] == 'Changes requested' and r['comment'] == 'Fee in section 2 is wrong' and r['ask'] and r['askBy'], r)
    pg.evaluate("ACT.docAsk2(%s)" % json.dumps(cid + '|0')) if False else None
    pg.evaluate("c=>{const d=C(c).docs[0];d.review={...d.review,status:'Pending'}}", cid)
    pg.evaluate("ACT.pDocOk(%s)" % json.dumps(cid + '|0')); time.sleep(0.2)
    r = pg.evaluate("C(%s).docs[0].review" % json.dumps(cid))
    check('approving stores Approved with who and when', r['status'] == 'Approved' and r['by'] and r['at'], r)
    check('no page errors', not errs, errs)
n = len(results); f = results.count(False)
print('\n%d passed, %d failed' % (n - f, f)); sys.exit(1 if f else 0)
