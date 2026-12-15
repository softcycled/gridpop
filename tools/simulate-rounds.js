// Round length and overtime simulation: two bots race the clock on the same blocks.
// Run from the repo root:  node tools/simulate-rounds.js [matches]
// Backs ROUND, OT, MAX_OT and CLOSE in versus.js. Players differ in mistakes (eps) and seconds per block (spd).
const bot=require('./bot.js');
const MATCHES=Number(process.argv[2])||600;

// a player: mistake rate (picks among the next few best instead of the best) and seconds per block;
// the shared bot (tools/bot.js), always thinking one block ahead
const trace=(seed,who,pseed,limit)=>bot.trace({seed,who:{...who,look:1},pseed,limit});
const at=bot.at;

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
show('3:00 flat (before)',judgeRule(180,0,0,()=>false));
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
