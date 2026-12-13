/* Gridpop: the solo game, plus the hooks versus.js drives for 1v1 (window.Gridpop). */
{
const N=8;
const COLS=['#ff4d5e','#ff9f1c','#ffd23f','#3ddc84','#2ec4f1','#4d7cff','#b45cff'];
const sq=(h,w)=>{const a=[];for(let r=0;r<h;r++)for(let c=0;c<w;c++)a.push([r,c]);return a};
const S=[
  [[0,0]],
  sq(1,2),sq(2,1),sq(1,3),sq(3,1),sq(1,4),sq(4,1),sq(1,5),sq(5,1),
  sq(2,2),sq(3,3),sq(2,3),sq(3,2),
  [[0,0],[1,0],[1,1]],[[0,0],[0,1],[1,0]],[[0,0],[0,1],[1,1]],[[0,1],[1,0],[1,1]],
  [[0,0],[1,0],[2,0],[2,1]],[[0,0],[0,1],[0,2],[1,0]],[[0,0],[0,1],[1,1],[2,1]],[[0,2],[1,0],[1,1],[1,2]],
  [[0,1],[1,1],[2,1],[2,0]],[[0,0],[1,0],[1,1],[1,2]],[[0,0],[0,1],[1,0],[2,0]],[[0,0],[0,1],[0,2],[1,2]],
  [[0,0],[0,1],[0,2],[1,1]],[[0,1],[1,0],[1,1],[1,2]],[[0,0],[1,0],[1,1],[2,0]],[[0,1],[1,0],[1,1],[2,1]],
  [[0,1],[0,2],[1,0],[1,1]],[[0,0],[0,1],[1,1],[1,2]],[[0,0],[1,0],[1,1],[2,1]],[[0,1],[1,0],[1,1],[2,0]],
  [[0,0],[1,0],[2,0],[2,1],[2,2]],[[0,0],[0,1],[0,2],[1,0],[2,0]],[[0,0],[0,1],[0,2],[1,2],[2,2]],[[0,2],[1,2],[2,0],[2,1],[2,2]]
];
const D=S.map(s=>({h:Math.max(...s.map(p=>p[0]))+1,w:Math.max(...s.map(p=>p[1]))+1}));
const $=id=>document.getElementById(id);
const bd=$('board'),tray=$('tray'),frame=$('frame'),over=$('over');
const scoreEl=$('score'),bestEl=$('best'),undoBtn=$('undo'),sndBtn=$('snd');
const KEY='gridpop.v1',OLD_KEY='leadlight.v1'; // OLD_KEY holds saves from the first version
const hooks={};
let st,undo=null,sel=-1,cur={r:0,c:0},drag=null,mute=false,actx=null;
let kbd=false,pvKey='',marked=[];
let mode='solo',locked=false,soloSt=null;

for(let i=0;i<N*N;i++){const d=document.createElement('div');d.className='cell';d.dataset.i=i;bd.appendChild(d)}
const cells=[...bd.children];

/* rules */
const fits=(b,s,r,c)=>s.every(([y,x])=>{const rr=r+y,cc=c+x;return rr>=0&&cc>=0&&rr<N&&cc<N&&b[rr*N+cc]<0});
const anyFit=(b,s)=>{for(let r=0;r<N;r++)for(let c=0;c<N;c++)if(fits(b,s,r,c))return true;return false};
const scan=b=>{const rows=[],cols=[];for(let k=0;k<N;k++){let fr=true,fc=true;for(let j=0;j<N;j++){if(b[k*N+j]<0)fr=false;if(b[j*N+k]<0)fc=false}if(fr)rows.push(k);if(fc)cols.push(k)}return{rows,cols}};
const lineCells=({rows,cols})=>{const set=new Set();rows.forEach(r=>{for(let c=0;c<N;c++)set.add(r*N+c)});cols.forEach(c=>{for(let r=0;r<N;r++)set.add(r*N+c)});return set};
const rnd=n=>Math.floor(Math.random()*n);
const newPiece=()=>({s:rnd(S.length),c:rnd(COLS.length)});
/* versus: both players draw block sets from the same seed, so they get identical blocks */
const seeded=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};

/* the rules engine: pure functions of a state object, shared by your own game and by
   versus.js, which replays the friend's moves with it to check them */
function deal(s){
  if(s.seed!=null){   // versus: set n comes from the shared seed, never from the board
    const r=seeded((s.seed+s.n*7919)|0);s.n++;
    s.t=[0,1,2].map(()=>({s:Math.floor(r()*S.length),c:Math.floor(r()*COLS.length)}));
    return;
  }
  let t;
  for(let k=0;k<40;k++){t=[newPiece(),newPiece(),newPiece()];if(t.some(p=>anyFit(s.b,S[p.s])))break}
  s.t=t;
}
function applyMove(s,i,r,c){
  if(!Number.isInteger(i)||!Number.isInteger(r)||!Number.isInteger(c))return null;
  const p=s.t[i];if(!p)return null;
  const sh=S[p.s];
  if(!fits(s.b,sh,r,c))return null;
  sh.forEach(([y,x])=>s.b[(r+y)*N+c+x]=p.c);
  let gain=sh.length;
  const sc=scan(s.b),lines=sc.rows.length+sc.cols.length,hit=lineCells(sc),old={};
  hit.forEach(k=>{old[k]=s.b[k]});
  if(lines){
    s.combo++;s.miss=0;
    gain+=10*lines*lines*s.combo;
    hit.forEach(k=>s.b[k]=-1);
  }else{s.miss++;if(s.miss>=3)s.combo=0}
  s.sc+=gain;
  s.t[i]=null;
  if(s.t.every(q=>!q))deal(s);
  s.over=!s.t.some(q=>q&&anyFit(s.b,S[q.s]));
  return{gain,lines,hit,old};
}
const newVs=seed=>{const s={b:Array(N*N).fill(-1),t:[],sc:0,best:0,best0:0,combo:0,miss:0,over:false,seed:seed>>>0,n:0};deal(s);return s};
function fresh(){
  const best=st?Math.max(st.best,st.sc):0;
  st={b:Array(N*N).fill(-1),t:[],sc:0,best,best0:best,combo:0,miss:0,over:false};
  deal(st);
}
function demo(best){
  const b=Array(N*N).fill(-1);
  const put=(r,c,k)=>b[r*N+c]=k;
  [0,1,2,3,4,5].forEach(c=>put(7,c,[2,4,2,0,5,3][c]));
  [[6,0,4],[6,1,2],[6,2,5],[6,5,1],[6,7,3],[5,0,2],[5,1,6],[5,6,3],[5,7,3],[4,0,5],[4,7,0],[3,7,0],[2,3,1],[2,4,1]].forEach(a=>put(...a));
  return{b,t:[{s:1,c:1},{s:9,c:6},{s:25,c:4}],sc:0,best,best0:best,combo:0,miss:0,over:false};
}

/* saved games come from storage or a hot reload: check them before trusting them */
const okCell=v=>Number.isInteger(v)&&v>=-1&&v<COLS.length;
const okPiece=p=>p===null||(!!p&&Number.isInteger(p.s)&&p.s>=0&&p.s<S.length&&Number.isInteger(p.c)&&p.c>=0&&p.c<COLS.length);
const valid=v=>!!v&&Array.isArray(v.b)&&v.b.length===N*N&&v.b.every(okCell)&&Array.isArray(v.t)&&v.t.length===3&&v.t.every(okPiece)&&Number.isFinite(v.sc)&&v.sc>=0;
function norm(v){
  const sc=Math.floor(v.sc),best=Math.max(Math.floor(Number(v.best))||0,sc);
  return{b:v.b.slice(),t:v.t.map(p=>p&&{s:p.s,c:p.c}),sc,best,
    best0:Number.isFinite(v.best0)?v.best0:(sc>=best?0:best),
    combo:Math.max(0,v.combo|0),miss:Math.max(0,v.miss|0),over:!!v.over};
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
  marked=[];
  cells.forEach((el,i)=>{const v=st.b[i];el.className=v>=0?'cell f':'cell';if(v>=0)el.style.setProperty('--c',COLS[v])});
}
function drawTray(){
  const f=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.slot');
  const want=f?+f.dataset.i:-1;
  tray.innerHTML=st.t.map((p,i)=>{
    if(!p)return `<button class="slot" data-i="${i}" disabled aria-label="Used"></button>`;
    const dead=!anyFit(st.b,S[p.s]);
    return `<button class="slot${sel===i?' on':''}${dead?' dead':''}" data-i="${i}" aria-label="Block ${i+1}, ${S[p.s].length} squares${dead?', does not fit':''}" aria-pressed="${sel===i}">${pieceHTML(p,'var(--ts)','calc(var(--ts)*.08)')}</button>`;
  }).join('');
  if(want>=0){
    const bs=[...tray.children],b=bs[want]&&!bs[want].disabled?bs[want]:bs.find(x=>!x.disabled);
    if(b)b.focus();
  }
}
function drawStats(){
  scoreEl.textContent=st.sc;
  if(mode==='solo')bestEl.textContent=Math.max(st.best,st.sc);
  undoBtn.disabled=!undo||mode==='vs';
}
function render(){drawBoard();drawTray();drawStats();pvKey='';if(sel>=0&&kbd)showPv()}
function setSound(){sndBtn.textContent=mute?'Sound off':'Sound on';sndBtn.setAttribute('aria-pressed',String(!mute))}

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
    if(actx.state==='suspended')actx.resume();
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
function tick(){const a=ac();if(a)tone(a,'triangle',220,a.currentTime,.08,.12)}

function toast(text,sub,x,y){
  const d=document.createElement('div');d.className='toast';
  d.style.left=x+'px';d.style.top=y+'px';
  d.textContent=text;
  if(sub){const s=document.createElement('small');s.textContent=sub;d.appendChild(s)}
  frame.appendChild(d);setTimeout(()=>d.remove(),1100);
}

function place(i,r,c){
  if(locked||st.over)return false;
  const p=st.t[i];if(!p||!fits(st.b,S[p.s],r,c))return false;
  const before=mode==='vs'?null:JSON.parse(JSON.stringify(st));
  const{gain,lines,hit,old}=applyMove(st,i,r,c);
  undo=before;
  if(mode==='solo')st.best=Math.max(st.best,st.sc);
  sel=-1;
  const out=st.over;
  render();save();
  if(lines){
    hit.forEach(k=>{cells[k].style.setProperty('--c',COLS[old[k]]);cells[k].classList.add('pop')});
    const fr=frame.getBoundingClientRect(),br=bd.getBoundingClientRect();
    let sx=0,sy=0;
    hit.forEach(k=>{const q=cells[k].getBoundingClientRect();sx+=q.left+q.width/2;sy+=q.top+q.height/2});
    const x=Math.min(Math.max(sx/hit.size-fr.left,br.left-fr.left+70),br.right-fr.left-70);
    const word=lines>=4?'Spectacular!':['','','Nice!','Superb!'][lines];
    toast('+'+gain,st.combo>1?'Combo ×'+st.combo:word,x,sy/hit.size-fr.top);
    chime(lines);
  }else tick();
  if(mode==='vs'&&hooks.onMove)hooks.onMove({i,r,c});
  if(out){if(mode==='vs'){if(hooks.onOut)hooks.onOut()}else showOver()}
  return true;
}
function showOver(){
  $('final').textContent=st.sc;
  $('overBest').textContent=st.sc>st.best0?'New best score!':'Best: '+st.best;
  $('overUndo').hidden=!undo;
  over.hidden=false;
  $('again').focus();
}
function newGame(){cancelDrag();fresh();undo=null;sel=-1;over.hidden=true;render();save()}
function doUndo(){
  if(!undo||mode==='vs')return;
  cancelDrag();st=undo;undo=null;st.over=false;over.hidden=true;sel=-1;render();save();
}

/* drag and drop */
function metrics(){const a=cells[0].getBoundingClientRect(),b=cells[1].getBoundingClientRect();return{x:a.left,y:a.top,cs:a.width,pitch:b.left-a.left}}
function cancelDrag(){
  if(!drag)return;
  if(drag.el)drag.el.remove();
  drag.slot.classList.remove('lift');
  drag=null;clearPv();
}
tray.addEventListener('pointerdown',e=>{
  if(drag||e.button>0)return;
  const b=e.target.closest('.slot');if(!b||b.disabled||st.over||locked)return;
  e.preventDefault();kbd=false;
  try{b.setPointerCapture(e.pointerId)}catch(_){}  // keep getting events if the pointer leaves the window
  drag={id:e.pointerId,i:+b.dataset.i,x0:e.clientX,y0:e.clientY,moved:false,touch:e.pointerType!=='mouse',el:null,r:null,c:null,ok:false,slot:b};
});
window.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  if(!drag.moved){
    if(Math.hypot(e.clientX-drag.x0,e.clientY-drag.y0)<6)return;
    drag.moved=true;
    if(sel>=0)select(sel);
    const m=metrics(),p=st.t[drag.i];
    drag.m=m;drag.dim=D[p.s];
    drag.el=document.createElement('div');drag.el.className='ghost';
    drag.el.innerHTML=pieceHTML(p,m.cs+'px',(m.pitch-m.cs)+'px');
    document.body.appendChild(drag.el);
    drag.slot.classList.add('lift');
  }
  const m=drag.m,W=drag.dim.w*m.pitch,H=drag.dim.h*m.pitch;
  const left=e.clientX-W/2,top=drag.touch?e.clientY-H-m.pitch*1.3:e.clientY-H/2;
  drag.el.style.transform=`translate3d(${left}px,${top}px,0)`;
  const c=Math.round((left-m.x)/m.pitch),r=Math.round((top-m.y)/m.pitch);
  if(r!==drag.r||c!==drag.c){
    drag.r=r;drag.c=c;
    const onBoard=r>-drag.dim.h&&c>-drag.dim.w&&r<N&&c<N;
    if(onBoard)drag.ok=preview(st.t[drag.i],r,c);else{drag.ok=false;clearPv()}
  }
});
function endDrag(e,cancel){
  if(!drag||e.pointerId!==drag.id)return;
  const d=drag;
  if(!d.moved){drag=null;if(!cancel)select(d.i);return}
  cancelDrag();
  if(!cancel&&d.ok)place(d.i,d.r,d.c);
}
window.addEventListener('pointerup',e=>endDrag(e,false));
window.addEventListener('pointercancel',e=>endDrag(e,true));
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
  if(sel<0||st.over||locked)return;
  const el=e.target.closest('.cell');if(!el)return;
  aimAt(el);
  if(!place(sel,cur.r,cur.c)){pvKey='';showPv()}
});
bd.addEventListener('pointerleave',()=>{if(!drag&&!kbd){clearPv();pvKey=''}});
document.addEventListener('keydown',e=>{
  if(st.over||locked||(e.target.closest&&e.target.closest('input,.dlg'))||document.querySelector('.dlg:not([hidden])'))return;
  if(e.key.length===1&&e.key>='1'&&e.key<='3'){kbd=true;select(+e.key-1);return}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();doUndo();return}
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

undoBtn.addEventListener('click',doUndo);
$('overUndo').addEventListener('click',doUndo);
$('new').addEventListener('click',newGame);
$('again').addEventListener('click',newGame);
sndBtn.addEventListener('click',()=>{mute=!mute;setSound();save()});

function start(data){
  const saved=load();
  st=(data&&valid(data.st)?norm(data.st):null)||saved||demo(0);
  if(data&&valid(data.undo))undo=norm(data.undo);
  if(st.t.every(p=>!p))deal(st);
  setSound();render();
  if(st.over)showOver();
}

/* hooks for versus.js */
window.Gridpop={
  hooks,COLS,
  engine:{newVs,apply:applyMove},
  score:()=>st.sc,
  startVs(seed){
    cancelDrag();
    if(mode==='solo'){soloSt=st;save()}
    mode='vs';
    st=newVs(seed);undo=null;sel=-1;locked=true;over.hidden=true;
    document.body.classList.add('vs');
    render();
  },
  unlock(){locked=false},
  lock(){locked=true;cancelDrag();if(sel>=0)select(sel);clearPv()},
  endVs(){
    if(mode!=='vs')return;
    cancelDrag();
    mode='solo';locked=false;undo=null;sel=-1;over.hidden=true;
    document.body.classList.remove('vs');
    st=soloSt||load()||demo(0);soloSt=null;
    render();if(st.over)showOver();
  }
};
window.claude?.hot?.snapshot?.(()=>({st:mode==='vs'?soloSt:st,undo:mode==='vs'?null:undo}));
window.claude?.hot?.ready?window.claude.hot.ready(start):start(window.claude?.hot?.data??{});
}
