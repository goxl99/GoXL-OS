"""Vision Board: menu link per login, sign-in gate, web photo search, paste, account saving, wallpaper download.
Runs the page under its real Content-Security-Policy. Who can read a board is covered by tests/db."""
import sys, os, re, json, base64
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake_supabase.js')).read()
CSP = re.search(r'Content-Security-Policy "([^"]+)"', open(os.path.join(HERE, '../../web/goxlos/vision/.htaccess')).read()).group(1)
CFG = "window.GX_CONFIG={supabaseUrl:'https://fake.supabase.co',supabaseAnonKey:'k',siteUrl:'http://localhost/'};"
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP8z8Dwn4GBgYGJAQoAAB0MAgKgW1Z2AAAAAElFTkSuQmCC')
fails = []
TECH = ";(function(){const c=window.supabase.createClient(),rpc=c.rpc;c.rpc=async(n,a)=>n==='tech_home'?{data:{tasks:[],projects:[],files:[],shared:[],running:null,dash:false},error:null}:rpc(n,a)})();"
# the same sample client the sign-in test uses
AUTH = open(os.path.join(HERE, 'auth_flow.py')).read()
ns = {}; exec(AUTH[AUTH.index('client = '):AUTH.index('seed = {')], ns); CLIENTS = [ns['client']]
def check(n, c, d=''):
    print(('PASS ' if c else 'FAIL ') + n + ('' if c else '  -> ' + str(d)))
    if not c: fails.append(n)
def page(b, profile, signed=True, board=None, w=1360):
    ctx = b.new_context(viewport={'width': w, 'height': 900}, accept_downloads=True); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if 'Content Security Policy' in m.text else None)
    seed = {'clients': CLIENTS, 'client_items': [], 'org_items': [], 'settings': [], 'profiles': [profile], 'vision_boards': [board] if board else []}
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=CFG, content_type='application/javascript'))
    pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=FAKE + TECH, content_type='application/javascript'))
    def vision(r):
        resp = r.fetch(); r.fulfill(response=resp, headers={**resp.headers, 'content-security-policy': CSP})
    pg.route('**/goxlos/vision/', vision)
    hit = {'index': 1, 'imageinfo': [{'thumburl': 'https://thumb.wikimedia.org/x.png', 'extmetadata': {'LicenseShortName': {'value': 'CC BY-SA 4.0'}, 'Artist': {'value': '<a href="x">Ravi Photo</a>'}}}]}
    pg.route('https://commons.wikimedia.org/**', lambda r: r.fulfill(json={'query': {'pages': {'1': hit}}}, headers={'access-control-allow-origin': '*'}))
    pg.route('https://thumb.wikimedia.org/**', lambda r: r.fulfill(body=PNG, content_type='image/png', headers={'access-control-allow-origin': '*'}))
    user = {profile['email']: {'id': profile['id'], 'password': 'x'}}
    session = json.dumps({'user': {'id': profile['id'], 'email': profile['email']}, 'access_token': 't'})
    pg.add_init_script('window.__FAKE_SEED=%s;window.__FAKE_USERS=%s;localStorage.setItem("gxos.tour.v1.%s","1");%s' % (
        json.dumps(seed), json.dumps(user), profile['id'], 'sessionStorage.setItem("fake-session",%s);' % json.dumps(session) if signed else ''))
    return pg, errs
def prof(role, cid=None):
    return {'id': 'u-1', 'email': 'a@goxl.in', 'name': 'Asha Shah', 'role': role, 'status': 'Active', 'access': {}, 'client_id': cid}
saved = lambda pg: pg.evaluate("window.__fake.tables.vision_boards[0] || null")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for role, cid in (('Super Admin', None), ('Project Manager', None), ('Tech Member', None), ('Client', 'c1')):
        pg, errs = page(b, prof(role, cid)); pg.goto(BASE); pg.wait_for_timeout(2500)
        link = pg.locator('.visionlink')
        check(role + ' sees one Vision Board link', link.count() == 1 and link.is_visible(), (link.count(), errs, pg.inner_text('body')[:200]))
    pg, errs = page(b, prof('Client', 'c1'), signed=False); pg.goto(BASE + 'vision/'); pg.wait_for_timeout(1200)
    check('signed out: asked to sign in, board hidden', 'Sign in to GoXL OS' in pg.inner_text('#gate') and not pg.is_visible('#board'))
    pg, errs = page(b, {**prof('Client', 'c1'), 'status': 'Disabled'}); pg.goto(BASE + 'vision/'); pg.wait_for_timeout(1200)
    check('disabled login is refused', not pg.is_visible('#board'))
    pg, errs = page(b, prof('Client', 'c1')); pg.goto(BASE + 'vision/'); pg.wait_for_selector('#board', state='visible')
    check('name prefilled', pg.input_value('#name') == 'Asha')
    check('guide is open on an empty board', pg.evaluate("document.getElementById('guide').open"))
    check('categories run Personal, Professional, Learning', pg.locator('#cats button').all_inner_texts() == ['1. Personal', '2. Professional', '3. Learning'], pg.locator('#cats button').all_inner_texts())
    check('about section lists the three parts in order', [x.split('.')[0] for x in pg.locator('#about li').all_inner_texts()] == ['Personal', 'Professional', 'Learning'], pg.locator('#about li').all_inner_texts())
    check('category is explained under its button', pg.inner_text('#catnote').startswith('Your life outside work'))
    check('library tiles are real photos', pg.evaluate("[...document.querySelectorAll('#lib img')].every(i=>i.src.startsWith('https://thumb.wikimedia.org/'))"))
    check('GoXL logo is shown', pg.evaluate("document.getElementById('brand').naturalWidth>0"))
    pg.click('#lib button >> nth=0'); pg.wait_for_timeout(1600)
    check('goal saved to the account', saved(pg) and saved(pg)['user_id'] == 'u-1' and len(saved(pg)['data']['goals']) == 1, saved(pg))
    pg.click('button[data-a=find]'); pg.wait_for_selector('.found img'); pg.click('.found img'); pg.wait_for_timeout(1600)
    check('web photo is stored in the board', saved(pg)['data']['goals'][0]['pic'].startswith('data:image/jpeg'), errs)
    check('photo credit is kept', saved(pg)['data']['goals'][0]['credit'] == 'Photo: Ravi Photo, CC BY-SA 4.0, Wikimedia Commons', saved(pg)['data']['goals'][0]['credit'])
    pg.evaluate("saved_=D.goals[0].pic; D.goals[0].pic=''")
    pg.evaluate("""b64=>{const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)),dt=new DataTransfer();dt.items.add(new File([bytes],'a.png',{type:'image/png'}));
      document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true}))}""", base64.b64encode(PNG).decode())
    pg.wait_for_timeout(1600)
    check('a copied picture can be pasted', saved(pg)['data']['goals'][0]['pic'].startswith('data:image/'), errs)
    pg.fill('#goals input[data-k=target]', '100'); pg.wait_for_timeout(1600)
    check('typing is saved', saved(pg)['data']['goals'][0]['target'] == '100' and pg.inner_text('#save') == 'Saved')
    pg.click('#cats [data-c="2"]'); pg.click('#lib button >> nth=0'); pg.click('#cats [data-c="1"]'); pg.click('#lib button >> nth=0')
    heads = pg.locator('#goals h3.cat').all_inner_texts()
    check('goals are grouped in category order', heads == ['1. Personal', '2. Professional', '3. Learning'], heads)
    pg.locator('#goals .card >> nth=0').locator('select[data-cat]').select_option('Learning'); pg.wait_for_timeout(1600)
    check('a goal can be moved to another category', saved(pg)['data']['goals'][0].get('cat') == 'Learning' and pg.locator('#goals h3.cat').all_inner_texts() == ['2. Professional', '3. Learning'], saved(pg)['data']['goals'])
    with pg.expect_download() as dl: pg.click('button[data-s=wall]')
    check('wallpaper downloads', dl.value.suggested_filename.endswith('.png'))
    check('no script or security-rule errors', not errs, errs)
    pg.screenshot(path='/tmp/vision.png')
    board = saved(pg)
    pg, errs = page(b, prof('Client', 'c1'), board={'user_id': 'u-1', 'data': board['data']}, w=390)
    pg.goto(BASE + 'vision/'); pg.wait_for_selector('#goals .card')
    check('saved board comes back on a phone', pg.input_value('#goals .card[data-i="0"] input[data-k=target]') == '100')
    check('chosen category comes back', pg.input_value('#goals .card[data-i="0"] select[data-cat]') == 'Learning')
    check('guide stays closed once there are goals', not pg.evaluate("document.getElementById('guide').open"))
    check('no sideways scroll on a phone', pg.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    pg.screenshot(path='/tmp/vision_phone.png')
    pg, errs = page(b, prof('Client', 'c1'))
    pg.route('https://thumb.wikimedia.org/**', lambda r: r.abort())
    pg.goto(BASE + 'vision/'); pg.wait_for_selector('#board', state='visible'); pg.wait_for_timeout(1500)
    check('drawing is shown if a photo cannot load', pg.evaluate("[...document.querySelectorAll('#lib img')].some(i=>i.src.startsWith('data:image/svg'))"))
    # the goal system
    pg, errs = page(b, prof('Client', 'c1')); pg.goto(BASE + 'vision/'); pg.wait_for_selector('#board', state='visible')
    for i in (0, 1, 2): pg.click('#lib button >> nth=%d' % i)
    check('at most 2 goals in one area', pg.locator('#goals .card').count() == 2 and 'Travel already has 2' in pg.inner_text('#top'), pg.inner_text('#top'))
    check('a goal without numbers is not ready', 'Not ready: add number, identity line, monthly cost' in pg.locator('[data-ready]').first.inner_text(), pg.locator('[data-ready]').first.inner_text())
    card = pg.locator('#goals .card[data-i="0"]')
    for k, v in (('target', '200000'), ('identity', 'I am a person who travels yearly'), ('detail', 'May'), ('cost', '30000')): card.locator('[data-k=%s]' % k).fill(v)
    check('goal turns ready once filled', card.locator('[data-ready]').inner_text() == 'Ready for your board.', card.locator('[data-ready]').inner_text())
    pg.fill('#income', '50000')
    check('40 percent money rule warns', '60% of your income' in pg.inner_text('#warns'), pg.inner_text('#warns'))
    pg.click('#tabs [data-t="1"]'); pg.click('#lib button >> nth=2')
    check('two big assets in a year warns', 'more than one of home, car and travel' in pg.inner_text('#warns'))
    check('worksheet lists all areas', all(n in pg.inner_text('#sheet') for n in ('Money', 'Home / Family', 'Vehicle / Asset', 'Travel 1', 'Travel 2', 'Career / Stage', 'Audience / Brand', 'Body / Health')))
    for t_ in ('4', '3'): pg.click('#tabs [data-t="%s"]' % t_); pg.click('#lib button >> nth=0')
    boxes = pg.locator('#daily input')
    for i in range(3): boxes.nth(i).check()
    boxes.nth(3).click()
    check('only a top 3 for the day', pg.locator('#daily input:checked').count() == 3)
    card.locator('summary').click()
    for i in range(2, 7): card.locator('.days button').nth(i).click()
    check('5 of 7 days passes the week', '5/5 days · 1' in pg.inner_text('#weekly'), pg.inner_text('#weekly'))
    pg.set_input_files('#mefile', files=[{'name': 'me.png', 'mimeType': 'image/png', 'buffer': PNG}]); pg.wait_for_selector('#mepic img')
    n = pg.locator('#goals .card').count()
    btn = pg.locator('#goals .card[data-i="1"] [data-a=done]'); btn.click(); btn.click()
    pg.set_input_files('#proofs input[data-proof]', files=[{'name': 'p.png', 'mimeType': 'image/png', 'buffer': PNG}]); pg.wait_for_selector('#proofs figure img')
    check('achieved goal moves to the Proof Wall', pg.locator('#goals .card').count() == n - 1 and pg.locator('#proofs figure').count() == 1)
    pg.click('#donemonth'); pg.locator('[data-plan="1"]').check(); pg.wait_for_timeout(1600)
    d = saved(pg)['data']
    check('system answers are saved', d['income'] == '50000' and d['me'].startswith('data:image/') and d['proofs'][0]['pic'].startswith('data:image/') and d['plan'] == [1] and len(d['top']['a']) == 3, {k: str(v)[:40] for k, v in d.items()})
    for layout in ('collage', 'polaroid', 'system', 'grid'):
        pg.select_option('#layout', layout)
        with pg.expect_download() as dl: pg.click('button[data-s=a4]')
        dl.value.save_as('/tmp/board_%s.png' % layout)
    from struct import unpack
    size = lambda f: unpack('>II', open(f, 'rb').read(24)[16:])
    check('A4 prints landscape', size('/tmp/board_system.png') == (3508, 2480) and size('/tmp/board_grid.png') == (3508, 2480), (size('/tmp/board_system.png'), size('/tmp/board_grid.png')))
    pg.select_option('#phone', '1080x1920')
    with pg.expect_download() as dl: pg.click('button[data-s=wall]')
    dl.value.save_as('/tmp/board_wall.png')
    check('phone wallpaper stays portrait', size('/tmp/board_wall.png') == (1080, 1920), size('/tmp/board_wall.png'))
    pg.select_option('#layout', 'collage'); pg.select_option('#theme', 'custom')
    pg.eval_on_selector('[data-c=bg]', "e => { e.value = '#102a43'; e.dispatchEvent(new Event('input')) }")
    pg.select_option('#stick', 'pins'); pg.wait_for_timeout(1500)
    px = pg.evaluate("[...document.getElementById('prev').getContext('2d').getImageData(2, 2, 1, 1).data]")
    check('own colours and sticking style apply', px[:3] == [16, 42, 67] and pg.evaluate("D.stick + D.theme") == 'pinscustom' and not errs, [px, errs])
    check('all four board styles download', all(os.path.getsize('/tmp/board_%s.png' % k) > 20000 for k in ('collage','polaroid','system','grid')) and not errs, errs)
    again, errs2 = page(b, prof('Client', 'c1'), board={'user_id': 'u-1', 'data': d}, w=390); again.goto(BASE + 'vision/'); again.wait_for_selector('#goals .card')
    check('everything comes back on a phone', again.input_value('#income') == '50000' and again.locator('#mepic img').count() == 1 and again.locator('#proofs figure img').count() == 1 and again.locator('[data-plan="1"]').is_checked() and not errs2, errs2)
    check('still no sideways scroll on a phone', again.evaluate('document.documentElement.scrollWidth<=innerWidth'), again.evaluate('document.documentElement.scrollWidth'))
    b.close()
print('%d failed' % len(fails)); sys.exit(1 if fails else 0)
