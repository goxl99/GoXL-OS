"""Undo for money entries: payment, expense, invoice issue, bill delete, conflicts and history (demo mode)."""
import sys, json, os, time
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
    def go(page): pg.evaluate("p=>{S.page=p;render()}", page); time.sleep(0.25)
    go('invoices')
    check('no undo bar content before any change', pg.locator('#undobar .btn').count() == 0)
    inv = pg.evaluate("(()=>{for(const c of DB.clients){const i=c.invoices.find(x=>x.paid===0);if(i)return [c.id,i.id,i.paid]}return null})()")
    check('demo has an unpaid issued invoice to use', inv is not None, inv)
    key = '%s|%s' % (inv[0], inv[1])
    def paid(): return pg.evaluate("(k=>{const[a,b]=k.split('|');return C(a).invoices.find(x=>x.id===b).paid})", key)
    def dated(): return pg.evaluate("(k=>{const[a,b]=k.split('|');return C(a).invoices.find(x=>x.id===b).date||''})", key)
    pg.evaluate("k=>ACT.issueInv(k)", key); time.sleep(0.3)
    check('invoice issued', dated() != '', dated()); go('invoices')
    check('undo bar names the invoice issue', 'Invoice issued' in pg.inner_text('#undobar'))
    pg.click('#undobar [data-a=undoLast]'); time.sleep(0.3)
    check('Undo takes the invoice back to draft', dated() == '' and 'email already sent' in pg.inner_text('#toast'), dated())
    pg.evaluate("k=>ACT.issueInv(k)", key); time.sleep(0.3)
    pg.evaluate("k=>ACT.openInv(k)", key); pg.wait_for_selector('#pamt'); pg.fill('#pamt', '1000'); pg.fill('#pref', 'UTR-1'); pg.click('[data-a=payInv]'); time.sleep(0.3)
    check('payment recorded', paid() == 1000, paid())
    go('invoices')
    check('undo bar names the last change', 'Payment recorded' in pg.inner_text('#undobar'))
    pg.click('#undobar [data-a=undoLast]'); time.sleep(0.3)
    check('Undo puts the payment back', paid() == 0 and 'Undone' in pg.inner_text('#toast'), paid())
    go('invoices'); check('bar then offers the change before it', 'Invoice issued' in pg.inner_text('#undobar'))
    # expense add
    n0 = pg.evaluate("DB.expenses.length"); go('expenses')
    pg.evaluate("ACT.addExp()"); pg.wait_for_selector('#xa'); pg.fill('#xa', '4321'); pg.fill('#xv', 'Wrong vendor'); pg.click('[data-a=saveExp]'); time.sleep(0.5)
    check('expense added', pg.evaluate("DB.expenses.length") == n0 + 1)
    check('undo bar on the Expenses page', 'Expense or bill added' in pg.inner_text('#undobar'))
    pg.click('#undobar [data-a=undoLast]'); time.sleep(0.3)
    check('Undo removes the wrong expense', pg.evaluate("DB.expenses.length") == n0 and not pg.evaluate("DB.expenses.some(e=>e.vendor==='Wrong vendor')"))
    # conflict: someone else changes the record after the payment
    pg.evaluate("k=>ACT.openInv(k)", key); pg.wait_for_selector('#pamt'); pg.fill('#pamt', '500'); pg.click('[data-a=payInv]'); time.sleep(0.3)
    pg.evaluate("(k=>{const[a,b]=k.split('|');C(a).invoices.find(x=>x.id===b).ref='changed elsewhere'})", key)
    go('invoices'); pg.click('#undobar [data-a=undoLast]'); time.sleep(0.3)
    check('a record changed by someone else is left alone', paid() == 500 and 'Nothing was undone' in pg.inner_text('#toast'), (paid(), pg.inner_text('#toast')))
    # history list with two entries
    pg.evaluate("k=>ACT.openInv(k)", key); pg.wait_for_selector('#pamt'); pg.fill('#pamt', '200'); pg.click('[data-a=payInv]'); time.sleep(0.3)
    pg.evaluate("ACT.apExp(DB.expenses.find(e=>e.status==='Pending')?.id||DB.expenses[0].id)"); time.sleep(0.3)
    go('payments')
    check('Payments page shows the undo bar with history', pg.locator('#undobar [data-a=undoList]').count() == 1)
    pg.click('#undobar [data-a=undoList]'); pg.wait_for_selector('[data-a=undoOne]')
    check('history lists the changes', pg.locator('[data-a=undoOne]').count() >= 2)
    pg.locator('[data-a=undoOne]').first.click(); time.sleep(0.3)
    check('undoing from the history works', 'Undone' in pg.inner_text('#toast'))
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
