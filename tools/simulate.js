// Piece-generator balance simulation. Run from the repo root:  node tools/simulate.js [games]
//
// Two bots play seeded games with 1v1 rules (the generator never sees the board, no re-deals):
//   greedy  places the best-looking block each turn: a stand-in for a decent player
//   casual  places the best-looking block for this turn only, no look-ahead: a casual player
//   random  places a random legal block: a stand-in for no skill at all
// A 3-minute round is roughly 20–30 sets at 2–3 s a block, so every game is cut at SETS sets.
// Reported per generator setting:
//   survive  share of games still alive after SETS sets   (want high for greedy: rounds rarely end by luck)
//   dead     share of dealt sets where no block fits at all (pure bad luck)
//   skill    greedy mean score / casual mean score          (want high: better play is rewarded)
//   luck     greedy score spread, coefficient of variation  (want low)
//   wins     greedy vs casual on the same blocks, share of games greedy wins (want high: the better player wins)
const E=require('../engine.js');
const{N,S,fits,applyMove,newVs,FAM,FAMS,GEN}=E;
const{ranked}=require('./bot.js');
const SETS=30,GAMES=Number(process.argv[2])||400;
const FROM=Number((process.argv.find(a=>a.startsWith('--from='))||'--from=1').slice(7));   // first seed number, to check results on fresh games
const famOf=[];for(const f of FAMS)for(const id of FAM[f])famOf[id]=f;

/* the shared bot (tools/bot.js) without its mistakes: greedy thinks one block ahead, casual does not */
const best=(s,look)=>{const o=ranked(s,look)[0];return[o.i,o.r,o.c]};
const greedy=s=>best(s,1),casual=s=>best(s,0);
function randomBot(s,rng){
  const all=[];
  for(let i=0;i<3;i++){const p=s.t[i];if(!p)continue;const sh=S[p.s];
    for(let r=0;r<N;r++)for(let c=0;c<N;c++)if(fits(s.b,sh,r,c))all.push([i,r,c])}
  return all[Math.floor(rng()*all.length)];
}
function play(seed,cfg,bot,tally){
  const s=newVs(seed,cfg),rng=E.seeded(seed^0x5bd1e995);
  let deals=1,dead=0;
  const count=()=>{for(const p of s.t)if(p)tally[famOf[p.s]]=(tally[famOf[p.s]]||0)+1};
  count();
  while(!s.over&&s.n<=SETS){
    const n0=s.n,mv=bot==='greedy'?greedy(s):bot==='casual'?casual(s):randomBot(s,rng);
    applyMove(s,mv[0],mv[1],mv[2],cfg);
    if(s.n!==n0){deals++;count();if(s.over)dead++}
  }
  return{score:s.sc,alive:!s.over,deals,dead};
}
function measure(cfg){
  const tally={},g=[],cs=[],rnd=[];let gAlive=0,cAlive=0,rAlive=0,deals=0,dead=0;
  for(let k=FROM;k<FROM+GAMES;k++){
    const a=play(k*2654435761>>>0,cfg,'greedy',tally);g.push(a.score);gAlive+=a.alive;deals+=a.deals;dead+=a.dead;
    const c=play(k*2654435761>>>0,cfg,'casual',{});cs.push(c.score);cAlive+=c.alive;
    const b=play(k*2654435761>>>0,cfg,'random',{});rnd.push(b.score);rAlive+=b.alive;
  }
  const mean=a=>a.reduce((x,y)=>x+y,0)/a.length,sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)))};
  let w=0;for(let k=0;k<g.length;k++)w+=g[k]>cs[k]?1:g[k]===cs[k]?0.5:0;
  const total=Object.values(tally).reduce((x,y)=>x+y,0);
  return{survive:gAlive/GAMES,cSurvive:cAlive/GAMES,rSurvive:rAlive/GAMES,dead:dead/deals,gMean:mean(g),cMean:mean(cs),rMean:mean(rnd),skill:mean(g)/mean(cs),luck:sd(g)/mean(g),wins:w/GAMES,
    share:Object.fromEntries(FAMS.map(f=>[f,(tally[f]||0)/total]))};
}

/* candidate generators */
const flat=w=>({early:w,late:w,ramp:1,maxHeavy:3,maxAwk:3});
const even=Object.fromEntries(FAMS.map(f=>[f,2]));
// designed deck at the start of a round: friendly small and straight pieces, few awkward ones
const EARLY={dot:1,l2:2,l3:3,l4:2,l5:1,o2:3,o3:1,r23:2,v3:3,L4:3,T:2,SZ:1,V5:1};
// direction the deck moves toward as the round goes on: fewer fillers, more bulky and awkward pieces
const HARDER={dot:-1,l2:-1,l3:-1,l4:0,l5:+1,o2:-1,o3:+1,r23:0,v3:-1,L4:0,T:+1,SZ:+1,V5:+1};
const ramped=(d,ramp=20)=>({early:EARLY,late:Object.fromEntries(FAMS.map(f=>[f,Math.max(0,EARLY[f]+d*HARDER[f])])),ramp,maxHeavy:1,maxAwk:2});
// the current mix, as family weights: one per rotation of each shape
const UNI=Object.fromEntries(FAMS.map(f=>[f,FAM[f].length]));
const uni=(o)=>({early:UNI,late:UNI,ramp:1,maxHeavy:3,maxAwk:3,size:37,...o});
const candidates=[
  ['before: each block rolled independently',{uniform:true}],
  ['shipped: engine.js GEN',GEN],
  ['rejected: friendly designed deck',{...ramped(0),late:EARLY}],
  ['rejected: designed + ramp ×2, 1 awkward',{...ramped(2,30),maxAwk:1}],
  ['rejected: current mix, max 1 heavy',uni({maxHeavy:1})]
];
const pct=x=>(100*x).toFixed(1).padStart(5)+'%';
console.log(`${GAMES} seeded games (seeds ${FROM}–${FROM+GAMES-1}) per bot per setting, cut at ${SETS} sets\n`);
console.log(''.padEnd(38)+'survive to 30 sets       mean score');
console.log('setting'.padEnd(38)+'greedy  casual  random  dead   greedy  casual  skill  luck   wins');
const results=[];
for(const[name,cfg]of candidates){
  const m=measure(cfg);results.push([name,cfg,m]);
  console.log(name.padEnd(38)+pct(m.survive)+'  '+pct(m.cSurvive)+'  '+pct(m.rSurvive)+' '+pct(m.dead)+' '+m.gMean.toFixed(0).padStart(7)+' '+m.cMean.toFixed(0).padStart(7)+'  '+m.skill.toFixed(2).padStart(5)+'  '+m.luck.toFixed(2)+'  '+pct(m.wins));
}
const show=process.argv.includes('--shares');
if(show)for(const[name,,m]of results)console.log('\n'+name+'\n  '+FAMS.map(f=>f+' '+(100*m.share[f]).toFixed(1)+'%').join('  '));
