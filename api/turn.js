/* Relay passwords for 1v1, served by Vercel at /api/turn.
   Two phones often cannot link directly (mobile data, many home routers), and WebRTC then needs a
   relay (TURN). The relay PeerJS ships with was shut down, so the game uses Cloudflare's. Its key
   must stay secret, so it lives here in Vercel's environment (CF_TURN_KEY_ID, CF_TURN_KEY_SECRET)
   and players get passwords that expire after TTL. Without the key this answers 503 and the game
   carries on with direct links only. */
const TTL=86400;   // seconds; a fresh page asks again, and versus.js re-asks after RELAY_KEEP
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type','application/json');
  const id=process.env.CF_TURN_KEY_ID,secret=process.env.CF_TURN_KEY_SECRET;
  if(!id||!secret){res.statusCode=503;return res.end('{}')}
  try{
    const r=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+encodeURIComponent(id.trim())+'/credentials/generate-ice-servers',
      {method:'POST',headers:{Authorization:'Bearer '+secret.trim(),'Content-Type':'application/json'},body:JSON.stringify({ttl:TTL}),signal:AbortSignal.timeout(5000)});
    if(!r.ok)throw new Error('Cloudflare answered '+r.status);
    const{iceServers}=await r.json();
    if(!Array.isArray(iceServers)||!iceServers.length)throw new Error('Cloudflare sent no servers');
    res.end(JSON.stringify({iceServers}));
  // the reason (never a secret) goes in the reply too, so a broken setup can be diagnosed without the Vercel logs
  }catch(e){
    // TEMPORARY: length and an 8-character fingerprint of each value, to find a mis-pasted one; safe to show, removed once fixed
    const fp=v=>v.length+':'+require('crypto').createHash('sha256').update(v.trim()).digest('hex').slice(0,8);
    console.error('turn:',e.message);res.statusCode=502;res.end(JSON.stringify({why:e.message,node:process.version,id:fp(id),secret:fp(secret)}))}
};
