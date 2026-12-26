'use strict';
/* The goal system on top of the board: 7 areas, readiness, money rules, worksheet, reviews, Proof Wall and the 9-box layout.
   Uses the page's D, persist, paint, TYPES, num, short and drawing helpers at run time. */
const BUCKETS=[['money','Money',['money']],['home','Home / Family',['home','family']],['vehicle','Vehicle / Asset',['car']],['travel','Travel',['travel']],
['career','Career / Stage',['business','career']],['audience','Audience / Brand',['followers']],['body','Body / Health',['health']]];
const MAX_GOALS=14,PER_BUCKET=2,MAX_PROOFS=9;
const LINE='I do not dream of it. I train for it, I sell for it, I save for it, daily.';
const bucketOf=t=>BUCKETS.find(b=>b[2].includes(t));
const BIG=['home','car','travel'];
/* what each kind of goal must spell out: [detail label, hint, monthly cost label] */
const ASK={money:['Which account','Savings account, FD, mutual fund'],home:['City and BHK','Vadodara, 3 BHK','Rent or EMI budget a month (₹)'],
car:['Model, colour, on-road price and down payment','Model, ₹ on road, ₹ down','Monthly saving or EMI (₹)'],travel:['Place, month and budget','Paris, May, ₹ budget','Monthly saving for this trip (₹)'],
followers:['Platform and posts a week','Instagram, 3 posts a week'],health:['Weight, muscle or workout days','72 kg, 4 workouts a week'],
business:['Title, clients or revenue milestone','10 paying clients'],career:['Title, clients or revenue milestone','Speak at 2 events'],family:['City, plan or budget','Sunday lunch together']};
const askOf=t=>ASK[t]||['Exactly what, where or which','Be specific'];
function missing(g){const m=[];if(!num(g.target))m.push('number');if(!g.date)m.push('date');if(!String(g.action||'').trim())m.push('daily action');if(!String(g.proof||'').trim())m.push('proof');
if(!String(g.identity||'').trim())m.push('identity line');if(ASK[g.type]?.[2]&&!num(g.cost))m.push('monthly cost');return m}
const readyText=g=>{const m=missing(g);return m.length?'Not ready: add '+m.join(', ')+'.':'Ready for your board.'};
function room(type){if(D.goals.length>=MAX_GOALS)return'A board holds '+MAX_GOALS+' goals. Remove one first.';const b=bucketOf(type);
if(b&&D.goals.filter(g=>b[2].includes(g.type)).length>=PER_BUCKET)return b[1]+' already has '+PER_BUCKET+' goals. Remove one first.';return''}
const gapText=g=>{const t=num(g.target),left=t-num(g.now);if(!t)return'';if(left<=0)return'No gap left';const u=TYPES[g.type].u;return(u.startsWith('₹')?'Gap ₹'+short(left):'Gap '+short(left)+' '+u).trim()};
const extraFields=g=>{const a=askOf(g.type);return`<label>Who am I when this is normal?</label><input data-k="identity" value="${esc(g.identity)}" maxlength="90" placeholder="I am a person who…">
<label>${esc(a[0])}</label><input data-k="detail" value="${esc(g.detail)}" maxlength="80" placeholder="${esc(a[1])}">
${a[2]?`<label>${esc(a[2])}</label><input data-k="cost" inputmode="numeric" value="${esc(g.cost)}">`:''}
<label>Days a week for the daily action</label><input data-k="need" inputmode="numeric" value="${esc(g.need||5)}" maxlength="1">
<p class="s ready${missing(g).length?'':' ok'}" data-ready>${esc(readyText(g))}</p>`};
const needOf=g=>Math.min(7,Math.max(1,num(g.need)||5));
const weekDone=g=>{let n=0;for(let i=0;i<7;i++)if((g.done||[]).includes(dayKey(i)))n++;return n};
const month=()=>new Date().toLocaleDateString('en-CA').slice(0,7),quarter=()=>new Date().getFullYear()+'-Q'+(Math.floor(new Date().getMonth()/3)+1);

function moneyWarnings(){const w=[],big=D.goals.filter(g=>BIG.includes(g.type)),kinds=new Set(big.map(g=>g.type)),monthly=big.reduce((s,g)=>s+num(g.cost),0),inc=num(D.income);
if(kinds.size>1)w.push('You have more than one of home, car and travel. Take one big one this year, unless the trip is small.');
if(monthly&&inc&&monthly>inc*.4)w.push('Home, car and travel take ₹'+short(monthly)+' a month, which is '+Math.round(monthly/inc*100)+'% of your income. Keep it within 40% (₹'+short(Math.round(inc*.4))+').');
if(monthly&&!inc)w.push('Add your proven monthly income to check the 40% limit.');return w}

function worksheet(){const rows=[];for(const[,name,types]of BUCKETS){const gs=D.goals.filter(g=>types.includes(g.type)),n=name==='Travel'?2:Math.max(1,gs.length);
for(let i=0;i<n;i++)rows.push([name==='Travel'?'Travel '+(i+1):name,gs[i]])}
D.goals.filter(g=>!bucketOf(g.type)).forEach(g=>rows.push([CATS[catOf(g)],g]));
return'<tr><th>Area</th><th>Exact target and date</th><th>Cost and gap</th><th>Daily action</th><th>Proof</th></tr>'+rows.map(([n,g])=>g?
`<tr><th>${esc(n)}</th><td>${esc([g.title,big(g),g.date&&'by '+g.date].filter(Boolean).join(', '))}</td><td>${esc([num(g.cost)?'₹'+short(num(g.cost))+' a month':'',gapText(g),pace(g)].filter(Boolean).join('. '))}</td><td>${esc(g.action)}</td><td>${esc(g.proof)}</td></tr>`
:`<tr class="empty"><th>${esc(n)}</th><td colspan="4">Empty</td></tr>`).join('')}

function system(){
$('areas').innerHTML=BUCKETS.map(([,name,types])=>{const n=D.goals.filter(g=>types.includes(g.type)).length;return`<span class="${n?'on':''}">${esc(name)} ${n}/${PER_BUCKET}</span>`}).join('');
$('warns').innerHTML=moneyWarnings().map(w=>`<p class="warn">${esc(w)}</p>`).join('');
$('sheet').innerHTML=worksheet();
const today=dayKey(6),top=D.top&&D.top.d===today?D.top.a:[];
$('daily').innerHTML=D.goals.map(g=>{const s='Today I will do "'+(g.action||'…')+'" for '+(g.title||'my goal');return`<label class="pick"><input type="checkbox" data-top="${esc(s)}" ${top.includes(s)?'checked':''}><span>${esc(s)}</span></label>`}).join('')||'<p class="s">Add a goal first.</p>';
$('weekly').innerHTML=D.goals.map(g=>{const n=weekDone(g),need=needOf(g);return`<p class="score"><span>${esc(g.title||'My goal')}</span><b class="${n>=need?'pass':''}">${n}/${need} days · ${n>=need?'1':'0'}</b></p>`}).join('')||'<p class="s">Add a goal first.</p>';
$('monthly').textContent=D.reviewed===month()?'Done for this month.':'Due: update balance, followers, weight and savings in your goals above.';
$('quarterly').textContent=D.quarterDone===quarter()?'Done for this quarter.':'Due: move what you achieved to the Proof Wall, set the next level, remove what you no longer want.';
$('proofs').innerHTML=(D.proofs||[]).map((p,i)=>`<figure data-p="${i}">${p.pic?`<img src="${esc(p.pic)}" alt="${esc(p.title)}">`:'<div class="blank">No photo yet</div>'}<figcaption>${esc(p.title)} · ${esc(p.date)}</figcaption><div class="row"><label class="btn gh">Real photo<input type="file" accept="image/*" data-proof hidden></label><button class="gh" data-unproof>Remove</button></div></figure>`).join('')||'<p class="s">Empty on day one. Mark a goal as achieved and its real photo goes here.</p>';
$('identity').value!==(D.identity||'')&&($('identity').value=D.identity||'');$('line').value!==(D.line??LINE)&&($('line').value=D.line??LINE);
$('income').value!==(D.income||'')&&($('income').value=D.income||'');$('layout').value=styleOf();$('theme').value=D.theme==='custom'||THEMES[D.theme]?D.theme||'sunny':'sunny';applyTheme();$('mycolours').hidden=D.theme!=='custom';
document.querySelectorAll('[data-c]').forEach(i=>i.value=myColours()[i.dataset.c]);$('stick').value=stickOf();$('stickbox').hidden=styleOf()==='system'||styleOf()==='grid';$('morepics').hidden=styleOf()==='system'||styleOf()==='grid';
$('extras').innerHTML=(D.extras||[]).map((p,i)=>`<button data-x="${i}" title="Remove" aria-label="Remove extra picture ${i+1}"><img src="${esc(p)}" alt=""></button>`).join('');
$('mepic').innerHTML=D.me?`<img src="${esc(D.me)}" alt="You">`:'';$('medel').hidden=!D.me;
document.querySelectorAll('[data-plan]').forEach(c=>c.checked=(D.plan||[]).includes(+c.dataset.plan))}

function wireSystem(){
for(const[id,key]of[['identity','identity'],['line','line'],['income','income']])$(id).oninput=e=>{D[key]=e.target.value;persist();$('warns').innerHTML=moneyWarnings().map(w=>`<p class="warn">${esc(w)}</p>`).join('');later()};
$('theme').innerHTML=Object.entries(THEMES).map(([k,t])=>`<option value="${k}">${t.label}</option>`).join('')+'<option value="custom">My own colours</option>';
$('stick').onchange=e=>{D.stick=e.target.value;persist();draw()};
document.querySelectorAll('[data-c]').forEach(i=>i.oninput=()=>{D.colors={...myColours(),[i.dataset.c]:i.value};persist();applyTheme();later()});
$('layout').onchange=e=>{D.layout=e.target.value;persist();paint()};$('theme').onchange=e=>{D.theme=e.target.value;persist();paint()};
$('extrafiles').onchange=async e=>{const files=[...e.target.files];e.target.value='';for(const f of files){D.extras=D.extras||[];if(D.extras.length>=MAX_EXTRAS){$('msg').textContent='You can add up to '+MAX_EXTRAS+' extra pictures.';break}await photoFrom(f,p=>D.extras.push(p))}};
$('extras').onclick=e=>{const b=e.target.closest('[data-x]');if(b){D.extras.splice(+b.dataset.x,1);persist();paint()}};
const photoFrom=async(file,done)=>{if(!file||!/^image\//.test(file.type))return;const u=URL.createObjectURL(file);try{done(await shrink(u));persist();paint()}catch(x){$('msg').textContent='That photo could not be opened.'}URL.revokeObjectURL(u)};
$('mefile').onchange=e=>{photoFrom(e.target.files[0],p=>D.me=p);e.target.value=''};
$('medel').onclick=()=>{D.me='';persist();paint()};
$('daily').onchange=e=>{const picked=[...document.querySelectorAll('[data-top]:checked')];if(picked.length>3){e.target.checked=false;$('dailymsg').textContent='Pick only your top 3.';return}$('dailymsg').textContent='';D.top={d:dayKey(6),a:picked.map(c=>c.dataset.top)};persist()};
$('donemonth').onclick=()=>{D.reviewed=month();persist();system()};$('donequarter').onclick=()=>{D.quarterDone=quarter();persist();system()};
$('proofs').onchange=e=>{const f=e.target.closest('[data-p]');if(f)photoFrom(e.target.files[0],p=>{D.proofs[f.dataset.p].pic=p})};
$('proofs').onclick=e=>{const b=e.target.closest('[data-unproof]');if(b&&sure(b)){D.proofs.splice(b.closest('[data-p]').dataset.p,1);persist();paint()}};
$('plan').onchange=()=>{D.plan=[...document.querySelectorAll('[data-plan]:checked')].map(c=>+c.dataset.plan);persist()}}

function achieve(g){D.proofs=D.proofs||[];if(D.proofs.length>=MAX_PROOFS){alertTop('The Proof Wall holds '+MAX_PROOFS+'. Remove one first.');return}
D.proofs.push({title:g.title||'My goal',date:dayKey(6),pic:''});D.goals.splice(D.goals.indexOf(g),1);persist();paint();alertTop('Moved to your Proof Wall. Add a real photo of it.')}

/* 9 boxes: money, career, audience / home, you, travel / vehicle, body, proof wall */
async function boardSystem(x,W,H,u,kind,goals,imgs){const wide=W>H,m=30*u,gap=12*u,top=kind==='wall'?H*.17:30*u,foot=H-(kind==='wall'?150:110)*u;
const boxes=['money','career','audience','home',null,'travel','vehicle','body','proof'],used=new Set();
const inBox=boxes.map(k=>{const b=BUCKETS.find(b=>b[0]===k);if(!b)return[];const l=goals.filter(g=>b[2].includes(g.type)).slice(0,PER_BUCKET);l.forEach(g=>used.add(g));return l});
const rest=goals.filter(g=>!used.has(g)),strip=rest.length&&!wide?250*u:0,side=rest.length&&wide?(rest.length>4?520:300)*u:0,y0=top+90*u,y1=wide?H-140*u:foot-64*u-strip,cw=(W-2*m-2*gap-(side?side+gap:0))/3,ch=(y1-y0-2*gap)/3;
const frame=(cx,cy,w,h,label,hint,dash)=>{x.save();x.beginPath();x.roundRect(cx,cy,w,h,16*u);const T=theme();x.fillStyle=dash?T.bg:T.card;x.fill();if(dash){x.setLineDash([14*u,10*u]);x.strokeStyle=T.accent;x.lineWidth=3*u;x.stroke()}
x.textAlign='center';x.fillStyle=T.accent;x.fillText(fit(x,label,w-24*u,26*u),cx+w/2,cy+h/2-8*u);x.fillStyle=T.soft;x.font=`500 ${19*u}px Montserrat,sans-serif`;wrap(x,hint,w-30*u,3).forEach((l,j)=>x.fillText(l,cx+w/2,cy+h/2+24*u+j*25*u));x.restore()};
const cover=(im,cx,cy,w,h)=>{x.save();x.beginPath();x.roundRect(cx,cy,w,h,14*u);x.clip();const k=Math.max(w/im.width,h/im.height);x.drawImage(im,cx+w/2-im.width*k/2,cy+h/2-im.height*k/2,im.width*k,im.height*k);x.restore()};
for(let i=0;i<9;i++){const cx=m+(i%3)*(cw+gap),cy=y0+Math.floor(i/3)*(ch+gap),k=boxes[i];
if(k===null){const me=D.me?await load(D.me):null,line=D.identity||'I am a person who…';if(me)cover(me,cx,cy,cw,ch);else frame(cx,cy,cw,ch,'YOUR PHOTO','',false);
x.save();x.font=`700 ${22*u}px Montserrat,sans-serif`;const ls=wrap(x,line,cw-24*u,3),h=ls.length*28*u+18*u;x.fillStyle=theme().pop;x.beginPath();x.roundRect(cx,cy+ch-h,cw,h,14*u);x.fill();x.fillStyle=theme().onPop;x.textAlign='center';ls.forEach((l,j)=>x.fillText(l,cx+cw/2,cy+ch-h+30*u+j*28*u));x.restore();continue}
if(k==='proof'){const ps=(D.proofs||[]).filter(p=>p.pic).slice(-4),pics=(await Promise.all(ps.map(p=>load(p.pic)))).filter(Boolean);
if(!pics.length){frame(cx,cy,cw,ch,'PROOF WALL','Real photos go here as you achieve',true);continue}
const cols=pics.length>1?2:1,rows=Math.ceil(pics.length/2),pw=(cw-(cols-1)*6*u)/cols,ph=(ch-(rows-1)*6*u)/rows;pics.forEach((im,j)=>cover(im,cx+(j%2)*(pw+6*u),cy+Math.floor(j/2)*(ph+6*u),pw,ph));continue}
const list=inBox[i],b=BUCKETS.find(b=>b[0]===k);
if(!list.length){frame(cx,cy,cw,ch,b[1].toUpperCase(),'Add a number and a daily action',false);continue}
const h=(ch-(list.length-1)*6*u)/list.length;list.forEach((g,j)=>tile(x,g,imgs[goals.indexOf(g)],cx,cy+j*(h+6*u),cw,h,u,b[1],wide))}
if(rest.length&&wide){const cols=rest.length>4?2:1,rows=Math.ceil(rest.length/cols),w=(side-(cols-1)*8*u)/cols,h=Math.min(ch,(y1-y0-(rows-1)*8*u)/rows);
rest.forEach((g,j)=>tile(x,g,imgs[goals.indexOf(g)],W-m-side+(j%cols)*(w+8*u),y0+Math.floor(j/cols)*(h+8*u),w,h,u,CATS[catOf(g)],wide))}
else if(rest.length){const n=rest.length,w=Math.min(cw,(W-2*m-(n-1)*8*u)/n),left=(W-n*w-(n-1)*8*u)/2;rest.forEach((g,j)=>tile(x,g,imgs[goals.indexOf(g)],left+j*(w+8*u),y1+gap,w,strip-gap,u,CATS[catOf(g)]))}}
