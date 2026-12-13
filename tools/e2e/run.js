// End-to-end test: two players in one headless browser play a real 1v1 match over the
// PeerJS cloud, including rounds where one side cheats. Needs Node and Edge or Chrome.
//
//   node tools/e2e/run.js                                     test the files in this repo
//   node tools/e2e/run.js --live=https://gridpop-five.vercel.app   test what is deployed
//   node tools/e2e/run.js --browser="C:/path/to/chrome.exe"   pick the browser (or set BROWSER)
//
// The harness page (harness.html) and the game are served from one local address so the
// harness can drive both players. With --live every game file is downloaded from the site
// as it is requested and compared with the local copy. Exits 0 when every check passes.
const http=require('http'),https=require('https'),fs=require('fs'),os=require('os'),path=require('path'),{spawn,execSync}=require('child_process');
const arg=name=>{const a=process.argv.find(x=>x.startsWith('--'+name+'='));return a?a.slice(name.length+3):null};
const root=path.resolve(__dirname,'..','..');
const harness=path.join(__dirname,'harness.html');
const live=arg('live')?arg('live').replace(/\/$/,''):null;
const TIMEOUT=240000;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};

function findBrowser(){
  const given=arg('browser')||process.env.BROWSER;
  if(given)return given;
  const pf=process.env['ProgramFiles']||'C:/Program Files',pf86=process.env['ProgramFiles(x86)']||'C:/Program Files (x86)',local=process.env.LOCALAPPDATA||'';
  const paths=[
    path.join(pf86,'Microsoft/Edge/Application/msedge.exe'),path.join(pf,'Microsoft/Edge/Application/msedge.exe'),
    path.join(pf,'Google/Chrome/Application/chrome.exe'),path.join(pf86,'Google/Chrome/Application/chrome.exe'),
    local&&path.join(local,'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium'
  ].filter(Boolean);
  for(const p of paths)if(fs.existsSync(p))return p;
  for(const name of ['google-chrome','google-chrome-stable','chromium','chromium-browser','microsoft-edge']){
    try{const p=execSync('command -v '+name,{stdio:['ignore','pipe','ignore']}).toString().trim();if(p)return p}catch(e){}
  }
  return null;
}

const seen=new Set();
function fromLive(rel,r){
  https.get(live+rel+'?nocache='+Date.now(),res=>{
    const parts=[];res.on('data',d=>parts.push(d));
    res.on('end',()=>{
      const body=Buffer.concat(parts);
      if(!seen.has(rel)){
        seen.add(rel);
        let same='no local copy';
        try{same=fs.readFileSync(path.resolve(root,'.'+rel)).equals(body)?'identical to local':'DIFFERS from local'}catch(e){}
        console.log(`LIVE ${rel}  ${res.statusCode}  ${body.length} bytes, ${same}`);
      }
      r.statusCode=res.statusCode;
      r.setHeader('Content-Type',types[path.extname(rel)]||res.headers['content-type']||'application/octet-stream');
      r.end(body);
    });
  }).on('error',e=>{console.log('LIVE ERROR '+rel+' '+e.message);r.statusCode=502;r.end()});
}

const browserPath=findBrowser();
if(!browserPath){console.error('No Edge or Chrome found. Pass --browser="path to the browser" or set BROWSER.');process.exit(2)}
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'gridpop-e2e-'));
let browser,done=false;
const streamed=new Set();

const srv=http.createServer((q,r)=>{
  if(q.url==='/__log'||q.url==='/__result'){
    let b='';q.on('data',d=>b+=d);
    q.on('end',()=>{
      r.end();
      if(q.url==='/__log'){if(!b.startsWith('.. ')){streamed.add(b);console.log(b)}return}
      const failed=!b.trim().endsWith('ALL PASSED');
      // print whatever the live stream did not already show (harness errors, the total)
      console.log('\n'+b.split('\n').filter(l=>!streamed.has(l)).join('\n'));
      finish(failed?1:0);
    });
    return;
  }
  const rel=decodeURIComponent(q.url.split('?')[0]);
  if(rel==='/__test'){fs.readFile(harness,(e,d)=>{r.setHeader('Content-Type',types['.html']);r.end(d)});return}
  if(live)return fromLive(rel,r);
  const f=path.resolve(root,'.'+rel);
  if(!f.startsWith(root+path.sep)){r.statusCode=403;return r.end()}
  fs.readFile(f,(e,d)=>{if(e){r.statusCode=404;return r.end()}r.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');r.end(d)});
}).listen(0,'127.0.0.1',()=>{
  const url='http://localhost:'+srv.address().port+'/__test';
  console.log('Game from '+(live||root));
  console.log('Browser  '+browserPath+'\n');
  browser=spawn(browserPath,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,url],{stdio:'ignore'});
  browser.on('error',e=>{console.error('Could not start the browser: '+e.message);finish(2)});
});

function finish(code){
  if(done)return;done=true;
  try{browser&&browser.kill()}catch(e){}
  srv.close();
  setTimeout(()=>{try{fs.rmSync(profile,{recursive:true,force:true})}catch(e){}process.exit(code)},500);
}
setTimeout(()=>{console.log('TIMEOUT: no result after '+TIMEOUT/1000+' s');finish(1)},TIMEOUT);
