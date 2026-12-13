/* 1v1 online play over PeerJS (WebRTC). No server of our own: the free PeerJS cloud
   introduces the two browsers, then they talk to each other directly.
   The library is loaded only when someone opens 1v1, so solo players never download it. */
{
const G=window.Gridpop;
const $=id=>document.getElementById(id);
const PEER_SRC='https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const PEER_SRI='sha384-nlUQ8ZqCbvStErob+biJNzSgltf6urV3VGqhfIfzhmg9RXmpeRm76ELw0pYnKlTR';
const PRE='gridpop-room-';          // namespaces our room ids on the shared PeerJS server
const ROUND=180;                    // seconds per round
const GRACE=3000;                   // ms to wait for the friend's final score after time is up
const JOIN_TIMEOUT=15000;
const ABC='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const app=document.querySelector('.app'),dlg=$('vsDlg'),hint=$('hint'),HINT=hint.textContent;
const bar=$('vsBar'),clockEl=$('clock'),themEl=$('themSc'),countEl=$('count'),resEl=$('vsOver'),rematchBtn=$('rematch');
/* phase: idle (no match) → count → play → results → count … ; round is the host's seed, tagged on every message */
let peer=null,conn=null,host=false,phase='idle',round=0,gen=0,op=0,clock=0,grace=0,ends=0,lib=null;
let me={sc:0,done:false},them={sc:0,done:false},wins={me:0,them:0};

const mini=$('mini');
mini.innerHTML='<i></i>'.repeat(64);
const minis=[...mini.children];
function drawMini(b){minis.forEach((el,i)=>{const v=b?b[i]:-1;el.style.background=v>=0?G.COLS[v]:''})}
const say=t=>{$('vsStatus').textContent=t};
const fmt=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
const newCode=()=>Array.from({length:5},()=>ABC[Math.floor(Math.random()*ABC.length)]).join('');
const send=m=>{try{if(conn&&conn.open)conn.send(m)}catch(e){}};
const score=v=>Math.min(1e9,Math.max(0,Math.floor(Number(v))||0));

function loadPeer(){
  if(window.Peer)return Promise.resolve();
  if(!lib)lib=new Promise((ok,fail)=>{
    const s=document.createElement('script');
    s.src=PEER_SRC;s.integrity=PEER_SRI;s.crossOrigin='anonymous';
    s.onload=ok;s.onerror=()=>{lib=null;s.remove();fail()};
    document.head.appendChild(s);
  });
  return lib;
}
async function ready(){
  try{await loadPeer();return true}
  catch(e){say('Online play could not load. Check your internet connection and try again.');return false}
}
function errText(err){
  if(err.type==='peer-unavailable')return 'No room with that code. Check it with your friend; a room closes when its creator leaves.';
  if(['network','server-error','socket-error','socket-closed'].includes(err.type))return 'Could not reach the matchmaking server. Try again in a moment. (Online play does not work inside the Claude preview.)';
  if(err.type==='browser-incompatible')return 'This browser cannot do online play. Try Chrome, Edge, Firefox or Safari.';
  return 'Connection problem ('+err.type+'). Try again.';
}
function teardown(){
  const c=conn,p=peer;conn=null;peer=null;   // cleared first, so their close events are ignored as stale
  try{if(c)c.close()}catch(e){}
  try{if(p)p.destroy()}catch(e){}
}

/* dialog */
function openDlg(){
  dlg.hidden=false;app.inert=true;
  $('vsMenu').hidden=false;$('vsWait').hidden=true;say('');
  $('create').focus();
}
function closeDlg(){dlg.hidden=true;app.inert=false}
function cancelDlg(){op++;closeDlg();if(phase==='idle')teardown()}

async function create(tries=0){
  const my=++op;
  say('Opening a room…');
  if(!await ready()||my!==op)return;
  teardown();host=true;wins={me:0,them:0};
  const code=newCode();
  const p=peer=new Peer(PRE+code);
  p.on('open',()=>{
    if(p!==peer)return;
    $('vsMenu').hidden=true;$('vsWait').hidden=false;
    $('roomCode').textContent=code;
    say('Waiting for your friend to join…');
    $('copyLink').focus();
  });
  p.on('connection',c=>{
    if(p!==peer)return;
    if(conn&&conn.open){c.close();return}   // one friend per room
    if(conn)try{conn.close()}catch(e){}      // replace an attempt that never opened
    conn=c;wire(c);
    c.on('open',()=>{if(c===conn){closeDlg();newRound()}});
  });
  // the matchmaking link can drop while waiting; reconnect so the code keeps working
  p.on('disconnected',()=>{if(p===peer&&!p.destroyed)try{p.reconnect()}catch(e){}});
  p.on('error',err=>{
    if(p!==peer)return;
    if(err.type==='unavailable-id'&&tries<3){create(tries+1);return}
    say(errText(err));
  });
}
async function join(raw){
  const code=String(raw).toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(code.length!==5){say('Room codes are 5 letters and numbers.');return}
  const my=++op;
  say('Joining room '+code+'…');
  if(!await ready()||my!==op)return;
  teardown();host=false;wins={me:0,them:0};
  const p=peer=new Peer();
  p.on('open',()=>{
    if(p!==peer)return;
    const c=conn=p.connect(PRE+code,{reliable:true});
    wire(c);
    c.on('open',()=>{if(c===conn){closeDlg();say('')}});
  });
  p.on('error',err=>{if(p===peer)say(errText(err))});
  setTimeout(()=>{
    if(my===op&&p===peer&&!(conn&&conn.open))say('Could not connect to your friend. One of your networks may block direct connections (common on school or office wifi); try mobile data or another network.');
  },JOIN_TIMEOUT);
}
function wire(c){
  c.on('data',m=>{if(c===conn)onData(m)});
  c.on('close',()=>{if(c===conn)left(false)});
  c.on('error',()=>{if(c===conn)left(false)});
}

/* messages from the friend: treat as untrusted data */
function onData(m){
  if(!m||typeof m!=='object')return;
  if(m.t==='go'){if(!host)begin(Number(m.seed)>>>0)}
  else if(m.t==='st'){
    if(m.r!==round||phase!=='play')return;
    const b=Array.isArray(m.b)&&m.b.length===64?m.b.map(v=>Number.isInteger(v)&&v>=0&&v<G.COLS.length?v:-1):null;
    them.sc=score(m.sc);themEl.textContent=them.sc;drawMini(b);
  }
  else if(m.t==='done'){
    if(m.r!==round||phase!=='play'||them.done)return;
    them.done=true;them.sc=score(m.sc);themEl.textContent=them.sc;
    if(!me.done)hint.textContent='Your friend finished with '+them.sc+'. Keep going!';
    checkEnd();
  }
  else if(m.t==='again'){if(host&&phase==='results')newRound()}
  else if(m.t==='bye')left(false);
}

/* rounds */
function newRound(){
  if(phase==='count'||phase==='play')return;
  const seed=(Math.floor(Math.random()*2**32)>>>0)||1;
  send({t:'go',seed});
  begin(seed);
}
function begin(seed){
  const g=++gen;
  round=seed;phase='count';
  clearInterval(clock);clearTimeout(grace);
  me={sc:0,done:false};them={sc:0,done:false};
  bar.hidden=false;resEl.hidden=true;
  themEl.textContent='0';clockEl.textContent=fmt(ROUND);clockEl.classList.remove('low');
  rematchBtn.disabled=false;rematchBtn.textContent='Rematch';
  drawMini(null);
  G.startVs(seed);
  hint.textContent='You both get the same blocks. Highest score when time runs out, or when you are both stuck, wins.';
  let n=3;
  const step=()=>{
    if(g!==gen)return;
    if(n>0){countEl.hidden=false;countEl.textContent=n;n--;setTimeout(step,700);return}
    countEl.textContent='Go!';
    setTimeout(()=>{if(g===gen)countEl.hidden=true},500);
    phase='play';
    G.unlock();
    ends=Date.now()+ROUND*1000;
    clock=setInterval(()=>tickClock(g),250);
  };
  step();
}
function tickClock(g){
  if(g!==gen)return;
  const left=Math.max(0,Math.ceil((ends-Date.now())/1000));
  if(clockEl.textContent!==fmt(left))clockEl.textContent=fmt(left);
  clockEl.classList.toggle('low',left<=10);
  if(left>0)return;
  clearInterval(clock);
  finishMe('Time is up.');
  // if the friend's final score never arrives, end with the last score we heard
  grace=setTimeout(()=>{if(g===gen&&phase==='play'&&!them.done){them.done=true;checkEnd()}},GRACE);
}
function finishMe(why){
  if(phase!=='play'||me.done)return;
  me.done=true;me.sc=G.score();
  G.lock();
  send({t:'done',r:round,sc:me.sc});
  if(!them.done)hint.textContent=why+' Your friend is still playing…';
  checkEnd();
}
function checkEnd(){
  if(phase!=='play'||!me.done||!them.done)return;
  phase='results';
  clearInterval(clock);clearTimeout(grace);
  if(me.sc>them.sc)wins.me++;else if(me.sc<them.sc)wins.them++;
  $('vsRes').textContent=me.sc>them.sc?'You win!':me.sc<them.sc?'Your friend wins':'It’s a draw';
  $('vsMe').textContent=me.sc;$('vsThem').textContent=them.sc;
  $('vsSeries').textContent='Rounds won: you '+wins.me+', friend '+wins.them;
  resEl.hidden=false;
  hint.textContent=HINT;
  rematchBtn.focus();
}
function rematch(){
  if(phase!=='results')return;
  if(host)newRound();
  else{send({t:'again'});rematchBtn.disabled=true;rematchBtn.textContent='Waiting for friend…'}
}
function left(byMe){
  const was=phase!=='idle';
  if(byMe)send({t:'bye'});
  op++;gen++;phase='idle';round=0;
  clearInterval(clock);clearTimeout(grace);
  teardown();
  bar.hidden=true;resEl.hidden=true;countEl.hidden=true;
  G.endVs();
  hint.textContent=!byMe&&was?'Your friend left the match.':HINT;
  if(!byMe&&!was&&!dlg.hidden)say('Your friend disconnected.');
}

G.hooks.onMove=(b,sc)=>{if(phase!=='play')return;me.sc=sc;send({t:'st',r:round,b,sc})};
G.hooks.onOut=()=>finishMe('Out of moves.');

/* buttons */
$('vsBtn').addEventListener('click',()=>{openDlg();loadPeer().catch(()=>{})});  // start fetching the library while they choose
$('vsClose').addEventListener('click',cancelDlg);
$('create').addEventListener('click',()=>create());
$('joinForm').addEventListener('submit',e=>{e.preventDefault();join($('joinCode').value)});
$('copyLink').addEventListener('click',()=>{
  const link=location.href.split('#')[0]+'#'+$('roomCode').textContent;
  const fallback=()=>say('Copy this link: '+link);
  try{navigator.clipboard.writeText(link).then(()=>say('Invite link copied. Send it to your friend.'),fallback)}catch(e){fallback()}
});
rematchBtn.addEventListener('click',rematch);
$('leave').addEventListener('click',()=>left(true));
$('leave2').addEventListener('click',()=>left(true));
dlg.addEventListener('keydown',e=>{if(e.key==='Escape')cancelDlg()});
window.addEventListener('pagehide',()=>send({t:'bye'}));

/* opened from an invite link like …/#K7Q2M */
const h=location.hash.slice(1).toUpperCase();
if(/^[A-Z0-9]{5}$/.test(h)){
  try{history.replaceState(null,'',location.href.split('#')[0])}catch(e){}
  openDlg();$('joinCode').value=h;join(h);
}
}
