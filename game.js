/* Gridpop: the solo game, plus the hooks versus.js drives for 1v1 (window.Gridpop). */
{
const E=window.GridpopEngine;   // engine.js: shapes, rules and the piece generator
const{N,COLS,S,D,fits,anyFit,scan,lineCells,deal,applyMove,newVs}=E;
const $=id=>document.getElementById(id);
const bd=$('board'),tray=$('tray'),frame=$('frame'),over=$('over');
const scoreEl=$('score'),bestEl=$('best'),sndBtn=$('snd');
const KEY='gridpop.v1',OLD_KEY='leadlight.v1'; // OLD_KEY holds saves from the first version
const hooks={};
let st,sel=-1,cur={r:0,c:0},drag=null,mute=false,actx=null;
let kbd=false,pvKey='',marked=[],dealt=true;
let mode='solo',locked=false,soloSt=null;

for(let i=0;i<N*N;i++){const d=document.createElement('div');d.className='cell';d.dataset.i=i;bd.appendChild(d)}
const cells=[...bd.children];

function blank(best){const s=E.newState(null,best);deal(s);return s}
const copy=s=>JSON.parse(JSON.stringify(s));
function fresh(){st=blank(st?Math.max(st.best,st.sc):0)}

/* saved games come from storage or a hot reload: check them before trusting them */
const okCell=v=>Number.isInteger(v)&&v>=-1&&v<COLS.length;
const okPiece=p=>p===null||(!!p&&Number.isInteger(p.s)&&p.s>=0&&p.s<S.length&&Number.isInteger(p.c)&&p.c>=0&&p.c<COLS.length);
const valid=v=>!!v&&Array.isArray(v.b)&&v.b.length===N*N&&v.b.every(okCell)&&Array.isArray(v.t)&&v.t.length===3&&v.t.every(okPiece)&&Number.isFinite(v.sc)&&v.sc>=0;
function norm(v){
  const sc=Math.floor(v.sc),best=Math.max(Math.floor(Number(v.best))||0,sc);
  return{b:v.b.slice(),t:v.t.map(p=>p&&{s:p.s,c:p.c}),sc,best,
    best0:Number.isFinite(v.best0)?v.best0:(sc>=best?0:best),
    combo:Math.max(0,v.combo|0),miss:Math.max(0,v.miss|0),over:!!v.over,
    n:Number.isInteger(v.n)&&v.n>=0?v.n:0,
    deck:Array.isArray(v.deck)&&v.deck.length<=200&&v.deck.every(f=>E.FAMS.includes(f))?v.deck.slice():[]};
}
function load(){
  for(const k of [KEY,OLD_KEY]){
    try{const v=JSON.parse(localStorage.getItem(k));if(v&&valid(v.st)){mute=!!v.mute;return norm(v.st)}}catch(e){}
  }
  return null;
}
function save(){
  const s=mode==='solo'?st:soloSt;
  if(s)try{localStorage.setItem(KEY,JSON.stringify({st:s,mute}))}catch(e){}
}

/* drawing */
function pieceHTML(p,size,gap){
  const{w,h}=D[p.s];
  return `<div class="pc" style="grid-template-columns:repeat(${w},${size});grid-template-rows:repeat(${h},${size});gap:${gap};--c:${COLS[p.c]}">${S[p.s].map(q=>`<i style="grid-area:${q[0]+1}/${q[1]+1}"></i>`).join('')}</div>`;
}
function drawBoard(){
  marked=[];bd.classList.remove('gone');
  cells.forEach((el,i)=>{const v=st.b[i];el.className=v>=0?'cell f':'cell';if(v>=0)el.style.setProperty('--c',COLS[v])});
}
function drawTray(){
  const f=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.slot');
  const want=f?+f.dataset.i:-1;
  tray.innerHTML=st.t.map((p,i)=>{
    if(!p)return `<button class="slot" data-i="${i}" disabled aria-label="Used"></button>`;
    const dead=!anyFit(st.b,S[p.s]);
    return `<button class="slot${sel===i?' on':''}${dead?' dead':''}${dealt?' deal':''}" style="--k:${i}" data-i="${i}" aria-label="Block ${i+1}, ${S[p.s].length} squares${dead?', does not fit':''}" aria-pressed="${sel===i}">${pieceHTML(p,'var(--ts)','calc(var(--ts)*.08)')}</button>`;
  }).join('');
  dealt=false;
  if(want>=0){
    const bs=[...tray.children],b=bs[want]&&!bs[want].disabled?bs[want]:bs.find(x=>!x.disabled);
    if(b)b.focus();
  }
}
function drawStats(){
  scoreEl.textContent=st.sc;scoreEl.style.setProperty('--n',st.sc);
  scoreEl.style.setProperty('--fit',[1,1,1,1,.84,.7,.6,.52,.46,.4][Math.min(9,String(st.sc).length)]);   // long scores shrink to fit the phone header
  if(mode==='solo'){const b=String(Math.max(st.best,st.sc));bestEl.textContent=b;bestEl.style.setProperty('--fit',b.length>6?.8:1)}
}
function render(){drawBoard();drawTray();drawStats();pvKey='';if(sel>=0&&kbd)showPv()}
const sndLbl=sndBtn.querySelector('.lbl');
function setSound(){sndLbl.textContent=mute?'Sound off':'Sound on';sndBtn.classList.toggle('off',mute);sndBtn.setAttribute('aria-pressed',String(!mute))}

/* preview: touches only the cells it marked, not the whole board */
function clearPv(){for(const el of marked)el.classList.remove('pv','hl','bad');marked=[]}
function mark(i,cls){cells[i].classList.add(cls);marked.push(cells[i])}
function preview(p,r,c){
  clearPv();
  if(!p)return false;
  const s=S[p.s];
  if(!fits(st.b,s,r,c)){
    s.forEach(([y,x])=>{const rr=r+y,cc=c+x;if(rr>=0&&cc>=0&&rr<N&&cc<N&&st.b[rr*N+cc]<0)mark(rr*N+cc,'bad')});
    return false;
  }
  const b=st.b.slice();
  s.forEach(([y,x])=>{const i=(r+y)*N+c+x;b[i]=p.c;mark(i,'pv');cells[i].style.setProperty('--c',COLS[p.c])});
  lineCells(scan(b)).forEach(i=>mark(i,'hl'));
  return true;
}
function showPv(){if(sel>=0)preview(st.t[sel],cur.r,cur.c)}
function clampCur(){if(sel<0)return;const{h,w}=D[st.t[sel].s];cur.r=Math.max(0,Math.min(cur.r,N-h));cur.c=Math.max(0,Math.min(cur.c,N-w))}
function select(i){
  sel=(i===sel||!st.t[i])?-1:i;
  [...tray.children].forEach((b,k)=>{b.classList.toggle('on',k===sel);if(!b.disabled)b.setAttribute('aria-pressed',String(k===sel))});
  clearPv();pvKey='';
  if(sel>=0){clampCur();if(kbd)showPv()}
}

/* sound */
function ac(){
  if(mute)return null;
  try{
    actx=actx||new (window.AudioContext||window.webkitAudioContext)();
    if(actx.state!=='running')actx.resume().catch(()=>{});   // iOS can also leave it 'interrupted' after a call
    return actx;
  }catch(e){return null}
}
function tone(a,type,f,t0,vol,dur){
  const o=a.createOscillator(),g=a.createGain();
  o.type=type;o.frequency.value=f;
  g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(vol,t0+.01);g.gain.exponentialRampToValueAtTime(.001,t0+dur);
  o.connect(g).connect(a.destination);o.start(t0);o.stop(t0+dur+.05);
}
function chime(lines){const a=ac();if(!a)return;const t=a.currentTime;for(let k=0;k<Math.min(lines+1,5);k++)tone(a,'sine',660*2**([0,4,7,12,16][k]/12),t+k*.07,.12,.9)}

/* a soft plastic "thock" for a block landing */
function thock(){
  const a=ac();if(!a)return;
  const t=a.currentTime,o=a.createOscillator(),g=a.createGain();
  o.type='sine';o.frequency.setValueAtTime(190,t);o.frequency.exponentialRampToValueAtTime(65,t+.09);
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.32,t+.004);g.gain.exponentialRampToValueAtTime(.001,t+.13);
  o.connect(g).connect(a.destination);o.start(t);o.stop(t+.16);
  tone(a,'triangle',1400,t,.03,.03);
}
function lift(){const a=ac();if(a)tone(a,'sine',540,a.currentTime,.05,.07)}
// phones only let sound start inside a tap or key press, but a drag makes its sounds mid-move and after the
// glide: wake the audio on every release and key press, so drag-only players hear the game too
const wake=()=>{if(!mute)ac()};
window.addEventListener('pointerup',wake,true);window.addEventListener('keydown',wake,true);
const buzz=p=>{if(!mute&&navigator.vibrate)try{navigator.vibrate(p)}catch(e){}};

function toast(text,sub,x,y,big){
  const d=document.createElement('div');d.className='toast'+(big?' big':'');
  d.style.left=x+'px';d.style.top=y+'px';
  const b=document.createElement('b');b.textContent=text;d.appendChild(b);
  if(sub){const s=document.createElement('small');s.textContent=sub;d.appendChild(s)}
  frame.appendChild(d);setTimeout(()=>d.remove(),1200);
}

/* effects: shards on a canvas over the page, and board shakes. All off for reduced motion. */
const calm=matchMedia('(prefers-reduced-motion: reduce)');
const fx=document.createElement('canvas');
fx.setAttribute('aria-hidden','true');
fx.style.cssText='position:fixed;inset:0;width:100%;height:100%;z-index:15;pointer-events:none';
fx.width=fx.height=0;   // sized only while shards fly: a screen-sized canvas costs a phone megabytes of memory
document.body.appendChild(fx);
const fc=fx.getContext('2d');
// shard motion is measured in 60 Hz frames but steps by real time, so it looks the same on a
// 120 Hz phone and a busy laptop; `wait` (ms) delays a shard without a timer per burst
let bits=[],fxRun=false,fxLast=0;
function burst(x,y,col,n,spd=1,wait=0){
  if(calm.matches)return;
  for(let k=0;k<n;k++){
    const a=Math.random()*Math.PI*2,v=(2+Math.random()*4.5)*spd;
    bits.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-3*spd,r:Math.random()*6,vr:(Math.random()-.5)*.4,
      s:4+Math.random()*6,t:-wait/16.67,life:40+Math.random()*24,c:k%4===3?'#fff':col});
  }
  if(!fxRun){fxRun=true;fxLast=performance.now();requestAnimationFrame(step)}
}
function step(now){
  const dt=Math.min(3,Math.max(0,(now-fxLast)/16.67));fxLast=now;
  const dpr=Math.min(2,devicePixelRatio||1),w=innerWidth,h=innerHeight;
  if(fx.width!==Math.round(w*dpr)||fx.height!==Math.round(h*dpr)){fx.width=Math.round(w*dpr);fx.height=Math.round(h*dpr)}
  fc.setTransform(dpr,0,0,dpr,0,0);fc.clearRect(0,0,w,h);
  bits=bits.filter(p=>(p.t+=dt)<p.life&&p.y<h+40);
  const drag=Math.pow(.985,dt);
  for(const p of bits){
    if(p.t<0)continue;
    p.vy+=.3*dt;p.vx*=drag;p.x+=p.vx*dt;p.y+=p.vy*dt;p.r+=p.vr*dt;
    const k=1-p.t/p.life,s=p.s*(.35+.65*k),c=Math.cos(p.r),sn=Math.sin(p.r);
    fc.globalAlpha=Math.min(1,k*1.8,p.t/3);fc.fillStyle=p.c;
    fc.setTransform(dpr*c,dpr*sn,-dpr*sn,dpr*c,dpr*p.x,dpr*p.y);fc.fillRect(-s/2,-s/2,s,s);
  }
  fc.globalAlpha=1;
  if(bits.length)requestAnimationFrame(step);else{fxRun=false;fx.width=fx.height=0}
}
// a damped wobble: it eases out to rest instead of snapping between a few fixed offsets
function shake(amp){
  if(calm.matches||!frame.animate)return;
  const f=[];
  for(let i=0;i<=16;i++){const t=i/16,d=amp*(1-t)*(1-t);
    f.push({transform:`translate(${(Math.sin(t*Math.PI*5)*d).toFixed(2)}px,${(Math.sin(t*Math.PI*4)*d*.4).toFixed(2)}px)`})}
  frame.animate(f,{duration:480,easing:'linear'});
}
// the board gives a little as a block lands; `wait` lines it up with the moment a tapped piece hits
function thud(wait=0){if(!calm.matches&&frame.animate)frame.animate([{transform:'translateY(0)',easing:'cubic-bezier(.3,.6,.4,1)'},{transform:'translateY(2px)',offset:.3,easing:'cubic-bezier(.4,0,.4,1)'},{transform:'translateY(0)'}],{duration:220,delay:wait})}
function bump(el,s=1.18){if(!calm.matches&&el.animate)el.animate([{transform:'scale(1)'},{transform:`scale(${s})`},{transform:'scale(1)'}],{duration:320,easing:'cubic-bezier(.3,1.6,.5,1)'})}
function confetti(){
  const r=frame.getBoundingClientRect();
  for(let k=0;k<6;k++)setTimeout(()=>burst(r.left+r.width*(.15+.7*Math.random()),r.top+r.height*.25,COLS[(Math.random()*COLS.length)|0],14,1.3),k*110);
}

function place(i,r,c,how){
  if(locked||st.over)return false;
  const p=st.t[i];if(!p||!fits(st.b,S[p.s],r,c))return false;
  const put=S[p.s].map(([y,x])=>(r+y)*N+c+x),n0=st.n;
  const{gain,lines,hit,old}=applyMove(st,i,r,c);
  if(mode==='solo')st.best=Math.max(st.best,st.sc);
  sel=-1;dealt=st.n>n0;
  const out=st.over;
  render();if(mode==='solo')save();   // a 1v1 move leaves the saved solo game as it was
  void bd.offsetWidth;   // so a cell that popped last move pops again
  // measure everything before changing any class, so the browser lays the page out once
  const fr=frame.getBoundingClientRect(),br=bd.getBoundingClientRect(),c0=cells[0].getBoundingClientRect();
  const pitch=(cells[N-1].getBoundingClientRect().left-c0.left)/(N-1);
  const mid=k=>[c0.left+c0.width/2+(k%N)*pitch,c0.top+c0.height/2+Math.floor(k/N)*pitch];
  // the piece drops in, one square after another
  put.forEach((k,j)=>{if(!hit.has(k)){cells[k].style.setProperty('--dl',j*18+'ms');cells[k].classList.add('land');if(how==='drag')cells[k].classList.add('set')}});
  thock();buzz(lines?[12,40,18]:8);
  let clearEnd=0;   // ms until the last cleared block is gone
  if(lines){
    // the clear sweeps outward from where the piece landed
    const pr=put.reduce((a,k)=>a+Math.floor(k/N),0)/put.length,pc=put.reduce((a,k)=>a+k%N,0)/put.length;
    let sx=0,sy=0;
    hit.forEach(k=>{
      const d=Math.hypot(Math.floor(k/N)-pr,k%N-pc),ms=Math.round(d*30);
      cells[k].style.setProperty('--c',COLS[old[k]]);cells[k].style.setProperty('--dl',ms+'ms');cells[k].classList.add('pop');clearEnd=Math.max(clearEnd,ms+520);
      const[x,y]=mid(k);sx+=x;sy+=y;
      burst(x,y,COLS[old[k]],lines>1?5:4,lines>2?1.25:1,ms+150);   // shards leave as the block shrinks
    });
    const x=Math.min(Math.max(sx/hit.size-fr.left,br.left-fr.left+80),br.right-fr.left-80);
    const y=Math.min(Math.max(sy/hit.size-fr.top,br.top-fr.top+50),br.bottom-fr.top-40);
    const word=lines>=4?'Spectacular!':['','','Nice!','Superb!'][lines];
    toast('+'+gain,st.combo>1?'Combo ×'+st.combo:word,x,y,lines>1||st.combo>1);
    setTimeout(()=>chime(lines),60);
    shake(Math.min(1.5+lines*1.6+st.combo*.8,8));
    bump(scoreEl.parentNode,1.12+Math.min(lines,4)*.04);
  }else thud(how==='drag'?0:110);
  if(mode==='vs'&&hooks.onMove)hooks.onMove({i,r,c});
  if(out){
    if(mode==='vs'){if(hooks.onOut)hooks.onOut()}
    // let a last clear finish before the board goes dark; a new game in the meantime cancels it
    else if(lines&&!calm.matches){const s=st;setTimeout(()=>{if(st===s&&st.over&&over.hidden)showOver()},clearEnd)}
    else showOver();
  }
  return true;
}
function showOver(){
  $('final').textContent=st.sc;
  const nb=st.sc>st.best0&&st.sc>0;
  $('overBest').textContent=nb?'New best score!':'Best: '+st.best;
  // the board goes dark in a wave from the top, then the panel comes up
  // its own delay variable: the last move's landing and clearing are still running on --dl
  cells.forEach((el,k)=>el.style.setProperty('--wd',(Math.floor(k/N)*45+(k%N)*12)+'ms'));
  bd.classList.add('gone');
  over.hidden=false;
  $('again').focus();
  if(nb)setTimeout(confetti,700);
}
function newGame(){cancelDrag();fresh();sel=-1;over.hidden=true;dealt=true;render();save()}

/* drag and drop */
function metrics(){const a=cells[0].getBoundingClientRect(),b=cells[1].getBoundingClientRect();return{x:a.left,y:a.top,cs:a.width,pitch:b.left-a.left}}
function cancelDrag(){
  if(glide){const g=glide;glide=null;g.el.remove();g.slot.classList.remove('lift');clearPv()}   // the move did not happen
  if(!drag)return;
  if(drag.el)drag.el.remove();
  drag.slot.classList.remove('lift');
  drag=null;clearPv();
}
tray.addEventListener('pointerdown',e=>{
  if(drag||e.button>0)return;
  landGlide();
  const b=e.target.closest('.slot');if(!b||b.disabled||st.over||locked)return;
  e.preventDefault();kbd=false;
  try{b.setPointerCapture(e.pointerId)}catch(_){}  // keep getting events if the pointer leaves the window
  drag={id:e.pointerId,i:+b.dataset.i,x0:e.clientX,y0:e.clientY,moved:false,touch:e.pointerType!=='mouse',el:null,r:null,c:null,ok:false,slot:b};
});
window.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  if(!drag.moved){
    if(Math.hypot(e.clientX-drag.x0,e.clientY-drag.y0)<6)return;
    const p=st.t[drag.i];if(!p){cancelDrag();return}   // placed some other way since the press
    drag.moved=true;
    if(sel>=0)select(sel);
    const m=metrics();
    drag.m=m;drag.dim=D[p.s];
    drag.el=document.createElement('div');drag.el.className='ghost';
    drag.el.innerHTML=pieceHTML(p,m.cs+'px',(m.pitch-m.cs)+'px');
    document.body.appendChild(drag.el);
    // the piece grows from its tray size to board size, out of the finger or cursor
    const W=drag.dim.w*m.pitch,H=drag.dim.h*m.pitch,ti=drag.slot.querySelector('.pc i');
    drag.from=ti?ti.getBoundingClientRect().width/m.cs:1;
    if(!calm.matches&&drag.el.animate){
      const pc=drag.el.firstChild;pc.style.transformOrigin=`${W/2}px ${drag.touch?H+m.pitch*1.3:H/2}px`;
      pc.animate([{transform:`scale(${drag.from})`},{transform:'scale(1.06)'},{transform:'scale(1)'}],{duration:220,easing:'ease-out'});
    }
    drag.slot.classList.add('lift');lift();
    drag.vx=0;drag.tilt=0;drag.px=e.clientX;
    const d=drag;requestAnimationFrame(function spin(){if(drag!==d)return;d.vx*=.82;paintGhost(d);requestAnimationFrame(spin)});
  }
  const m=drag.m,W=drag.dim.w*m.pitch,H=drag.dim.h*m.pitch;
  const left=e.clientX-W/2,top=drag.touch?e.clientY-H-m.pitch*1.3:e.clientY-H/2;
  drag.vx=drag.vx*.5+(e.clientX-drag.px)*.5;drag.px=e.clientX;
  drag.left=left;drag.top=top;paintGhost(drag);
  const c=Math.round((left-m.x)/m.pitch),r=Math.round((top-m.y)/m.pitch);
  if(r!==drag.r||c!==drag.c){
    drag.r=r;drag.c=c;
    const onBoard=r>-drag.dim.h&&c>-drag.dim.w&&r<N&&c<N;
    if(onBoard)drag.ok=preview(st.t[drag.i],r,c);else{drag.ok=false;clearPv()}
  }
});
/* the ghost leans into the direction it moves, and settles when it stops */
function paintGhost(d){
  if(calm.matches)d.tilt=0;else d.tilt+=(Math.max(-12,Math.min(12,d.vx*.9))-d.tilt)*.35;
  d.el.style.transform=`translate3d(${d.left}px,${d.top}px,0) rotate(${d.tilt.toFixed(2)}deg)`;
}
/* a drop that misses the board: the piece flies back to its place in the tray */
function flyBack(d){
  const home=d.slot.querySelector('.pc'),pc=d.el.firstChild;
  if(calm.matches||!home||!d.el.animate||!d.slot.isConnected){d.el.remove();d.slot.classList.remove('lift');return}
  const t=home.getBoundingClientRect(),k=t.width/pc.getBoundingClientRect().width;
  d.el.style.transformOrigin='0 0';
  const a=d.el.animate([{transform:d.el.style.transform},{transform:`translate3d(${t.left}px,${t.top}px,0) scale(${k})`}],{duration:240,easing:'cubic-bezier(.3,.7,.4,1)'});
  a.onfinish=()=>{d.el.remove();if(!(drag&&drag.slot===d.slot))d.slot.classList.remove('lift')};
}
function endDrag(e,cancel){
  if(!drag||e.pointerId!==drag.id)return;
  const d=drag;
  if(!d.moved){drag=null;if(!cancel)select(d.i);return}
  drag=null;clearPv();
  if(!cancel&&d.ok)glideIn(d);
  else flyBack(d);
}
/* a good drop: the piece glides the last bit into its cells, straightening up, while the
   preview stays lit under it; the move is made when it lands. Any new input lands it at once. */
let glide=null;
function glideIn(d){
  const x=d.m.x+d.c*d.m.pitch,y=d.m.y+d.r*d.m.pitch;
  pvKey='';preview(st.t[d.i],d.r,d.c);
  if(calm.matches||!d.el.animate){glide=d;landGlide();return}
  glide=d;d.el.classList.add('down');
  const a=d.el.animate([{transform:d.el.style.transform},{transform:`translate3d(${x}px,${y}px,0) rotate(0deg)`}],
    {duration:Math.min(150,70+Math.hypot(x-d.left,y-d.top)*1.5),easing:'cubic-bezier(.3,.7,.4,1)',fill:'forwards'});
  a.onfinish=()=>{if(glide===d)landGlide()};
}
function landGlide(){
  const d=glide;if(!d)return;glide=null;
  clearPv();d.el.remove();d.slot.classList.remove('lift');
  if(!place(d.i,d.r,d.c,'drag'))render();
}
window.addEventListener('pointerup',e=>endDrag(e,false));
window.addEventListener('pointercancel',e=>endDrag(e,true));
// switching away mid-drag may never deliver the release: drop the held block rather than leave it stuck to the page
window.addEventListener('blur',()=>{landGlide();cancelDrag()});
/* Enter or Space on a focused block: pointer clicks are handled above, so only take keyboard clicks (detail 0) */
tray.addEventListener('click',e=>{
  if(e.detail!==0)return;
  const b=e.target.closest('.slot');if(!b||b.disabled||st.over||locked)return;
  kbd=true;select(+b.dataset.i);
});

/* tap-to-place, mouse hover and keyboard */
function aimAt(el){
  const i=+el.dataset.i,{h,w}=D[st.t[sel].s];
  cur={r:Math.min(Math.floor(i/N),N-h),c:Math.min(i%N,N-w)};
}
bd.addEventListener('pointermove',e=>{
  if(sel<0||drag||e.pointerType!=='mouse')return;
  const el=e.target.closest('.cell');if(!el)return;
  aimAt(el);
  const k=sel+':'+cur.r+':'+cur.c;
  if(k===pvKey)return;
  pvKey=k;kbd=false;showPv();
});
bd.addEventListener('click',e=>{
  if(drag||sel<0||st.over||locked)return;   // a second finger's tap waits, like keys, while a block is held
  const el=e.target.closest('.cell');if(!el)return;
  aimAt(el);
  if(!place(sel,cur.r,cur.c)){pvKey='';showPv()}
});
bd.addEventListener('pointerleave',()=>{if(!drag&&!kbd){clearPv();pvKey=''}});
document.addEventListener('keydown',e=>{
  landGlide();
  // keys wait while a block is held: placing it from the keyboard would pull it out from under the pointer
  if(drag||st.over||locked||(e.target.closest&&e.target.closest('input,.dlg'))||document.querySelector('.dlg:not([hidden])'))return;
  if(e.key.length===1&&e.key>='1'&&e.key<='3'){kbd=true;select(+e.key-1);return}
  if(sel<0)return;
  const mv={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[e.key];
  if(mv){e.preventDefault();kbd=true;cur.r+=mv[0];cur.c+=mv[1];clampCur();showPv();return}
  if(e.key==='Enter'||e.key===' '){
    const f=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('button');
    // a focused button keeps its own Enter, except the block that is already picked: Enter places it
    if(f&&!(f.classList.contains('slot')&&+f.dataset.i===sel))return;
    e.preventDefault();kbd=true;place(sel,cur.r,cur.c);
  }else if(e.key==='Escape')select(sel);
});

$('new').addEventListener('click',newGame);
$('again').addEventListener('click',newGame);
sndBtn.addEventListener('click',()=>{mute=!mute;setSound();save()});

function start(data){
  const saved=load();
  st=(data&&valid(data.st)?norm(data.st):null)||saved||blank(0);
  if(st.t.every(p=>!p))deal(st);
  st.over=!st.t.some(p=>p&&anyFit(st.b,S[p.s]));   // from the board, not the save's word for it
  setSound();render();
  if(st.over)showOver();
}

/* The loading screen goes once the game's fonts are in, so no text changes typeface under the player: at most
   BOOT_MAX after the page opened, and not before BOOT_MIN, so a fast load shows it rather than flashing it. */
const BOOT_MIN=500,BOOT_MAX=2000;
{
  const el=$('boot'),css=$('fontcss'),sleep=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)));
  const sheet=new Promise(r=>{if(!css||css.media==='all')r();else{css.addEventListener('load',r);css.addEventListener('error',r)}});
  const fonts=sheet.then(()=>document.fonts&&Promise.all(['1em "Titan One"','800 1em Figtree','600 1em Figtree'].map(f=>document.fonts.load(f))));
  if(el)Promise.race([fonts,sleep(BOOT_MAX-performance.now())]).catch(()=>{}).then(()=>sleep(BOOT_MIN-performance.now()))
    .then(()=>{el.classList.add('done');setTimeout(()=>el.remove(),400)});
}

/* hooks for versus.js */
window.Gridpop={
  hooks,COLS,
  // the countdown numbers punch in (the text grows, not the dark scrim behind it)
  pulse(el){if(calm.matches||!el.animate)return;const f=parseFloat(getComputedStyle(el).fontSize),g=el.classList.contains('word')?1.15:1.7;   // a word is nearly board-wide already
    el.animate([{fontSize:f*g+"px",color:"#ffc531"},{fontSize:f*.92+"px",offset:.6},{fontSize:f+"px"}],{duration:420,easing:"ease-out"})},
  engine:{newVs,apply:applyMove},
  score:()=>st.sc,
  sets:()=>st.n,       // how many sets of blocks this player has been dealt
  stuck:()=>st.over,   // no block in hand fits
  // 1v1: a copy of the game after each move, so moves the friend never counted can be taken back
  snap:()=>copy(st),
  // a copy, so play after a take-back cannot change the snapshot a second take-back would return to
  restore(s){if(mode!=='vs')return;cancelDrag();st=copy(s);sel=-1;render()},
  startVs(seed){
    cancelDrag();
    if(mode==='solo'){soloSt=st;save()}
    mode='vs';
    st=newVs(seed);sel=-1;locked=true;over.hidden=true;
    document.body.classList.add('vs');
    render();
  },
  unlock(){locked=false},
  // a drop made before time ran out still counts
  lock(){landGlide();locked=true;cancelDrag();if(sel>=0)select(sel);clearPv()},
  endVs(){
    if(mode!=='vs')return;
    cancelDrag();
    mode='solo';locked=false;sel=-1;over.hidden=true;
    document.body.classList.remove('vs');
    st=soloSt||load()||blank(0);soloSt=null;
    render();if(st.over)showOver();
  }
};
window.claude?.hot?.snapshot?.(()=>({st:mode==='vs'?soloSt:st}));
window.claude?.hot?.ready?window.claude.hot.ready(start):start(window.claude?.hot?.data??{});
}
