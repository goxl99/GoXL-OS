"""First-run state: a brand-new database has no clients. No module may show a blank or broken page."""
import sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
PAGES = ['overview','tasks','calendar','support','crm','proposals','contracts','clients','projects','meetings','preport',
         'accdash','invoices','payments','expenses','bills','team','users','reports','documents','communication','integrations','settings']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1360, 'height': 900}).new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body="window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}", content_type='application/javascript'))
    pg.goto(BASE); pg.wait_for_selector('#nav .ni')
    pg.evaluate("""() => { window.GX_DEMO = false; GXApp.setDB({clients:[],leads:[],proposals:[],contracts:[],team:[],expenses:[],comms:[],bills:[],
        notif:{freq:'x',quiet:'y'},users:[],ai:{tier:'default',features:{minutes:true,plan:true,reports:true,assistant:true,support:true},log:[]}}); GXApp.S.cid=GXApp.S.sc=GXApp.S.rc=GXApp.S.dc=null; }""")
    welcome, ok, blank = [], [], []
    for n in PAGES:
        pg.evaluate("n => go(n)", n)
        t = pg.inner_text('#main').strip()
        if not t: blank.append(n)
        elif 'Welcome to GoXL OS' in t: welcome.append(n)
        else: ok.append(n)
    print('render normally:', ok); print('friendly welcome card:', welcome); print('BLANK:', blank)
    # a client-portal login whose workspace has no plan yet
    pg.evaluate("""() => { const c={id:'cx',code:'GXL-C-0009',name:'New Co',founder:'Asha',status:'Onboarding',start:'2026-12-14',stages:[],deliverables:[],tasks:[],meetings:[],invoices:[],docs:[],activity:[],support:[],sessions:[],portal:[],weeks:{}};
        GXApp.setDB({clients:[c],leads:[],proposals:[],contracts:[],team:[],expenses:[],comms:[],bills:[],notif:{freq:'x',quiet:'y'},users:[],ai:{tier:'default',features:{},log:[]}});
        window.GX_ME={id:'u',name:'Asha',email:'a@b.c',role:'Client',isClient:true,clientId:'cx'}; const S=GXApp.S; S.portal=true;S.psign=true;S.cid='cx';S.ptab='home'; render(); }""")
    t = pg.inner_text('#main'); print('portal, no plan yet ->', t[:90].replace('\n',' | '))
    print('errors:', errs)
    b.close(); sys.exit(1 if blank or errs else 0)
