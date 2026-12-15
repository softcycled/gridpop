// Invite-link test on the real site: two separate browser profiles (two people, nothing shared), the
// host makes a room, the guest opens the exact link the Copy button makes, and the match must start.
// Unlike run.js this needs the real domain, because the relay passwords come from its /api/turn.
//
//   node tools/e2e/link.js                                   all three checks on https://gridpopgame.vercel.app
//   node tools/e2e/link.js --url=https://… --only=relay      one check, another address
//
//   direct  the plain case
//   away    the host switches apps to send the link: its page goes offline while the friend opens it
//   relay   both players may only connect through the relay, as two phones on mobile data often must.
//           Both screens run on one computer, so without forcing this they would always link directly
//           and a dead relay would go unnoticed (it did once: the relay PeerJS ships with was shut down).
// Exits 0 only when every check passes.
const{spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
const{findBrowser,arg}=require('./browser.js');
const URL0=(arg('url')||'https://gridpopgame.vercel.app/').replace(/#.*$/,'');
const ALL=['direct','away','relay'],RUN=arg('only')?arg('only').split(','):ALL;
if(RUN.some(k=>!ALL.includes(k))){console.error('--only takes '+ALL.join(', '));process.exit(2)}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const browserPath=findBrowser();
if(!browserPath){console.error('No Edge or Chrome found. Pass --browser="path to the browser" or set BROWSER.');process.exit(2)}

/* a minimal DevTools Protocol client (Node's built-in WebSocket) */
let ws,id=0;const pend={},logs={},ctxs=[];
const cdp=(method,params={},sessionId)=>new Promise((ok,no)=>{const i=++id;pend[i]={ok,no};ws.send(JSON.stringify({id:i,method,params,sessionId}))});
async function person(name,relayOnly){
  const{browserContextId}=await cdp('Target.createBrowserContext');   // its own storage, like another device
  const{targetId}=await cdp('Target.createTarget',{url:'about:blank',browserContextId});
  const{sessionId}=await cdp('Target.attachToTarget',{targetId,flatten:true});
  logs[sessionId]=[];ctxs.push(browserContextId);
  await cdp('Runtime.enable',{},sessionId);await cdp('Page.enable',{},sessionId);await cdp('Network.enable',{},sessionId);
  // every connection may only use relay addresses, and relay errors are written down
  if(relayOnly)await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`{const O=RTCPeerConnection,P=function(c,...a){const pc=new O({...(c||{}),iceTransportPolicy:'relay'},...a);pc.addEventListener('icecandidateerror',e=>console.info('relay error',e.url,e.errorCode,e.errorText));return pc};P.prototype=O.prototype;window.RTCPeerConnection=P}`},sessionId);
  const ev=async js=>{const r=await cdp('Runtime.evaluate',{expression:js,awaitPromise:true,returnByValue:true},sessionId);if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value};
  return{name,sessionId,ev,go:url=>cdp('Page.navigate',{url},sessionId),offline:off=>cdp('Network.emulateNetworkConditions',{offline:off,latency:0,downloadThroughput:-1,uploadThroughput:-1},sessionId)};
}
async function until(f,ms){const t=Date.now();while(Date.now()-t<ms){try{const v=await f();if(v)return v}catch(e){}await wait(250)}return null}
const status=p=>p.ev("document.getElementById('vsStatus').textContent");
const inMatch=p=>p.ev("!document.getElementById('vsBar').hidden");
const hidden=h=>`Object.defineProperty(document,'hidden',{configurable:true,get:()=>${h}});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'${h?'hidden':'visible'}'});document.dispatchEvent(new Event('visibilitychange'))`;

async function check(kind){
  const t0=Date.now(),T=()=>((Date.now()-t0)/1000).toFixed(1)+' s';
  const H=await person('host',kind==='relay'),G=await person('guest',kind==='relay');
  await H.go(URL0);
  if(!await until(()=>H.ev("document.querySelectorAll('#tray .slot').length===3"),30000))return[false,'the game did not load'];
  const relayAnswer=await H.ev("fetch('api/turn',{cache:'no-store'}).then(r=>r.status).catch(e=>'unreachable')");
  await H.ev("document.getElementById('vsBtn').click();document.getElementById('create').click()");
  const code=await until(()=>H.ev("(t=>/^[A-Z0-9]{5}$/.test(t)&&t)(document.getElementById('roomCode').textContent)"),45000);
  if(!code)return[false,'no room code ('+await status(H)+')'];
  const link=await H.ev("location.href.split('#')[0]+'#'+document.getElementById('roomCode').textContent");   // as Copy makes it
  if(kind==='away'){await H.ev(hidden(true));await H.offline(true)}
  await G.go(link);
  if(kind==='away'){await wait(12000);await H.offline(false);await H.ev(hidden(false))}
  const ok=await until(async()=>await inMatch(H)&&await inMatch(G),kind==='relay'?60000:90000);
  const notes=[...logs[H.sessionId],...logs[G.sessionId]];
  const uniq=[...new Set(notes)].slice(0,6);
  return[!!ok,`${link} → ${ok?'match started after '+T():'no match after '+T()+' (guest: "'+await status(G)+'")'}; /api/turn answered ${relayAnswer}`+(uniq.length?'; console: '+uniq.join(' | '):'')];
}

const profile=fs.mkdtempSync(path.join(os.tmpdir(),'gridpop-link-'));
const browser=spawn(browserPath,['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
browser.stderr.on('data',d=>{
  const m=String(d).match(/ws:\/\/\S+/);if(!m||ws)return;
  ws=new WebSocket(m[0]);
  ws.onmessage=e=>{
    const x=JSON.parse(e.data);
    if(x.id&&pend[x.id]){x.error?pend[x.id].no(new Error(x.error.message)):pend[x.id].ok(x.result);delete pend[x.id];return}
    if(x.method==='Runtime.consoleAPICalled'&&logs[x.sessionId])logs[x.sessionId].push(x.params.args.map(a=>a.value??a.description).join(' '));
  };
  ws.onopen=async()=>{
    console.log('Site     '+URL0+'\nBrowser  '+browserPath+'\n');
    let fails=0;
    for(const kind of RUN){
      let r;try{r=await check(kind)}catch(e){r=[false,'harness error: '+e.message]}
      // close both people before the next check, so a finished match cannot use the line it tests
      for(const c of ctxs.splice(0))await cdp('Target.disposeBrowserContext',{browserContextId:c}).catch(()=>{});
      if(!r[0])fails++;
      console.log((r[0]?'PASS ':'FAIL ')+kind+': '+r[1]);
    }
    console.log('\n'+(fails?fails+' FAILED':'ALL PASSED'));
    finish(fails?1:0);
  };
});
function finish(code){try{browser.kill()}catch(e){}setTimeout(()=>{try{fs.rmSync(profile,{recursive:true,force:true})}catch(e){}process.exit(code)},500)}
setTimeout(()=>{console.log('TIMEOUT');finish(1)},300000);
