"""Bank statement import: Excel is read, lines are recorded as expense / account head, re-upload is not counted twice."""
import os, time, io, datetime, openpyxl
from playwright.sync_api import sync_playwright
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'teamhub_ui.py')).read().split('with sync_playwright() as p:')[0])
wb = openpyxl.Workbook(); ws = wb.active
ws.append(['Statement of account']); ws.append(['Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'])
ws.append([datetime.date(2026, 12, 1), 'UPI-CANVA SUBSCRIPTION', 'R1', 500, None, 9500]); ws.append(['02/12/2026', 'NEFT CAPITAL FROM OWNER', 'R2', None, '2,000.00', '11,500.00'])
buf = io.BytesIO(); wb.save(buf); FILE = {'name': 'st.xlsx', 'mimeType': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'buffer': buf.getvalue()}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg, errs = page(b, CFG, seed()); pg.goto(BASE); login(pg); go(pg, 'accdash')
    pg.click('button[data-a=bkOpen]'); pg.fill('#bk-acc', 'Current'); pg.set_input_files('#bk-file', FILE); pg.click('button[data-a=bkRead]')
    wait(pg, "document.querySelectorAll('select[data-chg=bk]').length===2"); check('both Excel lines are read', True)
    check('a clean running balance raises no warning', 'does not add up' not in pg.inner_text('#main'))
    cat = pg.evaluate('ECATS[0]'); s = pg.locator('select[data-chg=bk]')
    s.nth(0).select_option('exp:' + cat); s.nth(1).select_option('head:Capital or owner money'); pg.click('button[data-a=bkRecord]'); flush(pg)
    items = pg.evaluate("window.__fake.tables.org_items")
    ex = [r['data'] for r in items if r['kind'] == 'expense']; bl = [r['data'] for r in items if r['kind'] == 'bankline']
    check('the debit becomes a pending expense', len(ex) == 1 and ex[0]['amt'] == 500 and ex[0]['status'] == 'Pending' and ex[0]['date'] == '2026-12-01', ex)
    check('both lines are saved', len(bl) == 2, bl)
    pg.set_input_files('#bk-file', FILE); pg.click('button[data-a=bkRead]'); wait(pg, "/Already recorded/.test(document.querySelector('#main').innerText)")
    check('a re-upload is not offered again', pg.locator('select[data-chg=bk]').count() == 0)
    # an expense typed by hand is matched, not recorded twice
    pg.evaluate("DB.expenses.unshift({id:'E-900',date:'2026-12-03',cat:ECATS[0],vendor:'Hand',desc:'x',amt:750,cid:null,by:'a',status:'Approved'});save()")
    ws.append(['04/12/2026', 'UPI-HAND PAID', 'R3', 750, None, 10750]); b2 = io.BytesIO(); wb.save(b2)
    pg.set_input_files('#bk-file', dict(FILE, buffer=b2.getvalue())); pg.click('button[data-a=bkRead]'); wait(pg, "document.querySelectorAll('select[data-chg=bk]').length===1")
    check('the hand-typed expense is suggested as a match', pg.locator('select[data-chg=bk]').input_value() == 'mexp:E-900')
    check('it shows as not matched before reconciling', 'E-900' in pg.inner_text('#main'))
    n = pg.evaluate('DB.expenses.length'); pg.click('button[data-a=bkRecord]'); flush(pg)
    check('matching adds no new expense', pg.evaluate('DB.expenses.length') == n)
    check('the month is now fully matched', 'Everything recorded for this month is matched' in pg.inner_text('#main'))
    check('no page errors', not errs, errs)
    b.close()
