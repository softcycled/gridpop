// How long games last and what scores look like over time, solo and 1v1, for each skill level,
// and whether a gentler opening (the first few sets dealt from a friendlier deck) keeps
// games going past the first minute without making 1v1 less about skill.
// Run from the repo root:  node tools/simulate-opening.js [seeds]   (uses every CPU core)
// ONLY='name|name' limits the comparison to those settings (plus before and shipped); the score tables show before and shipped.
const{Worker,isMainThread,parentPort,workerData}=require('worker_threads');
const os=require('os');
const E=require('../engine.js');
const{trace,at,LADDER}=require('./bot.js');

const ROUND=150,OT=30,MAX_OT=2,CLOSE=0.1,VS_LIMIT=ROUND+OT*MAX_OT,SOLO_LIMIT=900;
const R=E.GEN.early;   // the regular mix: one token per rotation of each shape
const w=o=>({...R,...o});
const NOHEAVY={o3:0,l5:0,V5:0};
const VARIANTS={
  'before (no opening)':{...E.GEN,open:null},
  'shipped (engine.js GEN)':E.GEN,
  'no 3x3/5-long/big corner, 5 sets':{...E.GEN,open:{sets:5,w:w(NOHEAVY)}},
  'no 3x3/5-long/big corner, 7 sets':{...E.GEN,open:{sets:7,w:w(NOHEAVY)}},
  'no heavy, half T/S, 9 sets':{...E.GEN,open:{sets:9,w:w({...NOHEAVY,T:2,SZ:2})}},
  'no heavy, no T/S, 7 sets':{...E.GEN,open:{sets:7,w:w({...NOHEAVY,T:0,SZ:0})}},
};
if(process.env.ONLY)for(const k of Object.keys(VARIANTS))if(!process.env.ONLY.split('|').includes(k)&&!k.startsWith('before')&&!k.startsWith('shipped'))delete VARIANTS[k];
const TIERS=Object.keys(LADDER);

if(!isMainThread){
  const out={};
  for(const seed of workerData.seeds){
    out[seed]={};
    for(const[v,cfg]of Object.entries(VARIANTS)){
      out[seed][v]={};
      for(const tier of TIERS){
        const who=LADDER[tier],h=hash(v+tier);
        const slim=tr=>({pts:tr.pts,overAt:tr.overAt,sets:tr.sets});
        out[seed][v][tier]={
          solo:slim(trace({dealSeed:seed^h,who,pseed:seed^0x2468ace^h,limit:SOLO_LIMIT,cfg})),
          vs:[0,1].map(k=>slim(trace({seed,who,pseed:seed^(k?0x7654321:0x1234567)^hash(tier),limit:VS_LIMIT,cfg})))
        };
      }
    }
  }
  parentPort.postMessage(out);
  return;
}
function hash(s){let h=2166136261;for(const ch of s)h=Math.imul(h^ch.charCodeAt(0),16777619);return h>>>0}

const SEEDS=Number(process.argv[2])||800;
const seeds=Array.from({length:SEEDS},(_,k)=>(k+1)*2654435761>>>0);
const cores=Math.max(1,os.cpus().length-1),t0=Date.now();
Promise.all(Array.from({length:cores},(_,i)=>new Promise((res,rej)=>{
  const wk=new Worker(__filename,{workerData:{seeds:seeds.filter((_,k)=>k%cores===i)}});
  wk.on('message',res);wk.on('error',rej);
}))).then(parts=>{
  const D=Object.assign({},...parts);
  console.log(`${SEEDS} games per skill level per setting; ${((Date.now()-t0)/1000).toFixed(0)} s on ${cores} cores`);
  console.log('Bots: '+TIERS.map(t=>t+' '+LADDER[t].spd+'s/block').join(', ')+'\n');
  report(D);
});

const pct=x=>(100*x).toFixed(0).padStart(3)+'%';
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const median=a=>{const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)]};
const mmss=s=>s===Infinity?'15:00+':Math.floor(s/60)+':'+String(Math.round(s%60)).padStart(2,'0');
function playVs(a,b){
  let T=ROUND,n=0;
  while(n<MAX_OT){const sa=at(a,T),sb=at(b,T);if(a.overAt<=T||b.overAt<=T||Math.abs(sa-sb)>CLOSE*Math.max(sa,sb))break;n++;T+=OT}
  return Math.sign(at(a,T)-at(b,T));
}

function report(D){
  const V=Object.keys(VARIANTS);
  const get=(v,tier,k)=>seeds.map(s=>D[s][v][tier][k]);

  console.log('How soon games end (share of games stuck before 30 s / 45 s / 60 s):');
  console.log('  '.padEnd(36)+TIERS.map(t=>t.padStart(15)).join(''));
  for(const mode of['solo','vs'])for(const v of V){
    const cells=TIERS.map(t=>{const g=mode==='solo'?get(v,t,'solo'):get(v,t,'vs').flat();
      return[30,45,60].map(x=>(100*g.filter(r=>r.overAt<x).length/g.length).toFixed(0)).join('/').padStart(15)});
    console.log('  '+(mode+': '+v).padEnd(34)+cells.join(''));
  }

  console.log('\nSolo: game length (shortest 10% end by / median) and mean final score:');
  for(const v of V)console.log('  '+v.padEnd(34)+TIERS.map(t=>{const g=get(v,t,'solo');const L=g.map(r=>r.overAt).sort((a,b)=>a-b);return(mmss(L[Math.floor(L.length/10)])+' / '+mmss(median(L))+' '+mean(g.map(r=>at(r,SOLO_LIMIT))).toFixed(0)).padStart(20)}).join(''));

  console.log('\n1v1: better player\'s round win chance, one level apart (real rules incl. overtime):');
  for(const v of V){
    const cells=[];
    for(let i=0;i+1<TIERS.length;i++){
      const A=get(v,TIERS[i],'vs'),B=get(v,TIERS[i+1],'vs');let w=0,n=0;
      for(let k=0;k<seeds.length;k++){for(const[x,y]of[[0,1],[1,0]]){const r=playVs(A[k][x],B[k][y]);w+=r>0?1:r===0?.5:0;n++}}
      cells.push(pct(w/n));
    }
    console.log('  '+v.padEnd(34)+cells.join('   ')+'   ('+TIERS.slice(0,-1).map((t,i)=>t+'>'+TIERS[i+1]).join(', ')+')');
  }

  for(const v of[V[0],V[1]]){
    console.log(`\nAverage score over time, "${v}" (stuck players keep their score):`);
    const ts=[15,30,45,60,90,120,150];
    console.log('  1v1 round   '+ts.map(t=>mmss(t).padStart(7)).join('')+'   stuck by 2:30');
    for(const tier of TIERS){
      const g=get(v,tier,'vs').flat();
      console.log('  '+tier.padEnd(10)+'  '+ts.map(t=>mean(g.map(r=>at(r,t))).toFixed(0).padStart(7)).join('')+'   '+pct(g.filter(r=>r.overAt<=ROUND).length/g.length).padStart(13));
    }
    console.log('  solo        '+ts.map(t=>mmss(t).padStart(7)).join('')+'      5:00   game over (median / mean / top 10%)');
    for(const tier of TIERS){
      const g=get(v,tier,'solo'),fin=g.map(r=>at(r,SOLO_LIMIT)).sort((a,b)=>a-b);
      console.log('  '+tier.padEnd(10)+'  '+[...ts,300].map(t=>mean(g.map(r=>at(r,t))).toFixed(0).padStart(7)).join('')+'   '+(median(fin)+' / '+mean(fin).toFixed(0)+' / '+fin[Math.floor(fin.length*0.9)]).padStart(20));
    }
  }
}
