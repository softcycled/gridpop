// Competitive integrity check: does the better player win? Bots of different skill play 1v1
// rounds on the same blocks under the real round rules (2:30, overtime within 10% while both
// can still move, at most 2 x 30 s), as versus.js plays them.
// Run from the repo root:  node tools/simulate-skill.js [seeds]   (uses every CPU core)
// Skill has two parts: decisions (how often a player takes a worse spot, and whether they think
// one block ahead) and speed (seconds per block). Each part is also tested on its own.
const{Worker,isMainThread,parentPort,workerData}=require('worker_threads');
const os=require('os');
const E=require('../engine.js');
const{N,S,fits,anyFit,applyMove,newVs,seeded}=E;

const ROUND=150,OT=30,MAX_OT=2,CLOSE=0.1,LIMIT=ROUND+OT*MAX_OT;

// skill ladder, best first; eps = share of moves that are not the bot's best, spd = seconds per block
const LADDER={
  pro:     {eps:0.05,spd:1.8,look:1},
  strong:  {eps:0.10,spd:2.1,look:1},
  good:    {eps:0.20,spd:2.4,look:1},
  average: {eps:0.30,spd:2.8,look:1},
  casual:  {eps:0.45,spd:3.3,look:0},
  beginner:{eps:0.60,spd:4.0,look:0},
};
// one part of skill at a time
const SPEED={'fast 1.8s':{eps:0.2,spd:1.8,look:1},'mid 2.4s':{eps:0.2,spd:2.4,look:1},'slow 3.0s':{eps:0.2,spd:3.0,look:1}};
const MIND={'sharp 5%':{eps:0.05,spd:2.4,look:1},'ok 20%':{eps:0.2,spd:2.4,look:1},'sloppy 45%':{eps:0.45,spd:2.4,look:1}};
const PROFILES={...LADDER,...SPEED,...MIND};

// ---- the bot (same evaluation as tools/simulate-rounds.js) ----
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
function options(b,t,combo){
  const out=[];
  for(let i=0;i<3;i++){const p=t[i];if(!p)continue;const sh=S[p.s];
    for(let r=0;r<N;r++)for(let c=0;c<N;c++)if(fits(b,sh,r,c))out.push({i,r,c,v:judge(b,sh,r,c,combo)})}
  return out;
}
function after(b,sh,r,c,combo){judge(b,sh,r,c,combo);return Array.from(tmp,v=>v?0:-1)}
function ranked(s,look){
  const first=options(s.b,s.t,s.combo).sort((a,b)=>b.v-a.v).slice(0,10);
  if(!look)return first;
  for(const o of first){
    const b2=after(s.b,S[s.t[o.i].s],o.r,o.c,s.combo),t2=s.t.map((p,k)=>k===o.i?null:p);
    let v=o.v;
    if(t2.some(p=>p)){
      const next=options(b2,t2,s.combo);
      if(!next.length)v-=1000;
      else{let nb=-Infinity;for(const n of next)if(n.v>nb)nb=n.v;v+=nb;for(const p of t2)if(p&&!anyFit(b2,S[p.s]))v-=300}
    }
    o.total=v;
  }
  return first.sort((a,b)=>b.total-a.total);
}
const gauss=rng=>{let u=0,v=0;while(!u)u=rng();while(!v)v=rng();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};
// one player's round: score over time on these blocks
function trace(seed,who,pseed){
  const s=newVs(seed),rng=seeded(pseed);
  let t=0;const pts=[[0,0]];
  while(!s.over&&t<LIMIT){
    const list=ranked(s,who.look);
    const pick=rng()<who.eps?list[Math.min(list.length-1,1+Math.floor(rng()*4))]:list[0];
    t+=who.spd*Math.exp(0.35*gauss(rng));
    applyMove(s,pick.i,pick.r,pick.c);
    pts.push([t,s.sc]);
  }
  return{pts,overAt:s.over?t:Infinity};
}

if(!isMainThread){
  // each worker plays its share of seeds, for every profile, twice (two independent players)
  const out={};
  for(const seed of workerData.seeds){
    out[seed]={};
    for(const[name,who]of Object.entries(PROFILES))
      out[seed][name]=[trace(seed,who,seed^0x1234567^hash(name)),trace(seed,who,seed^0x7654321^hash(name))];
  }
  parentPort.postMessage(out);
  return;
}
function hash(s){let h=2166136261;for(const ch of s)h=Math.imul(h^ch.charCodeAt(0),16777619);return h>>>0}

// ---- the real round rules ----
const at=(tr,T)=>{let v=0;for(const[t,sc]of tr.pts){if(t>T)break;v=sc}return v};
function play(a,b){
  let T=ROUND,n=0;
  while(n<MAX_OT){
    const sa=at(a,T),sb=at(b,T);
    if(a.overAt<=T||b.overAt<=T||Math.abs(sa-sb)>CLOSE*Math.max(sa,sb))break;
    n++;T+=OT;
  }
  const sa=at(a,T),sb=at(b,T);
  return{r:Math.sign(sa-sb),ot:n,T,sa,sb,stuckA:a.overAt<=T,stuckB:b.overAt<=T,reg:Math.sign(at(a,ROUND)-at(b,ROUND))};
}

const SEEDS=Number(process.argv[2])||600;
const seeds=Array.from({length:SEEDS},(_,k)=>(k+1)*2654435761>>>0);
const cores=Math.max(1,os.cpus().length-1);
const t0=Date.now();
Promise.all(Array.from({length:cores},(_,w)=>new Promise((res,rej)=>{
  const wk=new Worker(__filename,{workerData:{seeds:seeds.filter((_,k)=>k%cores===w)}});
  wk.on('message',res);wk.on('error',rej);
}))).then(parts=>{
  const T=Object.assign({},...parts);
  console.log(`${SEEDS} block sequences, each played by every bot twice; ${((Date.now()-t0)/1000).toFixed(0)} s on ${cores} cores\n`);
  report(T);
});

const pct=x=>(100*x).toFixed(0).padStart(3)+'%';
// 95% interval half-width for a win rate
const ci=(p,n)=>1.96*Math.sqrt(p*(1-p)/n);
// chance of winning a best-of-k series from a single-round win chance p (draws replayed)
// (first to `need` wins: sum over the loser's wins l < need of C(need-1+l, l) p^need (1-p)^l)
function series(p,k){const need=(k+1)/2;let s=0;
  for(let l=0;l<need;l++)s+=choose(need-1+l,l)*Math.pow(p,need)*Math.pow(1-p,l);return s}
function choose(n,k){let r=1;for(let i=1;i<=k;i++)r=r*(n-k+i)/i;return r}

function pair(T,x,y){
  let w=0,l=0,d=0,ot=0,stuckLoss=0,stuckLossX=0,upsetStuck=0,regW=0;const marg=[];
  // each bot is played twice per block sequence: use both pairings (just one for a mirror match)
  const games=[];
  for(const seed of seeds){games.push([T[seed][x][0],T[seed][y][1]]);if(x!==y)games.push([T[seed][x][1],T[seed][y][0]])}
  for(const[a,b]of games){
    const m=play(a,b);
    if(m.r>0)w++;else if(m.r<0)l++;else d++;
    if(m.reg>0)regW++;else if(m.reg===0)regW+=0.5;
    if(m.ot)ot++;
    // a round decided by one player getting stuck while the other kept going
    if(m.stuckA!==m.stuckB&&((m.stuckA&&m.r<0)||(m.stuckB&&m.r>0))){stuckLoss++;if(m.stuckA)stuckLossX++}
    marg.push(m.sa-m.sb);
  }
  const n=games.length,p=(w+d/2)/n;
  return{p,w,l,d,ot:ot/n,reg:regW/n,stuck:stuckLoss/n,stuckX:stuckLoss?stuckLossX/stuckLoss:0,n,marg};
}

function report(T){
  const tiers=Object.keys(LADDER);
  // scores on their own
  console.log('Score after 2:30 on its own (no opponent):');
  for(const name of Object.keys(PROFILES)){
    const sc=seeds.map(s=>at(T[s][name][0],ROUND)),m=sc.reduce((a,b)=>a+b,0)/sc.length;
    const sd=Math.sqrt(sc.reduce((a,b)=>a+(b-m)**2,0)/sc.length);
    const stuck=seeds.filter(s=>T[s][name][0].overAt<=ROUND).length/seeds.length;
    console.log('  '+name.padEnd(11)+' mean '+m.toFixed(0).padStart(5)+'  spread (sd) '+sd.toFixed(0).padStart(4)+'  stuck before the buzzer '+pct(stuck));
  }

  // fairness check: same skill, same blocks
  console.log('\nSame skill vs same skill (should be about 50%):');
  for(const x of tiers){const r=pair(T,x,x);console.log('  '+x.padEnd(9)+' first player '+pct(r.p)+' ±'+(100*ci(r.p,r.n)).toFixed(0)+'   overtime '+pct(r.ot)+'   draws '+r.d)}

  // the ladder: chance the row player beats the column player
  console.log('\nBetter player\'s round win chance (row beats column), real rules incl. overtime:');
  console.log('            '+tiers.map(t=>t.padStart(9)).join(''));
  for(const x of tiers)console.log('  '+x.padEnd(10)+tiers.map(y=>x===y?'        -':pct(pair(T,x,y).p).padStart(9)).join(''));

  console.log('\nOne step and two steps apart on the ladder:');
  console.log('  matchup              round   ±95%   best-of-3  best-of-5   decided by a stuck-out (weaker stuck)   overtime');
  for(let gap=1;gap<=2;gap++)for(let i=0;i+gap<tiers.length;i++){
    const x=tiers[i],y=tiers[i+gap],r=pair(T,x,y);
    console.log('  '+(x+' v '+y).padEnd(20)+pct(r.p)+'   ±'+(100*ci(r.p,r.n)).toFixed(0).padStart(2)+'     '+pct(series(r.p,3))+'       '+pct(series(r.p,5))+'        '+pct(r.stuck)+' ('+pct(1-r.stuckX)+' of those)'.padEnd(28)+pct(r.ot));
  }

  console.log('\nOne part of skill at a time (everything else equal):');
  for(const group of [SPEED,MIND]){
    const k=Object.keys(group);
    for(let i=0;i<k.length;i++)for(let j=i+1;j<k.length;j++){
      const r=pair(T,k[i],k[j]);
      console.log('  '+(k[i]+' v '+k[j]).padEnd(26)+pct(r.p)+' ±'+(100*ci(r.p,r.n)).toFixed(0)+'   best-of-5 '+pct(series(r.p,5)));
    }
  }

  // does overtime help the better player? compare regulation-only with the full rules
  console.log('\nDoes overtime help or hurt the better player? (regulation only -> with overtime)');
  for(let i=0;i+1<tiers.length;i++){
    const r=pair(T,tiers[i],tiers[i+1]);
    console.log('  '+(tiers[i]+' v '+tiers[i+1]).padEnd(20)+pct(r.reg)+' -> '+pct(r.p));
  }
}
