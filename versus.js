/* 1v1 online play over PeerJS (WebRTC). No game server of our own: the free PeerJS cloud
   introduces the two browsers, then they talk to each other directly, or through Cloudflare's
   relay when their networks cannot link directly (passwords from api/turn.js, see relay()).
   The library is loaded only when someone opens 1v1, so solo players never download it.

   Competitive integrity, without a server:
   - Neither player picks the blocks. The host commits to a secret (sends its SHA-256),
     the guest replies with its own secret, the host reveals; the seed is a hash of both.
   - Players send moves, not scores. Each browser replays the friend's moves with the
     same rules engine and seed, so it computes the friend's score itself. An illegal or
     out-of-order move stops the friend's scoring for the round.
   - Your own clock decides: moves that arrive after time is up on your side are not counted.
   - The host must reveal its secret within REVEAL_WAIT of seeing the guest's, so it cannot
     stall before the clock starts to study blocks it already knows.
   - Your view of the friend's board only shows their moves from sets you have been dealt
     yourself: a friend who is ahead would otherwise show you your upcoming blocks.
   - At the end each side says how many of the other's moves it counted, so a lag spike at
     the buzzer cannot leave the two screens showing different winners. A claim that only a
     lag spike could explain (moves from the last DISPUTE ms) is accepted; any other is not.
   What this cannot stop without a server: reading upcoming blocks from the console,
   or letting a program play. */
{
const G=window.Gridpop;
const $=id=>document.getElementById(id);
// two CDNs serve the byte-identical file, so the one integrity hash covers both
const PEER_SRCS=['https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js','https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
const PEER_SRI='sha384-nlUQ8ZqCbvStErob+biJNzSgltf6urV3VGqhfIfzhmg9RXmpeRm76ELw0pYnKlTR';
const PROTO=5;                      // bump when messages or the piece generator change; mismatched versions refuse to play
const PRE='gridpop-room-';          // namespaces our room ids on the shared PeerJS server
const RELAY_URL='api/turn';         // our Vercel function: short-lived relay passwords (they last 24 h)
const RELAY_WAIT=4000;              // ms to wait for them before going on with direct links only
const RELAY_KEEP=6*3600000;         // reuse them this long, so a room opened from an old tab still has hours left
// used when the relay cannot be had: finds each side's public address, enough for most home networks
const STUN=[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}];
/* Round length, chosen with a simulation of bots racing the clock on the same blocks: the better
   player wins as often in 2:30 as in 3:00. A finish within CLOSE goes to overtime while both
   players can still move, at most MAX_OT times, so no round runs past 3:30. About 1 in 12 evenly
   matched rounds gets overtime, and it changes the winner in about a third of those. */
const ROUND=150;                    // seconds of regulation
const OT=30;                        // seconds of each overtime
const MAX_OT=2;
const CLOSE=0.1;                    // overtime when the scores are within this share of the higher one
const OT_COUNT=1500;                // ms of "Overtime" before play resumes
const COUNT_MS=2100;                // the 3, 2, 1 countdown (700 ms each)
const LATE=2000;                    // ms allowed for network delay after time is up
const EARLY=1000;                   // ms a friend's first move may arrive before our own Go
const REVEAL_WAIT=3000;             // guest: ms the host has to reveal, one round trip after our secret
const SECRET_WAIT=10000;            // host: ms the guest has to answer our commit
const TALLY_WAIT=LATE+3000;         // ms to wait for the friend's count of our moves before showing results
const DISPUTE=10000;                // only our moves from this last stretch of the round can have arrived late
const JOIN_TIMEOUT=15000,HELLO_TIMEOUT=6000;
const OPEN_TIMEOUT=8000;             // the free matchmaking server sometimes hangs instead of failing
const RETRIES=4;                     // its outages are short: retry this many times, waiting 1 s, 2 s, 3 s, 4 s
const ROOM_WAIT=120000;              // a guest keeps knocking this long on a room that is not open (yet, or again)
const KNOCK=3000;                    // ms between knocks; the server itself takes about 5 s to say a room is not there
const ABC='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const app=document.querySelector('.app'),dlg=$('vsDlg'),hint=$('hint'),HINT=hint.textContent;
const bar=$('vsBar'),clockEl=$('clock'),themEl=$('themSc'),countEl=$('count'),resEl=$('vsOver'),rematchBtn=$('rematch');
/* phase: idle → ready (versions agreed) → seed (commit-reveal) → count → play → results → seed … */
let seg=0;                           // 0 in regulation, then 1, 2 for each overtime
let peer=null,conn=null,host=false,phase='idle',round=0,gen=0,op=0,clock=0,grace=0,helloT=0,goAt=0,ends=0,lib=null;
let secret='',commitH='',sent=0,opp=null,oppK=0,seedT=0,tallyT=0;
// friend's board per move; our score, send time and game per move; notes from the periods before an overtime
let oppSnaps=[],myHist=[0],myT=[],mySnaps=[],told=false,waited=false,kept=[];
let me={done:false},them={done:false,bad:0,late:0,claim:null,tally:null},wins={me:0,them:0};

const mini=$('mini');
mini.innerHTML='<i></i>'.repeat(64);
const minis=[...mini.children];
function drawMini(b){minis.forEach((el,i)=>{const v=b?b[i]:-1;el.style.background=v>=0?G.COLS[v]:''})}
const say=t=>{$('vsStatus').textContent=t};
const fmt=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
// a room code from what a player typed or pasted: a bare code, or a whole invite link (…/#K7Q2M), with any
// punctuation a chat app added; only the part after the # of a link counts
function codeOf(raw){
  let h=String(raw);const k=h.lastIndexOf('#');if(k>=0)h=h.slice(k+1);
  try{h=decodeURIComponent(h)}catch(e){}       // a mangled link must not stop the game loading
  return h.toUpperCase().replace(/[^A-Z0-9]/g,'');
}
const newCode=()=>Array.from({length:5},()=>ABC[Math.floor(Math.random()*ABC.length)]).join('');
const send=m=>{try{if(conn&&conn.open)conn.send(m)}catch(e){}};
const num=v=>Math.min(1e9,Math.max(0,Math.floor(Number(v))||0));

/* crypto for the shared seed */
const hex=buf=>[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
const newSecret=()=>{const a=new Uint8Array(16);crypto.getRandomValues(a);return hex(a)};
const sha=async str=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str)));
const seedOf=async(hostS,guestS,n)=>parseInt((await sha(hostS+':'+guestS+':'+n)).slice(0,8),16)>>>0;
const isSecret=s=>typeof s==='string'&&/^[0-9a-f]{32}$/.test(s);
const isHash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);

const loadFrom=src=>new Promise((ok,fail)=>{
  const s=document.createElement('script');
  s.src=src;s.integrity=PEER_SRI;s.crossOrigin='anonymous';
  s.onload=()=>window.Peer?ok():fail();
  s.onerror=()=>{s.remove();fail()};
  document.head.appendChild(s);
});
function loadPeer(){
  if(window.Peer)return Promise.resolve();
  if(!lib)lib=PEER_SRCS.reduce((p,src)=>p.catch(()=>loadFrom(src)),Promise.reject())
    .catch(e=>{lib=null;throw e});     // a later click tries both again
  return lib;
}
/* Phones on mobile data and many home routers cannot link directly and need a relay; the one PeerJS
   ships with was shut down, so without ours those friends never connect. Never fails: if the function
   cannot be reached (the game opened from a file, an outage), play goes on with direct links only. */
let ice=null,iceAt=0,iceP=null;
function relay(){
  if(ice&&Date.now()-iceAt<RELAY_KEEP)return Promise.resolve();
  if(!iceP)iceP=Promise.race([
    fetch(RELAY_URL,{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{if(j&&Array.isArray(j.iceServers)&&j.iceServers.length){ice=j.iceServers;iceAt=Date.now()}}),
    new Promise(r=>setTimeout(r,RELAY_WAIT))
  ]).catch(()=>{}).then(()=>{iceP=null;if(!ice)console.info('Gridpop 1v1: no relay, direct links only')});
  return iceP;
}
const peerOpts=()=>({config:{iceServers:ice||STUN}});
async function ready(){
  if(!window.crypto||!crypto.subtle){fail('Online play needs a secure page. Open the game from its https link.');return false}
  try{await Promise.all([loadPeer(),relay()]);return true}
  catch(e){fail('Online play could not load. Check your internet connection and try again.');return false}
}
function errText(err){
  if(err.type==='peer-unavailable')return 'No room with that code. Check it with your friend; a room closes when its creator leaves.';
  if(['network','server-error','socket-error','socket-closed'].includes(err.type))return 'Could not reach the matchmaking server. Try again in a moment.';
  if(err.type==='browser-incompatible')return 'This browser cannot do online play. Try Chrome, Edge, Firefox or Safari.';
  console.info('Gridpop 1v1: connection error',err.type);   // the PeerJS name for it is for us, not the player
  return 'Something went wrong with the connection. Try again.';
}
function teardown(){
  const c=conn,p=peer;conn=null;peer=null;   // cleared first, so their close events are ignored as stale
  clearTimeout(helloT);
  try{if(c)c.close()}catch(e){}
  try{if(p)p.destroy()}catch(e){}
}

/* dialog: the menu (make or join a room), a busy screen while connecting, and the waiting room */
const views={menu:$('vsMenu'),busy:$('vsBusy'),wait:$('vsWait')},seat=$('seatThem'),closeBtn=$('vsClose');
function view(v,title){for(const k in views)views[k].hidden=k!==v;views.wait.classList.remove('joined');$('vsTitle').textContent=title;closeBtn.textContent='Cancel'}
// a room code as a row of letter blocks, each its own colour
function tiles(el,code){el.replaceChildren(...[...code].map((ch,k)=>{const s=document.createElement('span');s.textContent=ch;s.style.setProperty('--c',G.COLS[(k*2+1)%G.COLS.length]);s.style.setProperty('--k',k);return s}))}
// a dead end: back to the menu with the reason, any code still in the box, so trying again is one tap
function fail(msg){view('menu','Play a friend');say(msg);$('create').focus()}
function openDlg(){
  dlg.hidden=false;app.inert=true;
  view('menu','Play a friend');say('');
  $('create').focus();
}
function closeDlg(){dlg.hidden=true;app.inert=false}
// before a friend is in this only closes the dialog; once they are (the match is starting) it leaves the match
function cancelDlg(){if(phase!=='idle'){left(true);return}op++;closeDlg();teardown()}

async function create(tries=0){
  const my=++op;
  view('busy','Opening a room');$('busyCode').hidden=true;closeBtn.focus();
  if(!tries)say('');           // a retry keeps its "Retrying…" line
  if(!await ready()||my!==op)return;
  teardown();host=true;
  const code=newCode();
  const p=peer=new Peer(PRE+code,peerOpts());
  let shown=false,rec=0;
  p.on('open',()=>{           // also fires again after a successful reconnect
    if(p!==peer)return;
    rec=0;
    if(phase!=='idle')return;  // reconnected mid-match: the waiting room is long gone
    view('wait','Your room');seat.classList.remove('in');
    say('Waiting for your friend to join…');
    if(!shown){shown=true;tiles($('roomCode'),code);($('shareLink').hidden?$('copyLink'):$('shareLink')).focus()}
  });
  p.on('connection',c=>{
    if(p!==peer)return;
    if(conn&&conn.open){c.close();return}   // one friend per room
    if(conn)try{conn.close()}catch(e){}      // replace an attempt that never opened
    conn=c;wire(c);
  });
  setTimeout(()=>{
    if(my!==op||p!==peer||shown)return;
    if(tries<RETRIES){say('The matchmaking server did not answer. Retrying…');create(tries+1)}
    else fail(errText({type:'network'}));
  },OPEN_TIMEOUT);
  // the matchmaking link can drop while waiting; reconnect so the code keeps working
  p.on('disconnected',()=>{if(p===peer&&!p.destroyed)try{p.reconnect()}catch(e){}});
  p.on('error',err=>{
    if(p!==peer)return;
    // a fresh room may pick a taken code and try another, but never once the code was shared: that link would die
    if(err.type==='unavailable-id'&&!shown&&tries<3){create(tries+1);return}
    if(phase!=='idle')return;              // a match connection does not need the matchmaking server
    if(serverTrouble(err)){
      if(!shown&&tries<RETRIES){say('The matchmaking server did not answer. Retrying…');setTimeout(()=>{if(my===op)create(tries+1)},1000*(tries+1));return}
      if(shown&&rec<3){
        rec++;say('Lost the matchmaking server. Reconnecting so your code keeps working…');
        setTimeout(()=>{if(p===peer&&!p.destroyed&&p.disconnected)try{p.reconnect()}catch(e){}},1000*rec);
        return;
      }
    }
    fail(errText(err));
  });
}
/* the free PeerJS server sometimes drops a browser; these errors are worth a retry */
const serverTrouble=err=>['network','server-error','socket-error','socket-closed'].includes(err.type);
async function join(raw){
  const code=codeOf(raw);
  if(code.length!==5){say('Room codes are 5 letters and numbers.');return}
  const my=++op;
  view('busy','Joining room');tiles($('busyCode'),code);$('busyCode').hidden=false;closeBtn.focus();
  say('Looking for the room…');
  if(!await ready()||my!==op)return;
  host=false;
  joinTry(code,my,1,Date.now()+ROOM_WAIT);
}
function joinTry(code,my,n,until){
  if(my!==op)return;
  teardown();
  const p=peer=new Peer(peerOpts());
  let failed=false,opened=false,knock=0;
  const retry=why=>{
    failed=true;
    if(n<=RETRIES){say(why+' Retrying ('+n+' of '+RETRIES+')…');setTimeout(()=>joinTry(code,my,n+1,until),1000*n);return true}
    return false;
  };
  const dial=()=>{
    if(my!==op||p!==peer||failed||p.destroyed)return;
    const old=conn,k=++knock,c=p.connect(PRE+code,{reliable:true});
    if(!c)return;                                // the peer lost the server; its error event handles that
    conn=c;wire(c);                              // replaced before the old one closes, so its close is ignored as stale
    if(old)try{old.close()}catch(e){}
    setTimeout(()=>{
      // only if nothing more specific has been said about this attempt
      if(my!==op||p!==peer||failed||k!==knock||(conn&&conn.open))return;
      // No answer and no "no room" either: the server may still list a room whose page is paused, and the
      // request went to a page that cannot answer. Knock again, so it gets through once the friend is back.
      if(Date.now()<until){say('Still trying to reach your friend… Their game needs to be open: if they left it to send you the link, they need to switch back to it.');dial();return}
      fail('Could not connect to your friend. One of your networks may be blocking games like this (common on school or office wifi); try mobile data or another network.');
    },JOIN_TIMEOUT);
  };
  setTimeout(()=>{
    if(my!==op||p!==peer||opened||failed)return;
    if(!retry('The matchmaking server did not answer.'))fail(errText({type:'network'}));
  },OPEN_TIMEOUT);
  p.on('open',()=>{
    if(p!==peer)return;
    opened=true;
    dial();
  });
  p.on('error',err=>{
    if(p!==peer||failed||(conn&&conn.open))return;
    // The room is not on the server. Usually the friend who made it left the game to send the link and their
    // browser paused it; the room comes back when they return, so keep knocking for a while instead of giving up.
    if(err.type==='peer-unavailable'&&Date.now()<until){
      knock++;
      say('Room '+code+' is not open right now. Waiting for it… If your friend left the game to send you the link, they need to switch back to it.');
      setTimeout(dial,KNOCK);
      return;
    }
    if(serverTrouble(err)&&retry('The matchmaking server dropped the connection.'))return;
    failed=true;
    fail(errText(err));
  });
}
function wire(c){
  c.on('open',()=>{
    if(c!==conn)return;
    send({t:'hello',v:PROTO});
    helloT=setTimeout(()=>{if(c===conn&&phase==='idle')say('Could not start the match. Ask your friend to refresh the page, then try again.')},HELLO_TIMEOUT);
  });
  c.on('data',m=>{if(c===conn)Promise.resolve(onData(m)).catch(()=>{})});
  // A room that is still waiting outlives a friend's failed attempt (their network blocked the direct link, or
  // they gave up): closing it would kill the code they are about to retry from another network.
  const gone=()=>{
    if(c!==conn)return;
    if(host&&phase==='idle'&&peer&&!peer.destroyed){conn=null;clearTimeout(helloT);seat.classList.remove('in');say('Waiting for your friend to join…');return}
    left(false);
  };
  c.on('close',gone);c.on('error',gone);
}

/* messages from the friend: untrusted, every field is checked */
async function onData(m){
  if(!m||typeof m!=='object')return;
  switch(m.t){
    case 'hello':
      if(phase!=='idle')return;
      clearTimeout(helloT);
      if(m.v!==PROTO){teardown();fail('You and your friend have different versions of Gridpop. Both refresh the page, then try again.');return}
      phase='ready';wins={me:0,them:0};
      // the friend is in: the host sees their seat fill, and the dialog stays up until the countdown (begin)
      if(host){view('wait','Friend joined!');views.wait.classList.add('joined');seat.classList.add('in')}else view('busy','Joined!');
      say('Starting the match…');closeBtn.textContent='Leave';
      if(host)newRound();
      // the guest waits for the host's commit; a host whose game hangs here must not leave it on "Joined!" forever
      else{clearTimeout(seedT);seedT=setTimeout(()=>{if(phase==='ready')abort('Your friend’s game never started the round.')},SECRET_WAIT)}
      return;
    case 'commit':     // guest: the host has locked in its secret; answer with ours
      if(host||(phase!=='ready'&&phase!=='results')||!Number.isInteger(m.n)||m.n<=round||!isHash(m.h))return;
      round=m.n;commitH=m.h;phase='seed';
      secret=newSecret();
      send({t:'secret',n:round,s:secret});
      clearTimeout(seedT);
      // the host now knows the seed; a host that waits before revealing could be studying the blocks
      seedT=setTimeout(()=>{if(phase==='seed'&&round===m.n)abort('Round cancelled: your friend’s game took too long to start it, which could let it study the blocks first.')},REVEAL_WAIT);
      return;
    case 'secret': {   // host: both secrets known, reveal ours and start
      if(!host||phase!=='seed'||m.n!==round||!isSecret(m.s))return;
      const n=round,seed=await seedOf(secret,m.s,n);
      if(phase!=='seed'||round!==n||!conn)return;
      send({t:'reveal',n,s:secret});
      begin(seed);
      return;
    }
    case 'reveal': {   // guest: the host's secret must match what it committed to
      if(host||phase!=='seed'||m.n!==round||!isSecret(m.s))return;
      const n=round;
      if(await sha(m.s)!==commitH){abort('Round cancelled: your friend’s game changed its seed after committing to it.');return}
      const seed=await seedOf(m.s,secret,n);
      if(phase!=='seed'||round!==n)return;
      begin(seed);
      return;
    }
    case 'mv':         // none can come before the seed is agreed: neither side knows its blocks yet
      if(m.n===round&&phase!=='seed')friendMove(m);
      return;
    case 'done':
      if(m.n!==round||m.g!==seg||(phase!=='play'&&phase!=='count')||them.done)return;
      them.claim=num(m.sc);
      themDone();
      return;
    case 'tally':      // how many of our moves the friend counted
      if(m.n!==round||m.g!==seg||phase!=='play'||them.tally!==null||!Number.isInteger(m.k)||m.k<0)return;
      them.tally=Math.min(m.k,sent);
      checkEnd();
      return;
    case 'again':
      if(host&&phase==='results')newRound();
      return;
    case 'bye':
      left(false);
  }
}

/* rounds */
async function newRound(){
  if(!host||!conn||(phase!=='ready'&&phase!=='results'))return;
  phase='seed';
  const n=round+1;
  secret=newSecret();
  const h=await sha(secret);
  if(phase!=='seed'||!conn)return;
  round=n;
  send({t:'commit',n,h});
  clearTimeout(seedT);
  seedT=setTimeout(()=>{if(phase==='seed'&&round===n)abort('Round cancelled: your friend’s game stopped answering.')},SECRET_WAIT);
}
function begin(seed){
  const g=++gen;
  phase='count';
  closeDlg();                        // the first round: the lobby gives way to the countdown
  clearInterval(clock);clearTimeout(grace);clearTimeout(seedT);clearTimeout(tallyT);
  me={done:false};them={done:false,bad:0,late:0,claim:null,tally:null};seg=0;
  opp=G.engine.newVs(seed);oppK=0;sent=0;
  oppSnaps=[];myHist=[0];myT=[];told=false;waited=false;kept=[];
  goAt=Date.now()+COUNT_MS;ends=goAt+ROUND*1000;
  bar.hidden=false;resEl.hidden=true;
  themEl.textContent='0';clockEl.textContent=fmt(ROUND);clockEl.classList.remove('low');
  rematchBtn.disabled=false;rematchBtn.textContent='Rematch';
  drawMini(null);countEl.classList.remove('word');
  G.startVs(seed);
  mySnaps=[G.snap()];
  hint.textContent='You both get the same blocks. Highest score after '+fmt(ROUND)+' wins; a neck-and-neck finish goes to overtime.';
  let n=3;
  const step=()=>{
    if(g!==gen)return;
    if(n>0){countEl.hidden=false;countEl.textContent=n;G.pulse(countEl);n--;setTimeout(step,700);return}
    countEl.textContent='Go!';G.pulse(countEl);
    setTimeout(()=>{if(g===gen)countEl.hidden=true},500);
    phase='play';
    G.unlock();
    clock=setInterval(()=>tickClock(g),250);
  };
  step();
}
/* replay one of the friend's moves; whatever our engine says is their real score */
function friendMove(m){
  if(!opp||them.bad)return;
  const now=Date.now();
  if(m.g!==seg){if(m.g<seg)them.late++;return}   // from a period that is over (or one we are not in)
  if(now>ends+LATE){them.late++;return}
  if(them.done)return;
  const set=opp.n;                   // the set this move came from
  if(m.k!==oppK||now<goAt-EARLY||!G.engine.apply(opp,m.i,m.r,m.c)){them.bad++;return}
  oppK++;
  oppSnaps.push({n:set,b:opp.b.slice()});
  themEl.textContent=opp.sc;drawThem();
  if(opp.over)themDone();
}
/* the friend's board as of their last move from a set we have been dealt too; all of it once we are done */
function drawThem(){
  if(!opp)return;
  const upTo=me.done?Infinity:G.sets();
  let b=null;
  for(let j=oppSnaps.length-1;j>=0;j--)if(oppSnaps[j].n<=upTo){b=oppSnaps[j].b;break}
  drawMini(b);
}
function themDone(){
  if(them.done)return;
  them.done=true;
  if(!me.done&&phase==='play')hint.textContent='Your friend finished with '+opp.sc+'. Keep going!';
  checkEnd();
}
function tickClock(g){
  if(g!==gen)return;
  const left=Math.min(seg?OT:ROUND,Math.max(0,Math.ceil((ends-Date.now())/1000)));
  if(clockEl.textContent!==fmt(left))clockEl.textContent=fmt(left);
  clockEl.classList.toggle('low',left<=10);
  if(left>0)return;
  clearInterval(clock);
  finishMe('Time is up.');
  // stop waiting once no more of the friend's moves can count
  grace=setTimeout(()=>{if(g===gen&&phase==='play'&&!them.done){them.done=true;checkEnd()}},LATE+500);
}
function finishMe(why){
  if(phase!=='play'||me.done)return;
  me.done=true;
  G.lock();
  drawThem();                        // nothing left to gain from it: show all of the friend's board
  send({t:'done',n:round,g:seg,sc:G.score()});
  if(!them.done)hint.textContent=why+' Your friend is still playing…';
  checkEnd();
}
function checkEnd(){
  if(phase!=='play'||!me.done||!them.done)return;
  if(!told){
    // tell the friend which of their moves we counted, and wait (briefly) to hear the same about ours
    told=true;
    send({t:'tally',n:round,g:seg,k:oppK});
    const g=gen,s=seg;
    tallyT=setTimeout(()=>{if(g===gen&&s===seg&&phase==='play'){waited=true;checkEnd()}},TALLY_WAIT);
  }
  if(them.tally===null&&!waited){hint.textContent='Adding up the scores…';return}
  const notes=[],theirs=opp.sc,k=them.tally;
  let mine=G.score(),cut=false;
  if(k!==null&&k<sent){
    const n=sent-k;
    // our moves reach the friend in order, so lag can only drop our last ones, sent near the end of the round
    if(myT[k]>=ends-DISPUTE){
      mine=myHist[k];cut=true;
      notes.push(n===1?'Your last move reached your friend after their time ran out (a slow connection), so neither screen counts it.'
        :'Your last '+n+' moves reached your friend after their time ran out (a slow connection), so neither screen counts them.');
    }else notes.push('Your friend’s game says it did not count '+n+' of your moves. A slow connection does not explain that, so this screen still counts them.');
  }
  // Both screens now hold the same two scores (moves that arrived late count on neither), so they
  // decide alike. Late or illegal moves, or a missing count, must not cancel overtime: a leader
  // could send one on purpose to dodge it. Overtime only while both players can still move.
  if(them.bad)notes.push('Your friend’s game sent a move that breaks the rules, so it and their later moves were not counted.');
  if(them.late)notes.push(them.late===1?'1 move from your friend arrived after time ran out and was not counted.':them.late+' moves from your friend arrived after time ran out and were not counted.');
  if(them.claim!==null&&them.claim!==theirs&&!them.late)notes.push('Your friend’s game claimed '+them.claim+' points; their counted moves add up to '+theirs+'.');
  if(cut){G.restore(mySnaps[k]);sent=k;myHist.length=k+1;myT.length=k;mySnaps.length=k+1}
  if(seg<MAX_OT&&!G.stuck()&&!opp.over&&Math.abs(mine-theirs)<=CLOSE*Math.max(mine,theirs)){kept.push(...notes);overtime();return}
  phase='results';
  clearInterval(clock);clearTimeout(grace);clearTimeout(tallyT);
  if(mine>theirs)wins.me++;else if(mine<theirs)wins.them++;
  const ot=seg?' in overtime':'';
  $('vsRes').textContent=mine>theirs?'You win'+ot+'!':mine<theirs?'Your friend wins'+ot:'It’s a draw';
  $('vsMe').textContent=mine;$('vsThem').textContent=theirs;
  $('vsMe').parentNode.parentNode.style.setProperty('--len',Math.max(4,String(mine).length,String(theirs).length));   // long scores shrink to fit
  $('vsSeries').textContent='Rounds won: you '+wins.me+', friend '+wins.them;
  const all=[...new Set([...kept,...notes])];        // a rule break carries into overtime: say it once
  // why a move was not counted stays out of sight: the players see only the result
  resEl.dataset.why=all.join(' ');if(all.length)console.info('Gridpop 1v1:',all.join(' '));
  resEl.hidden=false;
  hint.textContent=HINT;
  rematchBtn.focus();
}
/* Both games reach the same decision within a network delay of each other, and each runs the
   overtime on its own clock, like the round itself (EARLY and LATE cover the difference). */
function overtime(){
  seg++;
  const g=gen,s=seg;
  clearInterval(clock);clearTimeout(grace);clearTimeout(tallyT);
  me={done:false};them={done:false,bad:them.bad,late:0,claim:null,tally:null};   // a friend who broke the rules stays frozen
  told=false;waited=false;
  goAt=Date.now()+OT_COUNT;ends=goAt+OT*1000;
  clockEl.textContent=fmt(OT);clockEl.classList.remove('low');
  drawThem();
  hint.textContent=(seg===1?'Overtime! ':'Overtime again! ')+'Too close to call, so you both play '+OT+' more seconds'+(seg===MAX_OT?', the last.':'.');
  countEl.hidden=false;countEl.classList.add('word');countEl.textContent='Overtime';G.pulse(countEl);
  setTimeout(()=>{
    if(g!==gen||s!==seg)return;
    countEl.classList.remove('word');countEl.textContent='Go!';G.pulse(countEl);
    setTimeout(()=>{if(g===gen&&s===seg)countEl.hidden=true},500);
    if(!me.done)G.unlock();
  },OT_COUNT);
  clock=setInterval(()=>tickClock(g),250);
}
function rematch(){
  if(phase!=='results')return;
  if(host)newRound();
  else{send({t:'again'});rematchBtn.disabled=true;rematchBtn.textContent='Waiting…'}
}
function left(byMe,why){
  const was=phase!=='idle',lobby=!dlg.hidden;   // the lobby is still up: the match never started
  if(byMe)send({t:'bye'});
  op++;gen++;phase='idle';round=0;opp=null;
  clearInterval(clock);clearTimeout(grace);clearTimeout(seedT);clearTimeout(tallyT);
  teardown();
  bar.hidden=true;resEl.hidden=true;countEl.hidden=true;countEl.classList.remove('word');
  G.endVs();
  // a match that never started says why in the lobby, back on the menu so trying again is one tap; one that
  // did says it under the board. Leaving on purpose just closes the lobby.
  if(lobby&&(why||!byMe)){hint.textContent=HINT;fail(why?'Your friend’s game stopped responding, so the match could not start. Try again.':'Your friend left or lost their connection before the match started. Try again.')}
  else{hint.textContent=why||(!byMe&&was?'Your friend left the match.':HINT);closeDlg()}
}
// a round the friend's game broke ends with a plain message; the reason goes to the console
function abort(why){
  hint.dataset.why=why;console.info('Gridpop 1v1:',why);
  left(true,'The match ended because your friend’s game stopped responding. Start a new match to keep playing.');
}

G.hooks.onMove=({i,r,c})=>{
  if(phase!=='play')return;
  send({t:'mv',n:round,g:seg,k:sent++,i,r,c});
  myHist.push(G.score());myT.push(Date.now());mySnaps.push(G.snap());
  drawThem();                        // finishing a set of ours may let us see more of the friend's board
};
G.hooks.onOut=()=>finishMe('Out of moves.');

/* buttons */
// opening a room while a match is starting would strand that match (the lobby covers the button then; this makes sure)
$('vsBtn').addEventListener('click',()=>{if(phase!=='idle')return;openDlg();loadPeer().catch(()=>{});relay()});  // start fetching the library and relay while they choose
$('vsClose').addEventListener('click',cancelDlg);
$('create').addEventListener('click',()=>create());
// a whole invite link pasted into the code box becomes its code (the box has no length limit: one would cut a link to "https")
$('joinCode').addEventListener('input',e=>{const v=e.target.value;if(v.includes('#'))e.target.value=codeOf(v)});
$('joinForm').addEventListener('submit',e=>{e.preventDefault();join($('joinCode').value)});
const inviteLink=()=>location.href.split('#')[0]+'#'+$('roomCode').textContent;
// phones get their share sheet (straight into a chat app), with Copy beside it; computers just copy
if(navigator.share&&matchMedia('(pointer:coarse)').matches)$('shareLink').hidden=false;else $('copyLink').classList.add('go');
$('shareLink').addEventListener('click',()=>{
  navigator.share({title:'Gridpop',text:'Play me at Gridpop: same blocks for both, higher score wins!',url:inviteLink()})
    .then(()=>say('Sent! Stay on this page: the game starts when your friend joins.'),e=>{if(e&&e.name!=='AbortError')$('copyLink').click()});
});
$('copyLink').addEventListener('click',()=>{
  const link=inviteLink();
  const fallback=()=>say('Copy this link: '+link);
  try{navigator.clipboard.writeText(link).then(()=>say('Invite link copied. Send it to your friend, then come back here.'),fallback)}catch(e){fallback()}
});
rematchBtn.addEventListener('click',rematch);
$('leave').addEventListener('click',()=>left(true));
$('leave2').addEventListener('click',()=>left(true));
dlg.addEventListener('keydown',e=>{if(e.key==='Escape')cancelDlg()});
window.addEventListener('pagehide',()=>send({t:'bye'}));
// A host who switched apps to send the link comes back to a paused page whose room may have dropped off the
// matchmaking server: put it back at once, under the same code, rather than wait for a retry timer.
document.addEventListener('visibilitychange',()=>{
  const p=peer;
  if(document.hidden||!p||!host||phase!=='idle'||p.destroyed||!p.disconnected)return;
  try{p.reconnect()}catch(e){}
});

/* opened from an invite link like …/#K7Q2M, also when pasted into a tab that already has the game
   (only the hash changes, so the page does not reload); punctuation picked up from a chat is ignored */
function fromLink(){
  const h=location.hash?codeOf(location.hash):'';
  if(h.length!==5)return;
  try{history.replaceState(null,'',location.href.split('#')[0])}catch(e){}
  if(phase!=='idle')return;              // mid-match: do not drop the friend being played
  openDlg();$('joinCode').value=h;join(h);
}
fromLink();
window.addEventListener('hashchange',fromLink);
}
