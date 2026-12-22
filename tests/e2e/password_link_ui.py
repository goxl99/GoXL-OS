"""A reset or invite link must end with a saved password, even if the page is reloaded halfway."""
import os
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, 'auth_flow.py')).read().split('with sync_playwright() as p:')[0])

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg, errs = fresh(b)
    pg.goto(BASE); pg.wait_for_selector('#ae'); login(pg, 'asha@asha.in'); wait(pg, "!document.getElementById('auth').classList.contains('on') && document.getElementById('main').children.length")
    check('normal sign-in asks for no new password', not pg.query_selector('#ap2'))
    pg.goto('about:blank'); pg.goto(BASE + '#type=recovery'); pg.wait_for_selector('#ap2')
    pg.reload(); pg.wait_for_timeout(1500)
    check('still asked after reload', pg.query_selector('#ap2'))
    pg.fill('#ap', 'new-password-123'); pg.fill('#ap2', 'new-password-123'); pg.click('#af button[type=submit]'); wait(pg, "!document.getElementById('auth').classList.contains('on') && document.getElementById('main').children.length")
    pg.reload(); wait(pg, "!document.getElementById('auth').classList.contains('on') && document.getElementById('main').children.length")
    check('not asked again once saved', not pg.query_selector('#ap2'))
    check('no page errors', not [e for e in errs if 'Access is denied for this document' not in e], errs)
    b.close()
bad = [r for r in results if not r[1]]
print(len(results), 'checks,', len(bad), 'failed'); sys.exit(1 if bad else 0)
