/* Gridpop rules engine and piece generator: pure functions of a state object, shared by
   the game (game.js), the 1v1 replay check (versus.js) and the balance simulation
   (tools/simulate.js), so all three always agree. Runs in the browser and in Node. */
(function(root){
const N=8;
const COLS=['#ff4d5e','#ff9f1c','#ffd23f','#3ddc84','#2ec4f1','#4d7cff','#b45cff'];
const sq=(h,w)=>{const a=[];for(let r=0;r<h;r++)for(let c=0;c<w;c++)a.push([r,c]);return a};
const S=[
  [[0,0]],
  sq(1,2),sq(2,1),sq(1,3),sq(3,1),sq(1,4),sq(4,1),sq(1,5),sq(5,1),
  sq(2,2),sq(3,3),sq(2,3),sq(3,2),
  [[0,0],[1,0],[1,1]],[[0,0],[0,1],[1,0]],[[0,0],[0,1],[1,1]],[[0,1],[1,0],[1,1]],
  [[0,0],[1,0],[2,0],[2,1]],[[0,0],[0,1],[0,2],[1,0]],[[0,0],[0,1],[1,1],[2,1]],[[0,2],[1,0],[1,1],[1,2]],
  [[0,1],[1,1],[2,1],[2,0]],[[0,0],[1,0],[1,1],[1,2]],[[0,0],[0,1],[1,0],[2,0]],[[0,0],[0,1],[0,2],[1,2]],
  [[0,0],[0,1],[0,2],[1,1]],[[0,1],[1,0],[1,1],[1,2]],[[0,0],[1,0],[1,1],[2,0]],[[0,1],[1,0],[1,1],[2,1]],
  [[0,1],[0,2],[1,0],[1,1]],[[0,0],[0,1],[1,1],[1,2]],[[0,0],[1,0],[1,1],[2,1]],[[0,1],[1,0],[1,1],[2,0]],
  [[0,0],[1,0],[2,0],[2,1],[2,2]],[[0,0],[0,1],[0,2],[1,0],[2,0]],[[0,0],[0,1],[0,2],[1,2],[2,2]],[[0,2],[1,2],[2,0],[2,1],[2,2]]
];
const D=S.map(s=>({h:Math.max(...s.map(p=>p[0]))+1,w:Math.max(...s.map(p=>p[1]))+1}));

/* Shape families. How often each family is dealt is a design choice (GEN below);
   within a family every rotation is equally likely. */
const range=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i);
const FAM={
  dot:[0], l2:[1,2], l3:[3,4], l4:[5,6], l5:[7,8],
  o2:[9], o3:[10], r23:[11,12],
  v3:range(13,16),   // small L, 3 squares
  L4:range(17,24),   // L and J, 4 squares
  T:range(25,28), SZ:range(29,32),
  V5:range(33,36)    // big corner, 5 squares
};
const FAMS=Object.keys(FAM);
const HEAVY=new Set(['o3','l5','V5']);   // at most GEN.maxHeavy of these in one set
const AWK=new Set(['T','SZ']);           // at most GEN.maxAwk of these in one set

/* Generator settings, chosen with tools/simulate.js (two bots, 1v1 rules, games cut at
   30 sets ≈ a 3-minute round). Weights per family at the start (early) and after `ramp`
   sets (late), blended in between; each deck holds `size` tokens shared out by weight;
   maxHeavy / maxAwk cap those families per set (3 = no cap).
   Shipped: the original shape mix (one token per rotation, 37 per deck) dealt from a
   shuffled deck instead of rolled independently. Against independent rolls, on 3,000
   fresh games: a strong player survives the round 69.0% vs 62.3%, score spread from luck
   0.49 vs 0.54, and the better player wins 74.3% vs 73.1%.
   Tried and rejected: friendlier designed decks (fewer deaths and less luck, but the
   better player wins only 63–69%), difficulty ramps (harsher, no gain in who wins), and
   per-set caps on heavy or awkward pieces (more survival, but fewer wins for skill). */
const PER_ROTATION=Object.fromEntries(FAMS.map(f=>[f,FAM[f].length]));
/* Gentler opening, chosen with tools/simulate-opening.js: the first 7 sets (about the first
   minute) have no 3×3, 5-long or big corner, and half the T and S pieces. On 3,000 games per
   skill level, games stuck within a minute fall from 5–17% to 1–2%, and the better player's
   1v1 win chance holds or rises (67–76% one level apart before, 67–77% after). */
const OPENING={sets:7,w:{...PER_ROTATION,o3:0,l5:0,V5:0,T:2,SZ:2}};
const GEN={early:PER_ROTATION,late:PER_ROTATION,ramp:1,size:37,maxHeavy:3,maxAwk:3,open:OPENING};

const fits=(b,s,r,c)=>s.every(([y,x])=>{const rr=r+y,cc=c+x;return rr>=0&&cc>=0&&rr<N&&cc<N&&b[rr*N+cc]<0});
const anyFit=(b,s)=>{for(let r=0;r<N;r++)for(let c=0;c<N;c++)if(fits(b,s,r,c))return true;return false};
const scan=b=>{const rows=[],cols=[];for(let k=0;k<N;k++){let fr=true,fc=true;for(let j=0;j<N;j++){if(b[k*N+j]<0)fr=false;if(b[j*N+k]<0)fc=false}if(fr)rows.push(k);if(fc)cols.push(k)}return{rows,cols}};
const lineCells=({rows,cols})=>{const set=new Set();rows.forEach(r=>{for(let c=0;c<N;c++)set.add(r*N+c)});cols.forEach(c=>{for(let r=0;r<N;r++)set.add(r*N+c)});return set};
/* mulberry32: small, fast, and identical on every browser, so both players' decks match */
const seeded=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};

/* A shuffled deck of family tokens. Dealing from a deck instead of rolling each piece
   independently limits droughts (no line for ages) and floods (3×3 after 3×3). */
function buildDeck(n,rng,cfg){
  // blend the early and late weights, then share out a fixed-size deck by those exact
  // weights (largest remainder), so small weight changes move the deck smoothly
  const t=Math.min(1,n/cfg.ramp),size=cfg.size||24;
  const w=FAMS.map(f=>Math.max(0,cfg.early[f]*(1-t)+cfg.late[f]*t)),W=w.reduce((a,b)=>a+b,0);
  const q=w.map(x=>x/W*size),k=q.map(Math.floor);
  let left=size-k.reduce((a,b)=>a+b,0);
  const order=q.map((x,i)=>[x-k[i],i]).sort((a,b)=>b[0]-a[0]||a[1]-b[1]);
  for(let j=0;left>0;j++,left--)k[order[j][1]]++;
  const deck=[];
  FAMS.forEach((f,i)=>{for(let c=0;c<k[i];c++)deck.push(f)});
  for(let i=deck.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));const x=deck[i];deck[i]=deck[j];deck[j]=x}
  return deck;
}
/* The first open.sets sets come from their own deck, built from open.w, so a round can
   start gentler; the regular decks follow, unchanged. */
function refill(s,rng,cfg){
  const o=cfg.open;
  s.deck=o&&s.n<o.sets?buildDeck(0,rng,{...cfg,early:o.w,late:o.w,size:3*(o.sets-s.n)}):buildDeck(s.n,rng,cfg);
}
function drawSet(s,rng,cfg){
  if(cfg.uniform)return[0,1,2].map(()=>({s:Math.floor(rng()*S.length),c:Math.floor(rng()*COLS.length)}));
  const set=[];let heavy=0,awk=0,skips=0;
  while(set.length<3){
    if(!s.deck.length)refill(s,rng,cfg);
    const f=s.deck.shift(),h=HEAVY.has(f),a=AWK.has(f);
    if(((h&&heavy>=cfg.maxHeavy)||(a&&awk>=cfg.maxAwk))&&skips++<12){
      if(!s.deck.length)refill(s,rng,cfg);
      s.deck.splice(1+Math.floor(rng()*s.deck.length),0,f);   // back into the deck, a little later
      continue;
    }
    heavy+=h;awk+=a;
    const ids=FAM[f];
    set.push({s:ids[Math.floor(rng()*ids.length)],c:Math.floor(rng()*COLS.length)});
  }
  return set;
}
/* Deal the next set of three. Versus (s.seed set): only the seed and set number decide,
   never the board, so both players get identical sets. Solo: re-deal (up to 40 times)
   until at least one block fits, so a single player is never handed a dead set. */
function deal(s,cfg=GEN,rand=Math.random){
  s.n=s.n|0;
  if(!Array.isArray(s.deck))s.deck=[];
  if(s.seed!=null){s.t=drawSet(s,seeded((s.seed+s.n*7919)|0),cfg);s.n++;return}
  let t;
  for(let k=0;k<40;k++){t=drawSet(s,rand,cfg);if(t.some(p=>anyFit(s.b,S[p.s])))break}
  s.t=t;s.n++;
}
function applyMove(s,i,r,c,cfg=GEN){
  if(!Number.isInteger(i)||!Number.isInteger(r)||!Number.isInteger(c))return null;
  const p=s.t[i];if(!p)return null;
  const sh=S[p.s];
  if(!fits(s.b,sh,r,c))return null;
  sh.forEach(([y,x])=>s.b[(r+y)*N+c+x]=p.c);
  let gain=sh.length;
  const sc=scan(s.b),lines=sc.rows.length+sc.cols.length,hit=lineCells(sc),old={};
  hit.forEach(k=>{old[k]=s.b[k]});
  if(lines){
    s.combo++;s.miss=0;
    gain+=10*lines*lines*s.combo;
    hit.forEach(k=>s.b[k]=-1);
  }else{s.miss++;if(s.miss>=3)s.combo=0}
  s.sc+=gain;
  s.t[i]=null;
  if(s.t.every(q=>!q))deal(s,cfg);
  s.over=!s.t.some(q=>q&&anyFit(s.b,S[q.s]));
  return{gain,lines,hit,old};
}
/* an empty board with nothing dealt yet; a seed makes it a 1v1 game */
const newState=(seed=null,best=0)=>{const s={b:Array(N*N).fill(-1),t:[],sc:0,best,best0:best,combo:0,miss:0,over:false,n:0,deck:[]};if(seed!=null)s.seed=seed>>>0;return s};
const newVs=(seed,cfg=GEN)=>{const s=newState(seed);deal(s,cfg);return s};

const E={N,COLS,S,D,FAM,FAMS,HEAVY,AWK,GEN,fits,anyFit,scan,lineCells,seeded,buildDeck,drawSet,deal,applyMove,newState,newVs};
if(typeof module!=='undefined'&&module.exports)module.exports=E;else root.GridpopEngine=E;
})(typeof window!=='undefined'?window:globalThis);
