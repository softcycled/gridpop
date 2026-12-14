// The simulation bot, shared by tools/simulate-skill.js and tools/simulate-opening.js.
// A player is {eps, spd, look}: eps = share of moves that are not its best (it takes one of the
// next 4 instead), spd = seconds per block (with human-like jitter), look = thinks one block ahead.
const E=require('../engine.js');
const{N,S,fits,anyFit,applyMove,newVs,seeded}=E;

const tmp=new Int8Array(N*N);
// value of a placement by the board it leaves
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
// One game: score over time. seed = a 1v1 block sequence; seed null = solo (blocks from
// dealSeed, with solo's re-deal when nothing fits). Stops when stuck or at `limit` seconds.
function trace({seed=null,dealSeed=1,who,pseed,limit,cfg=E.GEN}){
  const rng=seeded(pseed);
  let s;
  const real=Math.random;
  if(seed==null){Math.random=seeded(dealSeed);s={b:Array(N*N).fill(-1),t:[],sc:0,best:0,best0:0,combo:0,miss:0,over:false,n:0,deck:[]};E.deal(s,cfg)}
  else s=newVs(seed,cfg);
  let t=0;const pts=[[0,0]];
  try{
    while(!s.over&&t<limit){
      const list=ranked(s,who.look);
      const pick=rng()<who.eps?list[Math.min(list.length-1,1+Math.floor(rng()*4))]:list[0];
      t+=who.spd*Math.exp(0.35*gauss(rng));
      applyMove(s,pick.i,pick.r,pick.c,cfg);
      pts.push([t,s.sc]);
    }
  }finally{Math.random=real}
  return{pts,overAt:s.over?t:Infinity,sets:s.n};
}
// score at time T (a stuck player keeps the score they had)
const at=(tr,T)=>{let v=0;for(const[t,sc]of tr.pts){if(t>T)break;v=sc}return v};

// a skill ladder, best first
const LADDER={
  pro:     {eps:0.05,spd:1.8,look:1},
  strong:  {eps:0.10,spd:2.1,look:1},
  good:    {eps:0.20,spd:2.4,look:1},
  average: {eps:0.30,spd:2.8,look:1},
  casual:  {eps:0.45,spd:3.3,look:0},
  beginner:{eps:0.60,spd:4.0,look:0},
};
module.exports={judge,options,ranked,trace,at,LADDER};
