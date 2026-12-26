"""Announcements: banner, tab and posting. Who may post or read is covered by tests/db."""
import os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'vision_ui.py')).read()
exec(src[:src.index('with sync_playwright() as p:')])
SEED = "window.__FAKE_SEED.announcements=[{id:'n1',title:'New: Vision Board',body:'Build yours',link:'vision/',starts_on:'2026-12-01',created_at:'2026-12-26'},{id:'n0',title:'Old',body:'',link:'',starts_on:'2026-01-01',ends_on:'2026-01-02',created_at:'2026-01-01'}];" 
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for role, cid, w in (('Super Admin', None, 1360), ('Project Manager', None, 1360), ('Tech Member', None, 1360), ('Client', 'c1', 1360), ('Client', 'c1', 390)):
        who = '%s %d' % (role, w)
        pg, errs = page(b, prof(role, cid), w=w); pg.add_init_script(SEED); pg.goto(BASE); pg.wait_for_selector('#annbar', timeout=8000)
        check(who + ': banner with Start building', 'New: Vision Board' in pg.inner_text('#annbar') and pg.is_visible('#annbar [data-go]'))
        check(who + ': one Announcements tab, 1 unread', pg.locator('.annlink').count() == 1 and pg.locator('.annc').inner_text() == '1')
        pg.screenshot(path='/tmp/ann_%s_%d.png' % (role.split()[0].lower(), w))
        if role == 'Super Admin':
            pg.click('.annlink'); pg.fill('#annform [name=title]', 'Second news'); pg.fill('#annform [name=body]', '<img src=x>')
            pg.evaluate("()=>{GXStore.sb.functions={invoke:async(n,o)=>{if(o.body.send){const r=window.__fake.tables.announcements.find(a=>a.id===o.body.id);r.emailed_at='now';r.emailed_to=7;return{data:{sent:7}}}return{data:{count:7}}}}}")
            pg.click('#annform [type=submit]'); pg.wait_for_timeout(800)
            check('posting offers to email, with a head count first', 'Tap again to email 7 people' in pg.inner_text('#annbox'), pg.inner_text('#annbox'))
            check('history shows the dates and a WhatsApp share', 'From ' in pg.inner_text('#annbox') and pg.locator('#annbox a[href^="https://wa.me/"]').count() == 2)
            pg.locator('#annbox [data-mail] >> nth=0').click(); pg.wait_for_timeout(800)
            check('second tap sends', 'Emailed to 7' in pg.inner_text('#annbox'), pg.inner_text('#annbox'))
            check('admin posts an announcement', pg.locator('#annbox article').count() == 3 and pg.locator('#annbox article img').count() == 0, errs)
            pg.screenshot(path='/tmp/ann_form.png'); pg.click('#annbox [data-close]')
            check('read ones leave the banner', pg.locator('#annbar').count() == 0 or 'Second' in pg.inner_text('#annbar'))
        else:
            pg.click('.annlink'); check(who + ': cannot post', pg.locator('#annform').count() == 0); pg.click('#annbox [data-close]')
            check(who + ': banner goes once read', pg.locator('#annbar').count() == 0)
        check(who + ': no script errors', not errs, errs)
    pg, errs = page(b, prof('Client', 'c1')); pg.add_init_script(SEED); pg.goto(BASE); pg.wait_for_selector('#annbar')
    pg.click('#annbar [data-go]'); pg.wait_for_selector('#board', state='visible', timeout=8000)
    check('Start building opens the Vision Board', '/vision/' in pg.url)
    b.close()
print(len(fails), 'failed'); sys.exit(1 if fails else 0)
