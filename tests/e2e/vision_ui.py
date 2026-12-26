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
    b.close()
print('%d failed' % len(fails)); sys.exit(1 if fails else 0)
