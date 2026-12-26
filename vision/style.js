'use strict';
/* Colour themes and the two free-form board styles: collage (cut-outs around a big year) and Polaroid wall. */
const THEMES={
sunny:{label:'Sunny',bg:'#FFF6E9',card:'#FFFFFF',ink:'#2B2140',soft:'#6A6080',accent:'#D9482B',pop:'#FFD24A',page:'#FFF8EF',line:'#F2DCC4'},
sky:{label:'Fresh sky',bg:'#EAF6FF',card:'#FFFFFF',ink:'#14324F',soft:'#54708A',accent:'#1570C9',pop:'#FFC857',page:'#F2F9FF',line:'#CDE3F5'},
berry:{label:'Berry pop',bg:'#FFF0F6',card:'#FFFFFF',ink:'#3D1F45',soft:'#775F7E',accent:'#C62F6D',pop:'#9BE3F0',page:'#FFF5F9',line:'#F4D3E2'},
paper:{label:'White paper',bg:'#FBFAF7',card:'#FFFFFF',ink:'#1F1F24',soft:'#66646C',accent:'#5B46C9',pop:'#FFB3A7',page:'#F8F7F4',line:'#E4E1D8'}};
const STYLES=['collage','polaroid','system','grid'],MAX_EXTRAS=10;
const STICKS=['tape','pins','corners','clean'];
const stickOf=()=>STICKS.includes(D.stick)?D.stick:'tape';
const hex=(v,d)=>/^#[0-9a-f]{6}$/i.test(v)?v:d;
const lum=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
const mix=(a,b,t)=>'#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t).toString(16).padStart(2,'0')).join('');
const textOn=h=>ratio(h,'#ffffff')>ratio(h,'#1f1a2e')?'#ffffff':'#1f1a2e';
const myColours=()=>{const c=D.colors||{};return{bg:hex(c.bg,'#fff6e9'),accent:hex(c.accent,'#d9482b'),pop:hex(c.pop,'#ffd24a')}};
/* any three colours a person picks still give readable text */
function custom(){const{bg,accent,pop}=myColours(),ink=textOn(bg),card=mix(bg,'#ffffff',ink==='#ffffff'?.08:.75);
return{bg,card,ink,soft:mix(ink,bg,.25),accent:ratio(accent,card)>=3&&ratio(accent,bg)>=3?accent:ink,pop,button:accent}}
function theme(){const t=D.theme==='custom'?custom():THEMES[D.theme]||THEMES.sunny;return{...t,onPop:textOn(t.pop)}}
const styleOf=()=>STYLES.includes(D.layout)?D.layout:'collage';
/* the page stays white whatever the board colours are; only buttons and highlights follow them */
function applyTheme(){const own=D.theme==='custom',t=own?THEMES.sunny:theme(),c=own?myColours():null,s=document.documentElement.style;
let main=own?c.accent:t.accent;while(ratio(main,'#ffffff')<4.5)main=mix(main,'#000000',.1);
for(const[k,v]of[['--forest',main],['--leaf',main],['--lime',own?mix(c.pop,'#ffffff',textOn(c.pop)==='#ffffff'?.55:0):t.pop],['--mist','#ffffff'],['--ink',t.ink],['--soft',t.soft],['--line',t.line]])s.setProperty(k,v)}

function stick(x,st,w,h,m,a,u,T){
if(st==='tape'){x.globalAlpha=.75;x.fillStyle=T.pop;x.rotate(-a*2);x.fillRect(-m*.13,-h/2-m*.028,m*.26,m*.065)}
else if(st==='pins'){const r=m*.038,y=-h/2+r*.7;x.shadowColor='rgba(0,0,0,.35)';x.shadowBlur=6*u;x.shadowOffsetY=4*u;x.fillStyle=T.accent;x.beginPath();x.arc(0,y,r,0,7);x.fill();x.shadowColor='transparent';x.fillStyle='rgba(255,255,255,.6)';x.beginPath();x.arc(-r*.3,y-r*.3,r*.3,0,7);x.fill()}
else if(st==='corners'){const s=m*.11,o=m*.012;x.fillStyle=T.accent;for(const[sx,sy]of[[-1,-1],[1,-1],[1,1],[-1,1]]){const px=sx*(w/2+o),py=sy*(h/2+o);x.beginPath();x.moveTo(px,py);x.lineTo(px-sx*s,py);x.lineTo(px,py-sy*s);x.fill()}}}

/* one cut-out: white border, slight tilt, tape, optional caption */
function cutout(x,c,rx,ry,rw,rh,i,u){const T=theme(),st=stickOf(),a=st==='clean'?0:Math.sin(i*2.4+1)*.045,m=Math.min(rw,rh),b=m*.035,w=rw*.95,h=rh*.95;
x.save();x.translate(rx+rw/2,ry+rh/2);x.rotate(a);
x.shadowColor='rgba(40,25,50,.28)';x.shadowBlur=14*u;x.shadowOffsetY=6*u;x.fillStyle=T.card;x.fillRect(-w/2,-h/2,w,h);x.shadowColor='transparent';
const cap=c.title?Math.max(b,Math.min(h*.24,92*u)):b,iw=w-2*b,ih=h-b-cap,ix=-w/2+b,iy=-h/2+b;
x.save();x.beginPath();x.rect(ix,iy,iw,ih);x.clip();if(c.im){const k=Math.max(iw/c.im.width,ih/c.im.height);x.drawImage(c.im,ix+iw/2-c.im.width*k/2,iy+ih/2-c.im.height*k/2,c.im.width*k,c.im.height*k)}
if(/CC BY/i.test(c.credit||'')){x.font=`500 ${Math.max(8,m*.026)}px Montserrat,sans-serif`;x.textAlign='right';x.shadowColor='#000';x.shadowBlur=3*u;x.fillStyle='#fff';x.fillText(c.credit,ix+iw-4*u,iy+ih-5*u,iw-8*u)}x.restore();
if(c.title){x.textAlign='center';const tw=w-2*b-6*u,base=h/2-cap;x.fillStyle=T.ink;x.fillText(fit(x,c.title,tw,cap*.34,800),0,base+cap*.45,tw);
if(c.sub){x.fillStyle=T.accent;x.fillText(fit(x,c.sub,tw,cap*.29,700),0,base+cap*.84,tw)}}
stick(x,st,w,h,m,a,u,T);x.restore()}

/* fill a rectangle with n boxes by halving its longer side, so there are never holes */
function split(r,n){if(n<1)return[];if(n===1)return[r];const a=Math.ceil(n/2),f=a/n,[x,y,w,h]=r;
return w>h?[...split([x,y,w*f,h],a),...split([x+w*f,y,w*(1-f),h],n-a)]:[...split([x,y,w,h*f],a),...split([x,y+h*f,w,h*(1-f)],n-a)]}
/* share n cut-outs between the regions around the year, by area */
function share(regions,n){const c=regions.map(()=>0);for(let k=0;k<n;k++){let best=0,v=-1;regions.forEach((r,j)=>{const s=r[2]*r[3]/(c[j]+1);if(s>v){v=s;best=j}});c[best]++}return regions.flatMap((r,j)=>split(r,c[j]))}

async function cutouts(goals,imgs){const list=goals.map((g,i)=>({im:imgs[i],title:g.title||'My goal',sub:[big(g),g.date&&'by '+new Date(g.date+'T00:00').toLocaleDateString('en-IN',{month:'short',year:'numeric'})].filter(Boolean).join(' · '),credit:g.pic?g.credit||'':ART[artOf(g)]===imgs[i]?.src?'':photoCredit(artOf(g))}));
if(D.me){const im=await load(D.me);if(im)list.unshift({im,title:'Me'})}
for(const p of D.proofs||[])if(p.pic){const im=await load(p.pic);if(im)list.push({im,title:p.title,sub:'Done ✓'})}
for(const p of D.extras||[]){const im=await load(p);if(im)list.push({im})}
return list}

function titleBlock(x,cx,cy,w,h,u){const T=theme(),year=String(D.year).split('').join(' ');
x.save();x.textAlign='center';x.fillStyle=T.accent;x.fillText(fit(x,D.name?D.name+"'s year":'My year',w*.8,h*.14,700),cx,cy-h*.27);
x.fillStyle=T.ink;x.fillText(fit(x,year,w*.92,h*.46),cx,cy+h*.15);
const line=D.identity||'';if(line){x.translate(cx,cy+h*.33);x.rotate(-.02);fit(x,line,w*.86,h*.11,700);const tw=Math.min(w*.9,x.measureText(line).width+40*u);x.fillStyle=T.pop;x.beginPath();x.roundRect(-tw/2,-h*.095,tw,h*.17,h*.085);x.fill();x.fillStyle=T.onPop;x.fillText(line,0,h*.025,w*.86)}x.restore()}

async function collageBoard(x,W,H,u,kind,goals,imgs){const wide=W>H,m=26*u,top=kind==='wall'?H*.15:m,bottom=H-(kind==='wall'?215:wide?125:165)*u,bw=W-2*m,bh=bottom-top;
const list=await cutouts(goals,imgs),n=list.length;
const cw=wide?bw*.4:bw,ch=wide?bh*.34:bh*.2,cx=m+(bw-cw)/2,cy=top+(bh-ch)/2;
const regions=wide?(n<4?[[m,top,(bw-cw)/2,bh],[cx+cw,top,(bw-cw)/2,bh]]:[[m,top,(bw-cw)/2,bh],[cx+cw,top,(bw-cw)/2,bh],[cx,top,cw,cy-top],[cx,cy+ch,cw,bottom-cy-ch]])
:[[m,top,bw,cy-top],[m,cy+ch,bw,bottom-cy-ch]];
share(regions,n).forEach((r,i)=>cutout(x,list[i],...r,i,u));
titleBlock(x,W/2,cy+ch/2,cw,ch,u)}

async function polaroidBoard(x,W,H,u,kind,goals,imgs){const wide=W>H,m=26*u,top=(kind==='wall'?H*.15:m),bottom=H-(kind==='wall'?215:wide?125:165)*u,th=(wide?170:190)*u;
titleBlock(x,W/2,top+th/2,Math.min(W-2*m,900*u),th,u);
const list=await cutouts(goals,imgs),n=list.length;if(!n)return;
const cols=Math.max(1,Math.min(n,Math.round(Math.sqrt(n*(W-2*m)/(bottom-top-th))))),rows=Math.ceil(n/cols),w=(W-2*m)/cols,h=Math.min(w*1.25,(bottom-top-th)/rows),y0=top+th+(bottom-top-th-rows*h)/2;
list.forEach((c,i)=>{const r=Math.floor(i/cols),inRow=Math.min(cols,n-r*cols);cutout(x,c,m+(W-2*m-inRow*w)/2+(i%cols)*w,y0+r*h,w,h,i,u)})}
