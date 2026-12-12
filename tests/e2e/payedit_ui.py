"""Correct a payment: wrong amount fixed, cleared, validated, undone (demo mode)."""
import sys, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
results = []
def check(n, c, d=''):
    results.append((n, bool(c), d)); print(('PASS ' if c else 'FAIL ') + n + ('' if c else '  -> ' + str(d)))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1360, 'height': 900}).new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=DEMO, content_type='application/javascript'))
    pg.goto(BASE); time.sleep(1.2); pg.wait_for_selector('#nav .ni')
    inv = pg.evaluate("(()=>{for(const c of DB.clients){const i=c.invoices.find(x=>x.paid>0&&x.date);if(i)return [c.id,i.id,i.paid]}return null})()")
    check('demo has a paid invoice', inv is not None, inv)
    key = '%s|%s' % (inv[0], inv[1])
    def st(): return pg.evaluate("(k=>{const[a,b]=k.split('|');const c=C(a),i=c.invoices.find(x=>x.id===b);return {paid:i.paid,on:i.paidOn,ref:i.ref,s:invStatus(c,i)}})", key)
    def toast(): return pg.inner_text('#toast')
    pg.evaluate("k=>ACT.openInv(k)", key); pg.wait_for_selector('#pe-amt')
    check('the invoice shows a Correct the payment section', 'Correct the payment' in pg.inner_text('#md') and pg.locator('[data-a=payClear]').count() == 1)
    pg.fill('#pe-amt', '999999'); pg.click('[data-a=payEdit]'); check('more than the total is refused', 'between 0 and' in toast() and st()['paid'] == inv[2])
    pg.fill('#pe-amt', '21000'); pg.fill('#pe-on', '2099-01-01'); pg.click('[data-a=payEdit]'); check('a future date is refused', 'not in the future' in toast() and st()['paid'] == inv[2])
    pg.fill('#pe-on', '2026-12-10'); pg.fill('#pe-ref', 'UTR-21K'); pg.click('[data-a=payEdit]'); time.sleep(0.3)
    s = st()
    check('wrong 40% payment corrected to the 21,000 received', s['paid'] == 21000 and s['on'] == '2026-12-10' and s['ref'] == 'UTR-21K' and s['s'] == 'Partially paid', s)
    check('toast tells what changed', '21,000' in toast())
    pg.evaluate("k=>ACT.openInv(k)", key); pg.wait_for_selector('#pe-amt')
    check('the correction form is prefilled with the current payment', pg.input_value('#pe-amt') == '21000' and pg.input_value('#pe-ref') == 'UTR-21K')
    pg.click('[data-a=payClear]'); time.sleep(0.3); s = st()
    check('Clear payment marks it unpaid again', s['paid'] == 0 and s['on'] is None and s['ref'] == '' and s['s'] in ('Issued', 'Overdue'), s)
    pg.evaluate("S.page='invoices';render()"); time.sleep(0.3)
    pg.click('#undobar [data-a=undoLast]'); time.sleep(0.3)
    check('Undo brings the 21,000 back', st()['paid'] == 21000, st())
    pg.evaluate("k=>ACT.openInv(k)", key); pg.wait_for_selector('#pe-amt'); pg.fill('#pe-amt', str(inv[2])); pg.fill('#pe-on', '2026-12-02'); pg.click('[data-a=payEdit]'); time.sleep(0.3)
    check('setting the full amount makes it Paid again', st()['s'] == 'Paid', st())
    draft = pg.evaluate("(()=>{for(const c of DB.clients){const i=c.invoices.find(x=>!x.date&&!(x.paid>0));if(i)return c.id+'|'+i.id}return null})()")
    if draft:
        pg.evaluate("k=>ACT.openInv(k)", draft); time.sleep(0.3)
        check('an invoice that was never issued has no payment correction', pg.locator('#pe-amt').count() == 0)
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
