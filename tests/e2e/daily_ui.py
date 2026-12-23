"""Team Hub daily work: attendance, daily update, bulk tasks, projects, project split, task start/end times."""
import os, time
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'teamhub_ui.py')).read().split('with sync_playwright() as p:')[0])
STUB = "window.claude={use:async()=>({json:async()=>({tasks:[{title:'Build login',who:'Sumit Suman',due:'2027-01-05',priority:'High'},{title:'Test login',who:'Aarya Kapoor',due:'2027-01-08'}]})})};"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg, errs = page(b, CFG, seed()); pg.route('**/js/ai.js', lambda r: r.fulfill(body=STUB, content_type='application/javascript'))
    pg.goto(BASE); login(pg)
    wait(pg, "(window.__fake.tables.attendance||[]).length===1"); check('opening the app records attendance', True)
    pg.evaluate("S.page='tasks';S.tmode='hub';render()"); wait(pg, "document.querySelector('#dw-note') && /in at/.test(document.querySelector('#main').innerText)")
    pg.fill('#dw-note', 'Reviewed client plans'); pg.click('button[data-a=dwSave]')
    wait(pg, "window.__fake.tables.attendance[0].note==='Reviewed client plans'"); check('the daily update is saved', True)
    pg.click('button[data-a=dwBulk]'); pg.select_option('#dw-who', 'Sumit Suman'); pg.fill('#dw-lines', 'Call A\nCall B'); pg.click('button[data-a=dwBulkAdd]'); flush(pg)
    check('several tasks are added at once', len([t for t in rows(pg) if t['title'] in ('Call A', 'Call B') and t['who'] == 'Sumit Suman']) == 2)
    pg.click('button[data-a=dwSplit]'); pg.fill('#dw-name', 'Portal'); pg.select_option('#dw-biz', 'GoXL Tech'); pg.fill('#dw-desc', 'Build and test login')
    pg.click('button[data-a=dwDraft]'); pg.wait_for_selector('button[data-a=dwAssign]'); pg.click('button[data-a=dwAssign]'); flush(pg)
    made = [t for t in rows(pg) if t.get('project') == 'Portal']
    check('a project is split into assigned tasks', len(made) == 2 and made[0].get('projectId'), made)
    check('the project is listed under GoXL Tech', 'Portal' in pg.inner_text('#main') and '0 of 2 done' in pg.inner_text('#main'))
    tid = made[0]['id']
    pg.evaluate("ACT.ttMove('%s|progress')" % tid); pg.evaluate("ACT.ttMove('%s|done')" % tid); flush(pg)
    t = [x for x in rows(pg) if x['id'] == tid][0]; check('start and end time are recorded', t.get('startedAt') and t.get('doneAt'), t)
    pg.evaluate("render()"); pg.click('button[data-a=dwOut]'); wait(pg, "!!window.__fake.tables.attendance[0].check_out"); check('done for the day is recorded', True)
    pg.screenshot(path='/tmp/hub.png', full_page=True)
    check('no page errors', not errs, errs)
    b.close()
