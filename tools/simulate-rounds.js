// Round length and overtime simulation: two bots race the clock on the same blocks.
// Run from the repo root:  node tools/simulate-rounds.js [matches]
// Backs ROUND, OT, MAX_OT and CLOSE in versus.js. Players differ in mistakes (eps) and seconds per block (spd).
const E=require('../engine.js');
const{N,S,fits,anyFit,applyMove,newVs,seeded}=E;
const MATCHES=Number(process.argv[2])||600;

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
function after(b,sh,r,c,combo){judge(b,sh,r,c,combo);return Array.from(tmp,(v,k)=>v?0:-1)}
function ranked(s){
  const first=options(s.b,s.t,s.combo).sort((a,b)=>b.v-a.v).slice(0,10);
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
// a player: mistake rate (picks among the next few best instead of the best) and seconds per block
const gauss=rng=>{let u=0,v=0;while(!u)u=rng();while(!v)v=rng();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};
function trace(seed,who,pseed,limit){
  const s=newVs(seed),rng=seeded(pseed);
  let t=0;const pts=[[0,0]];
  while(!s.over&&t<limit){
    const list=ranked(s);
    const pick=rng()<who.eps?list[Math.min(list.length-1,1+Math.floor(rng()*4))]:list[0];
    t+=who.spd*Math.exp(0.35*gauss(rng));
    applyMove(s,pick.i,pick.r,pick.c);
    pts.push([t,s.sc]);
  }
  return{pts,overAt:s.over?t:Infinity};
}
const at=(tr,T)=>{let v=0;for(const[t,sc]of tr.pts){if(t>T)break;v=sc}return v};

const P={strong:{eps:0.08,spd:2.0},good:{eps:0.2,spd:2.3},casual:{eps:0.45,spd:2.8}};
const pairs=[['strong','strong'],['strong','good'],['good','casual']];
const LIMIT=240;
const runs={};
for(const[x,y]of pairs){
  const list=[];
  for(let k=1;k<=MATCHES;k++){
    const seed=k*2654435761>>>0;
    list.push([trace(seed,P[x],seed^0x1234567,LIMIT),trace(seed,P[y],seed^0x7654321,LIMIT)]);
  }
  runs[x+' v '+y]=list;
}

// a rule: regulation R seconds, overtime OT seconds, at most MAX overtimes, close(a,b) decides
function judgeRule(R,OT,MAX,close){
  const out={};
  for(const[name,list]of Object.entries(runs)){
    let w=0,ot1=0,ot2=0,len=0,flip=0;
    for(const[a,b]of list){
      let T=R,n=0;
      const reg=Math.sign(at(a,R)-at(b,R));
      while(n<MAX){
        const sa=at(a,T),sb=at(b,T),stuck=a.overAt<=T&&b.overAt<=T;
        if(stuck||!close(sa,sb))break;
        n++;T+=OT;
      }
      if(n>=1)ot1++;if(n>=2)ot2++;len+=T;
      const fin=Math.sign(at(a,T)-at(b,T));
      if(n&&fin!==reg)flip++;
      w+=fin>0?1:fin===0?0.5:0;
    }
    out[name]={wins:w/list.length,ot1:ot1/list.length,ot2:ot2/list.length,len:len/list.length,flip:flip/list.length};
  }
  return out;
}
const pct=x=>(100*x).toFixed(0).padStart(3)+'%';
function show(label,r){
  console.log(label.padEnd(44)+Object.values(r).map(m=>`${pct(m.wins)} ot ${pct(m.ot1)}/${pct(m.ot2)} ${(m.len/60).toFixed(2)}m`).join(' | '));
}
// score scale at 2:30
for(const[name,list]of Object.entries(runs)){
  const sc=list.map(([a,b])=>[at(a,150),at(b,150)]),m=sc.map(([a,b])=>Math.abs(a-b)).sort((p,q)=>p-q);
  const mean=sc.reduce((s,[a,b])=>s+a+b,0)/sc.length/2;
  console.log(name+': mean score at 2:30 '+mean.toFixed(0)+'; margin percentiles 10/25/50: '+[0.1,0.25,0.5].map(p=>m[Math.floor(p*m.length)]).join(', '));
}
console.log('\nrule'.padEnd(45)+Object.keys(runs).join('            | ')+'   (first player win %, overtime once/twice, mean length)');
show('3:00 flat (now)',judgeRule(180,0,0,()=>false));
show('2:30 flat',judgeRule(150,0,0,()=>false));
show('2:45 flat',judgeRule(165,0,0,()=>false));
for(const pctTh of [0.03,0.05,0.08,0.1])for(const abs of [10,20,30])
  show(`2:30 +30s x2, close if within ${abs} or ${pctTh*100}%`,judgeRule(150,30,2,(a,b)=>Math.abs(a-b)<=Math.max(abs,pctTh*Math.max(a,b))));
for(const abs of [10,20,30,50])
  show(`2:30 +30s x2, close if within ${abs}`,judgeRule(150,30,2,(a,b)=>Math.abs(a-b)<=abs));
console.log('\nflips (overtime changed the regulation result), as share of overtime games:');
for(const th of [0.08,0.1,0.12,0.15]){
  const r=judgeRule(150,30,2,(a,b)=>Math.abs(a-b)<=Math.max(20,th*Math.max(a,b)));
  console.log(' within '+th*100+'%: '+Object.entries(r).map(([n,m])=>n+' ot '+pct(m.ot1)+'/'+pct(m.ot2)+' flips '+(m.ot1?pct(m.flip/m.ot1):' - ')).join(' | '));
}
console.log('\nstuck before 2:30, and how the stuck player fared:');
for(const[name,list]of Object.entries(runs)){
  let dieA=0,dieB=0,lostWhenDied=0,died=0;
  for(const[a,b]of list){
    const da=a.overAt<=150,db=b.overAt<=150;dieA+=da;dieB+=db;
    if(da!==db){died++;const loser=da?at(a,150)<at(b,150):at(b,150)<at(a,150);lostWhenDied+=loser}
  }
  console.log(' '+name+': first stuck '+pct(dieA/list.length)+', second stuck '+pct(dieB/list.length)+'; when only one got stuck, they lost '+pct(lostWhenDied/Math.max(1,died)));
}
console.log('\novertime only while both can still move, within 10%, up to 2 x 30 s (the rule in versus.js):');
{
  const out={};
  for(const[name,list]of Object.entries(runs)){
    let w=0,o1=0,o2=0,len=0,flip=0;
    for(const[a,b]of list){
      let T=150,n=0;const reg=Math.sign(at(a,150)-at(b,150));
      while(n<2){const sa=at(a,T),sb=at(b,T);if(a.overAt<=T||b.overAt<=T||Math.abs(sa-sb)>0.1*Math.max(sa,sb))break;n++;T+=30}
      o1+=n>=1;o2+=n>=2;len+=T;const fin=Math.sign(at(a,T)-at(b,T));if(n&&fin!==reg)flip++;w+=fin>0?1:fin===0?.5:0;
    }
    console.log(' '+name+': first player wins '+pct(w/list.length)+', overtime '+pct(o1/list.length)+', double '+pct(o2/list.length)+', flips '+pct(flip/Math.max(1,o1))+' of those, mean '+(len/list.length/60).toFixed(2)+' min');
  }
}
