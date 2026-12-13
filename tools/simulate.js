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
const SETS=30,GAMES=Number(process.argv[2])||400;
const FROM=Number((process.argv.find(a=>a.startsWith('--from='))||'--from=1').slice(7));   // first seed number, to check results on fresh games
const famOf=[];for(const f of FAMS)for(const id of FAM[f])famOf[id]=f;

/* score a candidate placement by the board it leaves */
const tmp=new Int8Array(N*N);
function judge(b,sh,r,c,combo){
  for(let i=0;i<N*N;i++)tmp[i]=b[i]>=0?1:0;
  for(const[y,x]of sh)tmp[(r+y)*N+c+x]=1;
  const fullR=[],fullC=[];
  for(let k=0;k<N;k++){let fr=1,fc=1;for(let j=0;j<N;j++){if(!tmp[k*N+j])fr=0;if(!tmp[j*N+k])fc=0}if(fr)fullR.push(k);if(fc)fullC.push(k)}
  for(const k of fullR)for(let j=0;j<N;j++)tmp[k*N+j]=0;
  for(const k of fullC)for(let j=0;j<N;j++)tmp[j*N+k]=0;
  const lines=fullR.length+fullC.length;
  let holes=0,trans=0;
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const v=tmp[y*N+x],L=x?tmp[y*N+x-1]:1,U=y?tmp[(y-1)*N+x]:1,R=x<N-1?tmp[y*N+x+1]:1,Dn=y<N-1?tmp[(y+1)*N+x]:1;
    if(!v&&L&&U&&R&&Dn)holes++;
    if(v!==L)trans++;if(v!==U)trans++;
    if(x===N-1&&v!==1)trans++;if(y===N-1&&v!==1)trans++;
  }
  return sh.length+10*lines*lines*(combo+1)-6*holes-0.6*trans;
}
/* every legal placement of the blocks still in hand, with its one-step value */
function options(b,t,combo){
  const out=[];
  for(let i=0;i<3;i++){const p=t[i];if(!p)continue;const sh=S[p.s];
    for(let r=0;r<N;r++)for(let c=0;c<N;c++)if(fits(b,sh,r,c))out.push({i,r,c,v:judge(b,sh,r,c,combo)})}
  return out;
}
/* board after a placement, lines cleared (the judge's scratch board holds it) */
function after(b,sh,r,c,combo){judge(b,sh,r,c,combo);return Array.from(tmp,(v,k)=>v?0:-1)}
/* greedy with a short look-ahead, like a player who thinks about the rest of the set:
   shortlist the 10 best placements, then add the best follow-up move for each, and
   heavily penalise leaving no room for a block still in hand */
function greedy(s){
  const first=options(s.b,s.t,s.combo).sort((a,b)=>b.v-a.v).slice(0,10);
  let best=-Infinity,mv=null;
  for(const o of first){
    const b2=after(s.b,S[s.t[o.i].s],o.r,o.c,s.combo),t2=s.t.map((p,k)=>k===o.i?null:p);
    let v=o.v;
    if(t2.some(p=>p)){
      const next=options(b2,t2,s.combo);
      if(!next.length)v-=1000;
      else{
        let nb=-Infinity;for(const n of next)if(n.v>nb)nb=n.v;
        v+=nb;
        for(const p of t2)if(p&&!E.anyFit(b2,S[p.s]))v-=300;
      }
    }
    if(v>best){best=v;mv=[o.i,o.r,o.c]}
  }
  return mv;
}
function casual(s){
  let best=-Infinity,mv=null;
  for(const o of options(s.b,s.t,s.combo))if(o.v>best){best=o.v;mv=[o.i,o.r,o.c]}
  return mv;
}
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
