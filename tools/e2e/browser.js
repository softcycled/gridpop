// Finds Edge or Chrome for the browser tests (run.js, link.js): --browser="path", the BROWSER
// environment variable, or the usual install places on Windows, macOS and Linux.
const fs=require('fs'),path=require('path'),{execSync}=require('child_process');
const arg=name=>{const a=process.argv.find(x=>x.startsWith('--'+name+'='));return a?a.slice(name.length+3):null};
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
module.exports={findBrowser,arg};
