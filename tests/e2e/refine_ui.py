"""Client board refinements (demo mode): financial goal card, Launch to Growth carry-over, Build new project, any-document reader."""
import sys, time, io, base64, zipfile
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/goxlos/'
DEMO = "window.GX_CONFIG={supabaseUrl:'',supabaseAnonKey:'',siteUrl:''}"
results = []
def check(n, c, d=''):
    results.append((n, bool(c), d)); print(('PASS ' if c else 'FAIL ') + n + ('' if c else '  -> ' + str(d)))

def zipb64(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        for k, v in files.items(): z.writestr(k, v)
    return base64.b64encode(buf.getvalue()).decode()

PPTX = zipb64({
    '[Content_Types].xml': '<Types/>',
    'ppt/slides/slide2.xml': '<p:sld><a:p><a:r><a:t>Phase two: roll out to 40 distributors</a:t></a:r></a:p></p:sld>',
    'ppt/slides/slide1.xml': '<p:sld><a:p><a:r><a:t>Aspire growth proposal</a:t></a:r></a:p><a:p><a:r><a:t>Fee: Rs 5,00,000 plus GST</a:t></a:r></a:p></p:sld>',
    'ppt/notesSlides/notesSlide1.xml': '<p:notes><a:p><a:r><a:t>Mention the 90 day pilot</a:t></a:r></a:p></p:notes>',
})
ODT = zipb64({'content.xml': '<office:text><text:p>Service agreement &amp; scope</text:p><text:p>Term: 6 months</text:p></office:text>'})

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1360, 'height': 900}).new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.*/**', lambda r: r.abort())
    pg.route('**/config.js', lambda r: r.fulfill(body=DEMO, content_type='application/javascript'))
    pg.goto(BASE); time.sleep(1.2); pg.wait_for_selector('#nav .ni')

    # ---- Build new project is visible on the Clients list ----
    pg.evaluate("DB.clients.push({id:'cNP',code:'GXL-C-9',name:'ZZ No Plan Co',founder:'Z Founder',city:'',industry:'',pm:'Sumit Suman',status:'Active',start:'2026-12-01',value:100000,stages:[],deliverables:[],tasks:[],meetings:[],invoices:[],sessions:[],support:[],docs:[],activity:[]});S.page='clients';S.cid=null;render()"); time.sleep(.3)
    check('Clients list has a Build new project button in the header', pg.locator('.ph [data-a=buildNew]').count() == 1)
    check('a client with no plan has its own Build new project button', pg.locator('tr[data-v=cNP] [data-a=intake]').count() == 1)
    check('a client that already has a plan does not', pg.locator('tr[data-v=c1] [data-a=intake]').count() == 0)
    pg.click('tr[data-v=cNP] [data-a=intake]'); time.sleep(.4)
    check('the row button opens the builder for that client', 'Build the project plan' in pg.inner_text('#md') and pg.evaluate("INT&&INT.target")=='cNP')
    pg.evaluate("closeM();INT=null;S.page='clients';S.cid=null;render()"); time.sleep(.3)
    pg.click('.ph [data-a=buildNew]'); time.sleep(.3)
    check('the header button opens the builder', 'Build the project plan' in pg.inner_text('#md'))
    pg.evaluate("closeM();INT=null;S.page='clients';S.cid=null;render()"); time.sleep(.3)

    # ---- financial goal ----
    pg.click('tr[data-v=cNP]'); time.sleep(.3)
    check('a client with no plan still shows the financial goal card', 'Financial goal' in pg.inner_text('#main'))
    check('and a Build new project button in the header', pg.locator('.ph [data-a=intake]').inner_text().strip() == 'Build new project')
    pg.click('[data-a=finEdit]'); time.sleep(.2)
    pg.fill('#fg-goal', '10000000'); pg.fill('#fg-label', 'Annual revenue'); pg.fill('#fg-ach', '4000000'); pg.fill('#fg-note', 'Q3 closed'); pg.click('[data-a=finSave]'); time.sleep(.3)
    t = pg.inner_text('#fincard')
    check('goal, achieved till date and progress are shown', '₹1,00,00,000' in t and '₹40,00,000' in t and '40%' in t, t)
    check('stored on the client record', pg.evaluate("C('cNP').fin.goal")==10000000 and pg.evaluate("C('cNP').fin.hist.length")==1)
    pg.click('[data-a=finEdit]'); time.sleep(.2); pg.fill('#fg-ach', '6500000'); pg.click('[data-a=finSave]'); time.sleep(.3)
    check('a second update keeps the earlier one in the history', pg.evaluate("C('cNP').fin.hist.length")==2 and '65%' in pg.inner_text('#fincard'))
    pg.click('[data-a=finEdit]'); time.sleep(.2); pg.fill('#fg-ach', '-5'); pg.click('[data-a=finSave]'); time.sleep(.2)
    check('a negative amount is refused', pg.evaluate("C('cNP').fin.achieved")==6500000)
    pg.evaluate("closeM()")
    pg.evaluate("S.page='clients';S.cid='c1';S.tab='overview';render()"); time.sleep(.3)
    check('growth overview shows the card (empty prompt)', 'Financial goal' in pg.inner_text('#main') and 'No financial goal yet' in pg.inner_text('#main'))
    pg.evaluate("S.page='clients';S.cid='lesoles';S.tab='overview';render()"); time.sleep(.3)
    check('launch dashboard shows the card too', 'Financial goal' in pg.inner_text('#main'))
    pg.evaluate("S.page='clients';S.cid=null;render()"); time.sleep(.3)
    check('Clients list shows goal and achieved', '₹65,00,000' in pg.inner_text('tr[data-v=cNP]'), pg.inner_text('tr[data-v=cNP]'))

    # ---- Launch to Growth carries unfinished tasks ----
    n_open = pg.evaluate("(()=>{const c=C('lesoles');let n=0;c.lcc.boards.forEach(b=>b.tasks.forEach(t=>{if(t.st!=='Done'&&!t.hold)n++}));return n})()")
    n_g0 = pg.evaluate("C('lesoles').tasks.length")
    check('the sample launch client has unfinished tasks to move', n_open > 0, n_open)
    pg.evaluate("S.page='clients';S.cid='lesoles';S.tab='overview';render()"); time.sleep(.2)
    pg.evaluate("ACT.setProg('lesoles','growth')"); time.sleep(.2)
    check('the switch dialog says how many tasks will move', (str(n_open) + ' unfinished launch task') in pg.inner_text('#md'), pg.inner_text('#md')[:300])
    pg.evaluate("ACT.setProg2('lesoles|growth')"); time.sleep(.4)
    moved = pg.evaluate("C('lesoles').tasks.filter(t=>t.carry).length")
    check('every unfinished launch task became a Growth task', moved == n_open and pg.evaluate("C('lesoles').tasks.length") == n_g0 + n_open, (moved, n_open))
    check('the launch copies are marked as moved and stopped', pg.evaluate("(()=>{let n=0;C('lesoles').lcc.boards.forEach(b=>b.tasks.forEach(t=>{if(t.mv&&t.hold==='stopped')n++}));return n})()") == n_open)
    check('finished launch tasks stayed where they were', pg.evaluate("(()=>{let n=0;C('lesoles').lcc.boards.forEach(b=>b.tasks.forEach(t=>{if(t.st==='Done'&&t.mv)n++}));return n})()") == 0)
    check('Growth tasks have a usable shape', pg.evaluate("C('lesoles').tasks.filter(t=>t.carry).every(t=>/^T-\\d+$/.test(t.id)&&t.title&&['GoXL','Client'].includes(t.owner)&&typeof t.due==='number'&&Array.isArray(t.comments))"))
    check('ids are unique across all clients', pg.evaluate("(()=>{const ids=DB.clients.flatMap(c=>c.tasks.map(t=>t.id));return new Set(ids).size===ids.length})()"))
    pg.evaluate("S.tab='tasks';render()"); time.sleep(.4)
    check('the Tasks tab renders them without error', not errs, errs)
    check('program is now Growth', pg.evaluate("progType(C('lesoles'))") == 'growth')
    # switching again does not duplicate
    pg.evaluate("ACT.setProg2('lesoles|launch')"); time.sleep(.3)
    check('switching back returns the tasks to the launch boards', pg.evaluate("C('lesoles').tasks.filter(t=>t.carry).length") == 0 and pg.evaluate("(()=>{let n=0;C('lesoles').lcc.boards.forEach(b=>b.tasks.forEach(t=>{if(t.mv||t.hold)n++}));return n})()") == 0)
    pg.evaluate("ACT.setProg2('lesoles|growth')"); time.sleep(.3)
    check('and moving forward again moves the same number once', pg.evaluate("C('lesoles').tasks.filter(t=>t.carry).length") == n_open)

    # a done Growth copy stays done when moving back
    pg.evaluate("(()=>{const g=C('lesoles').tasks.find(t=>t.carry);g.status='done'})()")
    pg.evaluate("ACT.setProg2('lesoles|launch')"); time.sleep(.3)
    check('a task finished in Growth comes back as Done', pg.evaluate("(()=>{let n=0;C('lesoles').lcc.boards.forEach(b=>b.tasks.forEach(t=>{if(t.st==='Done')n++}));return n})()") >= 1)
    pg.evaluate("ACT.setProg2('lesoles|growth')"); time.sleep(.3)

    # building the Growth plan afterwards keeps the carried tasks
    pg.evaluate("""INT={step:2,src:'proposal',target:'lesoles',file:'p.pptx',start:'2026-12-14',busy:false,err:'',
      plan:{summary:'',client:{name:'Lesoles',founder:'Niraj',city:'',industry:'',vision:''},value:500000,stages:[{name:'Foundation',tag:'F',to:60}],deliverables:[],payments:[{ms:'Advance',pct:100,trig:'start',devs:[]}],tasks:[{title:'Kick-off',stage:1,deliv:'',owner:'GoXL',type:'action',due:3}]}};ACT.intGo()""")
    time.sleep(.4)
    check('Build project plan keeps the carried tasks next to the new ones', pg.evaluate("C('lesoles').tasks.filter(t=>t.carry).length") == n_open and pg.evaluate("C('lesoles').tasks.some(t=>t.title==='Kick-off')"))

    # ---- any document ----
    r = pg.evaluate("""async(b64)=>{const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
      const out=await GXDocRead(new File([u],'deck.pptx'));return out.text}""", PPTX)
    check('a PowerPoint is read slide by slide, with notes', r.index('Slide 1') < r.index('Slide 2') and 'Rs 5,00,000' in r and 'Speaker notes: Mention the 90 day pilot' in r, r)
    r = pg.evaluate("""async(b64)=>{const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
      const out=await GXDocRead(new File([u],'a.odt'));return out.text}""", ODT)
    check('an OpenDocument file is read', 'Service agreement & scope' in r and 'Term: 6 months' in r, r)
    r = pg.evaluate("async()=>(await GXDocRead(new File([String.raw`{\\rtf1\\ansi Fee is Rs 3 lakh\\par Term 90 days}`],'a.rtf'))).text")
    check('an RTF file is read', 'Fee is Rs 3 lakh' in r and '\\rtf' not in r, r)
    r = pg.evaluate("async()=>(await GXDocRead(new File(['<html><style>p{}</style><body><p>Scope: brand</p><p>Fee: 2L</p></body></html>'],'a.html'))).text")
    check('an HTML page is read', 'Scope: brand' in r and 'p{}' not in r, r)
    r = pg.evaluate("async()=>{try{await GXDocRead(new File(['x'],'old.ppt'))}catch(e){return e.message}}")
    check('an old .ppt gets a clear message', 'pptx' in (r or ''), r)
    r = pg.evaluate("async()=>(await GXDocRead(new File(['x'],'p.webp'))).images.length")
    check('a webp photo is passed on as an image', r == 1)
    pg.evaluate("ACT.intake('cNP')"); time.sleep(.3)
    acc = pg.get_attribute('#intf', 'accept')
    check('the plan builder accepts PowerPoint and others', '.pptx' in acc and '.pdf' in acc and '.docx' in acc and '.xlsx' in acc, acc)

    check('no page errors', not errs, errs)
    b.close()
bad = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(bad), len(bad))); sys.exit(1 if bad else 0)
