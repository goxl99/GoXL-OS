"""Plan a meeting, client request, confirm/decline, mark completed -> session, decisions and review from both sides,
and each client sees only their own meetings (demo mode)."""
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
    cl = pg.evaluate("DB.clients.filter(c=>c.start).map(c=>c.id)")
    check('demo has two clients with a start date', len(cl) >= 2, cl)
    A, B = cl[0], cl[1]
    # plan from the calendar
    pg.evaluate("S.page='calendar';render()"); time.sleep(0.3)
    check('calendar has a Plan a meeting button', pg.locator('[data-a=planMeet]').count() == 1)
    pg.click('[data-a=planMeet]'); pg.wait_for_selector('#pm-c')
    pg.select_option('#pm-c', A); pg.fill('#pm-t', 'Pricing review'); pg.fill('#pm-d', '2026-12-20'); pg.fill('#pm-h', '15:30'); pg.click('[data-a=planSave]'); time.sleep(0.3)
    m = pg.evaluate("(a=>{const c=C(a);return c.meetings.find(m=>m.title==='Pricing review')})", A)
    check('planned meeting saved as Scheduled with a real date', m and m['status'] == 'Scheduled' and m['date'] == '2026-12-20' and m['time'] == '15:30', m)
    check('planned meeting shows on the calendar date', pg.evaluate("calEvents().some(e=>/Pricing review/.test(e.t||e.title||e.l||JSON.stringify(e)))"))
    # from a client page the client is locked
    pg.evaluate("a=>{S.portal=false;S.page='clients';S.cid=a;S.tab='meetings';render()}", B); time.sleep(0.3)
    pg.click('[data-a=planMeet]'); pg.wait_for_selector('#pm-c')
    opts = pg.evaluate("[...$('#pm-c').options].map(o=>o.value)")
    check('from a client page the form is for that client only', opts == [B] and pg.evaluate("$('#pm-c').disabled"), opts)
    pg.click('[data-a=closeM]')
    # client request
    pg.evaluate("a=>{S.portal=true;S.psign=true;S.cid=a;S.ptab='meetings';render()}", B); time.sleep(0.4)
    pt = pg.inner_text('#main')
    check('portal of client B does not show client A meeting', 'Pricing review' not in pt, pt[:200])
    pg.evaluate("ACT.reqMeet('%s')" % B); pg.wait_for_selector('#rq1'); pg.fill('#rq1', 'Discuss packaging'); pg.fill('#rq2', 'Friday morning'); pg.click('[data-a=sendReq]'); time.sleep(0.4)
    check('request recorded as a Requested meeting', pg.evaluate("C('%s').meetings.some(m=>m.status==='Requested'&&m.title==='Discuss packaging'&&m.from==='client')" % B))
    check('client sees their request as waiting', 'Waiting for GoXL to confirm' in pg.inner_text('#main') and 'Discuss packaging' in pg.inner_text('#main'))
    # staff side
    pg.evaluate("S.portal=false;S.page='meetings';render()"); time.sleep(0.3)
    check('Meetings page lists the request', 'Meeting requests (1)' in pg.inner_text('#main'))
    pg.evaluate("S.page='calendar';render()"); time.sleep(0.3)
    check('calendar tells about the waiting request', '1 meeting request waiting' in pg.inner_text('#main'))
    rid = pg.evaluate("C('%s').meetings.find(m=>m.status==='Requested').id" % B)
    pg.evaluate("ACT.openMeeting('%s|%s')" % (B, rid)); pg.wait_for_selector('#rc-d')
    pg.fill('#rc-d', '2026-12-18'); pg.fill('#rc-h', '10:00'); pg.fill('#rc-n', 'See you then'); pg.click('[data-a=reqOk]'); time.sleep(0.3)
    m = pg.evaluate("(a=>C(a).meetings.find(m=>m.title==='Discuss packaging'))", B)
    check('confirming schedules it with date, time and note', m['status'] == 'Scheduled' and m['date'] == '2026-12-18' and m['note'] == 'See you then', m)
    # decline path
    pg.evaluate("a=>{C(a).meetings.push({id:'M-DEC',title:'Too soon',type:'Founder session',day:1,time:'',status:'Requested',from:'client',pref:'today',minutes:null});render()}", B)
    pg.evaluate("ACT.reqConfirm('%s|M-DEC')" % B); pg.wait_for_selector('#rc-n'); pg.fill('#rc-n', 'Next week please'); pg.click('[data-a=reqNo]'); time.sleep(0.3)
    check('declining records the reason', pg.evaluate("(a=>{const m=C(a).meetings.find(x=>x.id==='M-DEC');return m.status==='Declined'&&m.note==='Next week please'})", B))
    # reschedule
    pg.evaluate("ACT.openMeeting('%s|%s')" % (B, rid)); pg.wait_for_selector('[data-a=mDone]')
    check('scheduled meeting offers Mark completed, Reschedule, Cancel', pg.locator('[data-a=mMove]').count() == 1 and pg.locator('[data-a=mCancel]').count() == 1)
    pg.click('[data-a=mMove]'); pg.wait_for_selector('#mv-d'); pg.fill('#mv-d', '2026-12-19'); pg.click('[data-a=mMoveOk]'); time.sleep(0.3)
    check('rescheduling moves the date', pg.evaluate("(a=>C(a).meetings.find(m=>m.title==='Discuss packaging').date)", B) == '2026-12-19')
    # mark completed -> session
    n0 = pg.evaluate("C('%s').sessions.length" % B)
    pg.evaluate("ACT.openMeeting('%s|%s')" % (B, rid)); pg.wait_for_selector('[data-a=mDone]'); pg.click('[data-a=mDone]'); time.sleep(0.5)
    s = pg.evaluate("(a=>{const c=C(a);return c.sessions[c.sessions.length-1]})", B)
    check('Mark completed creates a Completed session from the meeting', pg.evaluate("C('%s').sessions.length" % B) == n0 + 1 and s['status'] == 'Completed' and s['topic'] == 'Discuss packaging' and s['date'] == '2026-12-19', s)
    check('the meeting moves on to the minutes step and links its session', pg.evaluate("(a=>{const m=C(a).meetings.find(m=>m.title==='Discuss packaging');return m.status==='Awaiting transcript'&&m.sn===%d})" % s['n'], B))
    check('the session form opens with the team review box', pg.locator('textarea:near(:text("Our review of the session"))').count() >= 1)
    # team adds decision + review
    pg.click('[data-a=sdAdd]'); time.sleep(0.2)
    pg.locator('#md input.inp').first.fill('Switch to recycled boxes'); pg.locator('#md input.inp').first.dispatch_event('change')
    rv = pg.locator('#md label:has-text("Our review") textarea'); rv.fill('Good session, clear next steps'); rv.dispatch_event('change')
    pg.click('[data-a=sdSave]'); time.sleep(0.3)
    s = pg.evaluate("(a=>{const c=C(a);return c.sessions[c.sessions.length-1]})", B)
    check('team decision and review are saved', s['decisions'][0]['t'] == 'Switch to recycled boxes' and s['decisions'][0]['by'] == 'goxl' and (s.get('rev') or {}).get('t') == 'Good session, clear next steps', s)
    # client side of the session
    pg.evaluate("a=>{S.portal=true;S.psign=true;S.cid=a;S.ptab='sessions';render()}", B); time.sleep(0.4)
    t = pg.inner_text('#main')
    check('client sees the decision and the GoXL review', 'Switch to recycled boxes' in t and 'Good session, clear next steps' in t)
    pg.fill('#psd-%d' % s['n'], 'We will send samples by Monday'); pg.click('[data-a=pSesAddDec]'); time.sleep(0.3)
    s = pg.evaluate("(a=>{const c=C(a);return c.sessions[c.sessions.length-1]})", B)
    check('client can add a decision of their own', len(s['decisions']) == 2 and s['decisions'][1]['by'] == 'client' and s['decisions'][1]['t'].startswith('We will send'), s['decisions'])
    pg.click('[data-a=pSesFb][data-v$="|5"]'); time.sleep(0.3)
    check('client can review the session', pg.evaluate("(a=>{const c=C(a);return c.sessions[c.sessions.length-1].fb.stars})", B) == 5)
    check('the star rating is kept as Good for the old summary', pg.evaluate("(a=>{const c=C(a);return c.sessions[c.sessions.length-1].fb.rating})", B) == 'Good')
    check('the rating shows as stars', '\u2605' in pg.inner_text('#main') and '5/5' in pg.inner_text('#main'))
    pg.evaluate("S.portal=false;S.page='clients';S.cid='%s';S.tab='sessions';render()" % B); time.sleep(0.3); pg.evaluate("ACT.sesOpen('%s|%d')" % (B, s['n'])); pg.wait_for_selector('#md')
    check('the team sees the client-added decision and the client review', 'Added by the client' in pg.inner_text('#md') and 'Client feedback' in pg.inner_text('#md'))
    pg.click('[data-a=closeM]')
    # cancel
    pg.evaluate("ACT.openMeeting('%s|%s')" % (A, pg.evaluate("C('%s').meetings.find(m=>m.title==='Pricing review').id" % A))); pg.wait_for_selector('[data-a=mCancel]'); pg.click('[data-a=mCancel]'); time.sleep(0.3)
    check('cancel marks the meeting Cancelled', pg.evaluate("(a=>C(a).meetings.find(m=>m.title==='Pricing review').status)", A) == 'Cancelled')
    pg.evaluate("a=>{S.portal=true;S.psign=true;S.cid=a;S.ptab='meetings';render()}", A); time.sleep(0.3)
    check('client A sees only their own meetings (not B)', 'Discuss packaging' not in pg.inner_text('#main'))
    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
