"""Add past invoice: dialog, validation, totals, payment, file, undo (demo mode)."""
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
    def go(page): pg.evaluate("p=>{S.page=p;render()}", page); time.sleep(0.25)
    go('invoices')
    check('Invoices page has the Add past invoice button next to New invoice', pg.locator('button[data-a=pastInv]').count() == 1 and pg.locator('button[data-a=newInv]').count() >= 1)
    pg.click('button[data-a=pastInv]'); pg.wait_for_selector('#pi-base')
    def toast(): return pg.inner_text('#toast')
    pg.click('[data-a=savePastInv]'); check('a name is required', 'what the invoice was for' in toast().lower())
    pg.fill('#pi-ms', 'Advance (old)'); pg.click('[data-a=savePastInv]'); check('an amount is required', 'amount before GST' in toast())
    pg.fill('#pi-base', '100000'); pg.click('[data-a=savePastInv]'); check('a date is required', 'invoice date' in toast().lower())
    pg.fill('#pi-date', '2099-01-01'); pg.click('[data-a=savePastInv]'); check('a future date is refused', 'future' in toast())
    pg.fill('#pi-date', '2026-10-15'); pg.fill('#pi-paid', '999999'); pg.click('[data-a=savePastInv]'); check('received more than the total is refused', 'cannot be more' in toast())
    check('total with GST is shown', '1,18,000' in pg.inner_text('#pi-t'), pg.inner_text('#pi-t'))
    cid = pg.input_value('#pi-c'); n0 = pg.evaluate("c=>C(c).invoices.length", cid)
    pg.check('#pi-full'); check('Paid in full fills the amount and date', pg.input_value('#pi-paid') == '118000' and pg.input_value('#pi-pon') == '2026-10-15')
    pg.fill('#pi-no', 'OLD/25-26/014'); pg.fill('#pi-ref', 'UTR-77')
    pg.set_input_files('#pi-f', files=[{'name': 'old-invoice.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 x'}])
    pg.click('[data-a=savePastInv]'); time.sleep(0.5)
    i = pg.evaluate("c=>C(c).invoices.find(x=>x.id==='OLD/25-26/014')", cid)
    check('invoice saved with its own number, amounts and payment', i and i['base'] == 100000 and i['paid'] == 118000 and i['paidOn'] == '2026-10-15' and i['ref'] == 'UTR-77' and i['past'] is True and i['date'] == '2026-10-15', i)
    check('it shows as Paid and counts in the list', pg.evaluate("c=>invStatus(C(c),C(c).invoices.find(x=>x.id==='OLD/25-26/014'))", cid) == 'Paid' and 'OLD/25-26/014' in pg.inner_text('#main'))
    check('the file name is kept on the invoice and in client documents', i['docs'][0]['name'] == 'old-invoice.pdf' and pg.evaluate("c=>C(c).docs.some(d=>d.name==='old-invoice.pdf')", cid))
    pg.click('button[data-a=pastInv]'); pg.wait_for_selector('#pi-base'); pg.fill('#pi-ms', 'dup'); pg.fill('#pi-base', '10'); pg.fill('#pi-date', '2026-10-01'); pg.fill('#pi-no', 'old/25-26/014'); pg.click('[data-a=savePastInv]')
    check('a repeated number is refused', 'already has an invoice' in toast() and pg.evaluate("c=>C(c).invoices.length", cid) == n0 + 1)
    pg.fill('#pi-no', ''); pg.fill('#pi-paid', '0'); pg.fill('#pi-date', '2020-01-01'); pg.click('[data-a=savePastInv]'); time.sleep(0.4)
    j = pg.evaluate("c=>C(c).invoices[C(c).invoices.length-1]", cid)
    check('without a number it gets the next INV number, unpaid and overdue', j['id'].startswith('INV-') and j['paid'] == 0 and pg.evaluate("c=>invStatus(C(c),C(c).invoices[C(c).invoices.length-1])", cid) == 'Overdue', j)
    go('invoices'); check('undo bar offers to remove the wrong past invoice', 'Past invoice added' in pg.inner_text('#undobar'))
    pg.click('#undobar [data-a=undoLast]'); time.sleep(0.3)
    check('Undo removes it again', pg.evaluate("c=>C(c).invoices.length", cid) == n0 + 1)
    pg.evaluate("c=>{S.page='clients';S.cid=c;S.tab='invoices';render()}", cid); time.sleep(0.3)
    pg.evaluate("c=>ACT.openClient(c)", cid); time.sleep(0.3); pg.evaluate("S.tab='invoices';render()"); time.sleep(0.3)
    check('client Invoices tab has the button too', pg.locator('button[data-a=pastInv]').count() == 1)
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
