'use strict';
// Offline only. Input is generated RGB. No system input or display APIs.
const assert=require('node:assert/strict');
const {createGameTiming,distribution}=require('../src/latency');
const {createGameView}=require('../src/game-view');
const {setImmediate:tick}=require('node:timers/promises');
const W=320,H=180;
const names=['reversal','occlusion','pan','dropped','crossing','missed','irregular'];
function pathFor(name,seed){
  // Precompute only in the harness. Neither detector nor policy receives future labels.
  let x=56,y=95,v=4,u=2;
  return Array.from({length:100},(_,i)=>{
    if(name==='irregular'){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      if((seed&7)===0){v=(seed>>>8)%15-7;u=(seed>>>16)%11-5;}
      if(x+v<16||x+v>303)v=-v;
      if(y+u<16||y+u>163)u=-u;
      x+=v;y+=u;
    }else{
      x=name==='crossing'?64+2*i:name==='pan'?44+2*i:65+Math.min(i,96-i)*4;
      y=88;
    }
    const hidden=(name==='occlusion' && i>=25 && i<31)||(name==='missed' && i%13===8);
    return {x,y,hidden};
  });
}
function render(name,truth,i){
  const rgb=Buffer.alloc(W*H*3);
  if(name==='pan'){
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const j=3*(W*y+x);
      const r=((Math.imul(x-i,1619)^Math.imul(y,31337))>>>3)&47;
      rgb[j]=8+r;rgb[j+1]=20+r;rgb[j+2]=29+r;
    }
  }
  function dot(x,y){
    for(let row=y-7;row<y+7;row++)for(let col=x-7;col<x+7;col++){
      const k=(W*row+col)*3;
      rgb[k]=45;rgb[k+1]=208;rgb[k+2]=245;
    }
  }
  if(!truth.hidden)dot(truth.x,truth.y);
  if(name==='crossing')dot(320-truth.x,truth.y);
  return rgb;
}
async function measure({seed=104729,repeats=2}={}){
  const timer=createGameTiming({limit:4096}),results=[];
  const run=async(name,round,timing)=>{
    const truth=pathFor(name,seed+round);
    let rgb,stamp,id=0,hits=0,hidden=0,wrong=0,skipped=0,visible=0,ambiguous=0;
    const errors=[],nowErrors=[],lags=[];
    const view=createGameView({timing,point:(x,y)=>({x,y}),toSeen:p=>p,
      now:()=>stamp+2,active:()=>true,capture:async q=>{
        const part=q.ask[0].part;
        return {ok:true,at:stamp,frame:++id,saw:[{...part,rgb:rgb.toString('base64')}]};
      }});
    const buffer=new Uint8Array(W*H);
    for(let i=0;i<96;i++){
      if(name==='dropped' && i%8>=5){skipped++;continue;}
      const target=truth[i];
      stamp=1000+i*(1000/60);
      rgb=render(name,target,i);
      const out=await view.gameView(...(i?[]:[0,0,W-1,H-1,[[target.x,target.y]],31]));
      const t=out.targets[0];
      if(target.hidden)hidden++;else visible++;
      if(t.state==='hold'){
        assert.equal(view.valid(),false);
        if(/ambiguous/.test(t.reason))ambiguous++;
        continue;
      }
      assert.equal(t.state,'aim');
      assert.equal(target.hidden,false,'hidden input');
      assert.ok(view.valid({x:t.px,y:t.py}));
      const x=Math.round(t.px),y=Math.round(t.py);
      assert.ok(x>=0&&x<W&&y>=0&&y<H);
      const trace=view.trace();
      trace('dispatch');
      const cmd=structuredClone({x,y});
      await tick();
      trace('ack');
      buffer.fill(0);buffer[W*cmd.y+cmd.x]=1;
      await tick();
      const index=buffer.indexOf(1);
      assert.equal(index,W*y+x);
      trace('visible');
      const dx=index%W-truth[i+2].x,dy=Math.floor(index/W)-truth[i+2].y;
      const err=Math.hypot(dx,dy);
      if(err<=7)hits++;
      errors.push(err);
      nowErrors.push(Math.hypot(t.x-target.x,t.y-target.y));
      if(name==='crossing'&&Math.abs(t.x-target.x)>Math.abs(t.x-(320-target.x)))wrong++;
      if(name==='reversal'&&i>48 && t.vx<0&&!lags.length)lags.push(i-48);
    }
    return {name,round,captures:id,skipped,visible,hidden,holds:id-errors.length,aims:errors.length,
      hitsWithin7px:hits,ambiguous,wrongTarget:wrong,turnFrames:lags[0]??null,
      measuredPx:distribution(nowErrors),forecastPx:distribution(errors)};
  };
  await run('reversal',0,createGameTiming());
  for(let round=0;round<repeats;round++)for(const name of names)results.push(await run(name,round,timer));
  const timing=timer.report();
  assert.equal(timing.started,results.reduce((s,r)=>s+r.captures,0));
  assert.equal(timing.stages.visibleOutcome.n,results.reduce((s,r)=>s+r.aims,0));
  return {seed,repeats,environment:'synthetic RGB at 60 Hz, fixed sample age 2 ms, decision lead 31 ms',
    clock:'performance.now wall ms, 96 excluded warmup frames',
    stages:'capture = serialize + read back RGB, inference = game vision, decision = projection + validation, dispatch = message clone + event loop, visibleOutcome = software cursor readback only',
    scoring:'2-step latent center (including occluded future positions), hit radius 7 px. No OS input, screen, game or provider.',
    timing,results};
}
module.exports={measure};
if(require.main===module)measure().then(x=>console.log(JSON.stringify(x,null,2)));
