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
    check('a private file offers Share & request review', html.count('data-a="docAsk"') == 2 and 'Share &amp; request review' in html, html.count('data-a="docAsk"'))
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
    check('table shows Approved by GoXL', 'Approved by GoXL' in pg.content())
    # portal side
    pg.evaluate("c=>{window.__pc=c}", cid)
    html = pg.evaluate("(()=>{const c=C(window.__pc);const m=[];return pDocs(c,m)})()")
    check('portal shows a Please review badge and Approve button', 'Please review' in html and 'pDocOk' in html and 'pDocNo' in html)
    check('portal hides private docs', 'Private.pdf' not in html)
    check('portal shows own upload as Approved by GoXL', 'Approved by GoXL' in html)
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

    # ---- tabs, need more info, task documents
    cid2 = cid
    pg.evaluate("c=>{S.page='documents';S.cid=c;S.dtab='all';render()}", cid2); time.sleep(0.3)
    html = pg.content()
    check('Documents has the From client / Needs GoXL check / More info needed tabs', all(x in html for x in ['From client', 'Needs GoXL check', 'GoXL commented', 'Waiting on client']))
    pg.evaluate("c=>{const x=C(c);x.docs.push({name:'ID proof.pdf',kind:'Client upload',by:'Asha Rao',date:TODAY_ISO,size:5,shared:true,gxCheck:{status:'Pending'}});S.dtab='client';render()}", cid2); time.sleep(0.2)
    html = pg.content()
    check('From client tab lists client uploads only', 'ID proof.pdf' in html and 'Private.pdf' not in html and 'Proposal.pdf' not in html)
    idx = pg.evaluate("C(%s).docs.findIndex(d=>d.name==='ID proof.pdf')" % json.dumps(cid2))
    pg.evaluate("ACT.docQ(%s)" % json.dumps('%s|%d' % (cid2, idx))); wait(pg, "document.querySelector('#dq-n')")
    pg.click('button[data-a=docQ2]'); time.sleep(0.2)
    check('a comment requires text', pg.evaluate("C(%s).docs[%d].gxCheck.status" % (json.dumps(cid2), idx)) == 'Pending')
    pg.fill('#dq-n', 'Send the back side too'); pg.click('button[data-a=docQ2]'); time.sleep(0.3)
    g = pg.evaluate("C(%s).docs[%d].gxCheck" % (json.dumps(cid2), idx))
    check('the comment is stored with the note', g['status'] == 'Query' and g['note'] == 'Send the back side too', g)
    pg.evaluate("S.dtab='query';render()"); time.sleep(0.2)
    check('GoXL commented tab shows it', 'ID proof.pdf' in pg.content() and 'GoXL commented' in pg.content())
    check('the client is told the comment', pg.evaluate("DB.outbox.some(m=>/GoXL comment on/.test(m.subject||''))"))
    ph = pg.evaluate("(()=>{const c=C(%s);return pDocs(c,[])})()" % json.dumps(cid2))
    check('portal shows the GoXL comment', 'GoXL commented' in ph and 'back side' in ph)
    # task documents
    tid = pg.evaluate("c=>{const x=C(c);const t=x.tasks.find(t=>t.owner==='Client')||x.tasks[0];t.owner='Client';x.docs.unshift({name:'Draft sitemap.pdf',kind:'Task attachment',by:'GoXL',date:TODAY_ISO,size:9,shared:true,task:t.id,review:{status:'Pending',ask:TODAY_ISO,askBy:'Viraj Desai',note:''}});return t.id}", cid2)
    pg.evaluate("ACT.openTask(%s)" % json.dumps(cid2 + '|' + tid)); wait(pg, "document.querySelector('#tfr')")
    check('task dialog shows the document with its review status', 'Draft sitemap.pdf' in pg.content() and 'Waiting for client review' in pg.content())
    check('task dialog has the ask-for-review option, on for client tasks', pg.evaluate("document.querySelector('#tfr').checked"))
    pg.evaluate("ACT.closeM()")
    check('task card shows Waiting for client approval', 'Waiting for client approval' in pg.evaluate("taskCard(C(%s).tasks.find(t=>t.id===%s),C(%s))" % (json.dumps(cid2), json.dumps(tid), json.dumps(cid2))))
    row = pg.evaluate("(()=>{const c=C(%s),t=c.tasks.find(t=>t.id===%s);return pTaskRow(c,{src:'g',raw:t,title:t.title,notes:'',due:null,proj:{name:'P'}})})()" % (json.dumps(cid2), json.dumps(tid)))
    check('portal task row shows the document with Approve and Ask for changes', 'Draft sitemap.pdf' in row and 'pDocOk' in row and 'pDocNo' in row, row[:200])
    # share & request review on a private file, in one step
    pg.evaluate("c=>{S.page='documents';S.cid=c;S.dtab='all';render()}", cid2); time.sleep(0.3)
    pidx = pg.evaluate("C(%s).docs.findIndex(d=>d.name==='Private.pdf')" % json.dumps(cid2))
    pg.evaluate("ACT.docAsk(%s)" % json.dumps('%s|%d' % (cid2, pidx))); wait(pg, "document.querySelector('#da-n')")
    check('the dialog says a private file will become visible', 'also makes it visible' in pg.content())
    pg.click('button[data-a=docAsk2]'); time.sleep(0.3)
    pd = pg.evaluate("C(%s).docs[%d]" % (json.dumps(cid2), pidx))
    check('a private file becomes visible and Pending review', pd['shared'] is True and pd['review']['status'] == 'Pending', pd)
    ph = pg.evaluate("(()=>{const c=C(%s);return pDocs(c,[])})()" % json.dumps(cid2))
    check('the client now sees it with Approve', 'Private.pdf' in ph and 'pDocOk' in ph)
    # share / hide toggle (not allowed while a review is pending)
    pg.evaluate("ACT.docShare(%s)" % json.dumps('%s|%d' % (cid2, pidx)))
    check('cannot hide a file while its review is pending', pg.evaluate("C(%s).docs[%d].shared" % (json.dumps(cid2), pidx)) is True)
    pg.evaluate("c=>{const d=C(c).docs[%d];d.review={...d.review,status:'Approved'}}" % pidx, cid2)
    pg.evaluate("ACT.docShare(%s)" % json.dumps('%s|%d' % (cid2, pidx)))
    check('a file can be hidden again once decided', pg.evaluate("C(%s).docs[%d].shared" % (json.dumps(cid2), pidx)) is False)
    # a file the client attached to a task can be approved or commented on, and a new upload starts again
    tid2 = pg.evaluate("c=>{const x=C(c);const t=x.tasks.find(t=>t.owner==='Client')||x.tasks[0];t.owner='Client';t.who='Asha Rao';t.evidence='Bank statement.pdf';t.evidencePath='';delete t.evCheck;S.dtab='client';render();return t.id}", cid2)
    check('a task upload appears as a client file needing a GoXL check', 'Bank statement.pdf' in pg.content() and 'docChk' in pg.content())
    pg.evaluate("ACT.docChk(%s)" % json.dumps('%s|t:%s' % (cid2, tid2))); wait(pg, "document.querySelector('#dc-n')")
    pg.click('button[data-a=docChk2]'); time.sleep(0.3)
    ec = pg.evaluate("c=>{const t=C(c).tasks.find(t=>t.evidence==='Bank statement.pdf');return t.evCheck}", cid2)
    check('approving a task upload stores the check on the task', ec and ec['status'] == 'Reviewed' and ec['by'], ec)
    check('the client is told it was approved', pg.evaluate("DB.outbox.some(m=>/GoXL approved/.test(m.subject||''))"))
    check('the portal shows the task upload as Approved by GoXL', 'Approved by GoXL' in pg.evaluate("(()=>{const c=C(%s);const t=c.tasks.find(t=>t.evidence==='Bank statement.pdf');return pDocs(c,[{src:'g',raw:t}])})()" % json.dumps(cid2)))
    pg.evaluate("c=>{const t=C(c).tasks.find(t=>t.evidence==='Bank statement.pdf');t.evidence='Bank statement v2.pdf'}", cid2)
    check('a newer upload on the same task starts as Needs GoXL check again', pg.evaluate("c=>{const t=C(c).tasks.find(t=>t.evidence==='Bank statement v2.pdf');return evChk(t)===undefined}", cid2))
    pg.evaluate("c=>{S.dtab='client';render()}", cid2)
    check('no page errors', not errs, errs)
n = len(results); f = results.count(False)
print('\n%d passed, %d failed' % (n - f, f)); sys.exit(1 if f else 0)
