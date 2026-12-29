'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPlay}=require('../src/plays');

// Only the capture transport, native input helper and clock are fake. Exercise
// the real play language, RGB decoder, trackers and program coordinate mapping.
const colors=[[35,210,255],[250,20,10],[50,245,65],[250,220,25],[235,55,200],[55,50,230]];
const centers=[[40,40],[130,45],[230,50],[60,120],[150,130],[255,135]];
const first='gameView(0,0,319,179,[[40,40]],35)';
const forecast=first+'\ngameView()\nconst r=gameView()\nconst t=r.targets[0]\n';
function sample({sampleW,sampleH},frame,slots){
  const rgb=Buffer.alloc(sampleW*sampleH*3);
  for(let k=0;k<slots;k++){
    const [x,y]=centers[k],offset=(frame-1)*3;
    for(let j=y-6;j<y+6;j++)for(let i=x+offset-6;i<x+offset+6;i++)
      rgb.set(colors[k],(j*sampleW+i)*3);
  }
  return rgb.toString('base64');
}
function run(source,opts={}){
  const w={t:1000,paused:false,ending:'',requests:[],frames:[],events:[]};
  const eyes=async q=>{
    if(!q.ask){w.t+=q.wait;return {ok:true};}
    w.t+=20;
    const frame=w.requests.push(q);
    const slots=opts.slots?.(frame)??1;
    const saw=q.ask.map(({part})=>({...part,rgb:sample(part,frame,slots)}));
    const e={ok:true,frame,at:w.t-5,saw};
    await opts.mutate?.(e,w);
    return e;
  };
  w.play=createPlay({source,eyes,now:()=>w.t,ms:10000,
    toPoint:opts.toPoint??((x,y)=>x<0||y<0?null:{x:Math.round(x),y:Math.round(y)}),
    toSeen:opts.toSeen??(({x,y})=>({x,y})),
    paused:()=>w.paused,over:()=>w.ending,
    sleep:async n=>{w.t+=n;opts.slept?.(w);await new Promise(setImmediate);},
    onGameFrame:f=>{w.frames.push(f);opts.observe?.(f,w);},
    hand:async(q,valid)=>{
      w.events.push(q);
      return opts.hand?.(q,valid,w)??{ok:true};
    }});
  return w;
}
async function reject(w,re,actions=[]){
  const result=await w.play.run;
  assert.equal(result.ok,false,result.why);
  assert.match(result.why,re);
  assert.deepEqual(w.events,[...actions,{do:'off'}]);
}
test('normal expiry during a capture releases input and cannot hide stale pixels or takeover',async()=>{
  for(const reason of ['elapsed','stale','takeover','release']) {
    const w=run(first+'; click(5,5)',{
      mutate(e,w){ w.t=11003;e.at=w.t-(reason==='stale'?121:3);if(reason==='takeover')w.paused=true; },
      hand:q=>({ok:reason!=='release'||q.do!=='off'})
    });
    const result=await w.play.run;
    assert.equal(result.ok,reason==='elapsed',JSON.stringify(result));
    assert.match(result.why,({elapsed:/time was over/,stale:/stale/i,takeover:/canceled/,release:/release unconfirmed/})[reason]);
    assert.deepEqual(w.events,[{do:'off'}]);
    assert.deepEqual(w.frames,[]);
  }
});
function checkHold(t){
  assert.equal(t.state,'hold');
  for(const key of ['x','y','px','py','rgb'])assert.ok(!(key in t),key);
}
test('gameView translates a moving RGB sample across display origin and both scaling factors',async()=>{
  const w=run('gameView(20,40,1298,758,[[180,200]],35)\ngameView()\nconst r=gameView()\n'+
    'const t=r.targets[0]\nif (t.state === "aim") move(t.px,t.py)\nreturn t.rgb[1]',{
    toPoint:(x,y)=>({x:Math.round(x/2)-350,y:Math.round(y/2)+42}),
    toSeen:p=>({x:(p.x+350)*2,y:(p.y-42)*2})
  });
  const result=await w.play.run;
  assert.equal(result.ok,true,result.why);
  assert.match(result.why,/210/);
  const part={x:-340,y:62,w:640,h:360,sampleW:320,sampleH:180};
  assert.deepEqual(w.requests,[-1,1,2].map(after=>({after,game:true,wait:60,ask:[{part}]})));
  const f=w.frames[2],t=f.targets[0];
  assert.equal(f.frame,3);assert.equal(f.ageMs,5);
  assert.deepEqual([t.x,t.y,t.w,t.h,t.horizonMs],[204,200,48,48,40]);
  assert.ok(Math.abs(t.vx-600)<1&&Math.abs(t.vy)<1);
  assert.ok(t.px>t.x&&t.px<=228.01&&Math.abs(t.py-200)<1);
  assert.deepEqual(t.rgb,colors[0]);
  assert.deepEqual(w.events,[{do:'move',game:true,x:Math.round(t.px/2)-350,y:142},{do:'off'}]);
  assert.match(w.play.report(),/Game vision read 3 frames, 1 aims, 2 holds, peak sample age 5 ms/);
});
test('gameView keeps one through six distinct seeds in order and withholds coordinates on loss',async()=>{
  for(let n=1;n<=6;n++){
    const seeds=JSON.stringify(centers.slice(0,n));
    const w=run('gameView(0,0,319,179,'+seeds+')\ngameView()\ngameView()\n'+
      'const lost=gameView()\nif (lost.targets[0].state === "aim") click(1,2)',{slots:i=>i===4?0:n});
    const r=await w.play.run;
    assert.equal(r.ok,true,r.why);
    for(const f of w.frames){
      assert.equal(f.targets.length,n);
      assert.deepEqual(f.motion,[]);assert.equal(f.cue,null);
      f.targets.forEach((t,i)=>{
        assert.equal(t.slot,i);
        if(f.frame!==3)return checkHold(t);
        assert.equal(t.state,'aim');
        assert.deepEqual([t.x,t.y,t.horizonMs,t.rgb],[centers[i][0]+6,centers[i][1],45,colors[i]]);
      });
    }
    assert.equal(w.frames.length,4);
    assert.deepEqual(w.events,[{do:'off'}]);
  }
});
test('automatic observations distinguish onset, sustained motion, loss and reselection',async()=>{
  const w=run('gameView(0,0,319,179,[])\n'+'gameView()\n'.repeat(13)+
    'gameView(0,0,319,179,[[82,40]])',{slots:i=>i===1||i===14?0:1});
  const r=await w.play.run;
  assert.equal(r.ok,true,r.why);
  const onset=w.frames[1],moving=w.frames[12],lost=w.frames[13],reset=w.frames[14];
  assert.ok(onset.cue&&Math.abs(onset.cue.x-43)<7);
  assert.equal(onset.motion[0].usable,false);
  assert.ok(!('px' in onset.motion[0]));
  assert.deepEqual(moving.motion[0].rgb,colors[0]);
  assert.ok(moving.motion[0].usable&&moving.motion[0].px>moving.motion[0].x);
  assert.equal(moving.targets[0].state,'aim');
  assert.deepEqual(lost.motion,[]);assert.equal(lost.cue,null);checkHold(lost.targets[0]);
  checkHold(reset.targets[0]);
  assert.deepEqual(reset.motion,[]);
});
test('invalid shape, thin strip and out-of-area seeds fail before requesting any pixels',async()=>{
  for(const args of ['', '0,0,319','0,0,8,12','0,0,999,10','0,0,19999,179','3,2,1,12',
    '-1,0,319,179','0,0,319,179,[[320,20]]','0,0,319,179,[[40]]','0,0,319,179,[],181',
    '0,0,319,179,[],-1','0,0,319,179,'+JSON.stringify([...centers,centers[0]])]){
    const w=run('gameView('+args+')\nclick(1,1)');
    await reject(w,/gameView:/);
    assert.deepEqual(w.requests,[],args);
  }
  const small=run('gameView(0,0,9,9)',{slots:()=>0});
  assert.equal((await small.play.run).ok,true);
  assert.deepEqual(small.requests[0].ask[0].part,{x:0,y:0,w:10,h:10,sampleW:10,sampleH:10});
});
test('wrong origin, dimensions, masked, malformed and truncated samples never reach the model',async()=>{
  const changes=['x','y','w','h','sampleW','sampleH'].map(key=>s=>{s[key]++;});
  changes.push(s=>{delete s.rgb;},s=>{s.rgb=s.rgb.slice(4);},s=>{s.rgb='!'+s.rgb.slice(1);},
    (s,e)=>{e.saw=[];});
  for(const change of changes){
    const w=run(first+'\nclick(1,1)',{mutate:e=>change(e.saw[0],e)});
    await reject(w,/game area/);
    assert.equal(w.frames.length,0);
  }
});
test('duplicate, late, future, malformed or over-budget frames fail closed',async()=>{
  for(const mutate of [e=>{e.frame=1;},e=>{e.frame=2.5;},e=>{delete e.frame;},
    e=>{e.at-=20;},e=>{e.at+=6;},e=>{e.at=NaN;},e=>{e.at-=116;}]){
    const w=run(first+'\ngameView()\nclick(5,6)',{mutate:e=>{if(e.frame===2)mutate(e);}});
    await reject(w,/Stale game frame/);
    assert.equal(w.frames.length,1);
  }
  await reject(run('gameView(0,0,319,179,[],180)\nclick(3,3)',{mutate:e=>{e.at-=36;}}),/Stale game frame/);
});
test('a forecast expires before dispatch and in the queued native input guard',async()=>{
  await reject(run(forecast+'wait(116)\nmove(t.px,t.py)'),/expired/);
  const valid=[];
  const w=run(forecast+'click(t.px,t.py)',{hand:(q,check,w)=>{
    if(q.do==='off')return;
    valid.push(check());w.t+=116;valid.push(check());return {early:true};
  }});
  const r=await w.play.run;
  assert.equal(r.ok,false);assert.match(r.why,/expired/);
  assert.deepEqual(valid,[true,false]);
  assert.deepEqual(w.events.map(q=>q.do),['click','off']);
  assert.equal(w.events[0].game,true);
});
test('game keys remain releasable past expiry, ordinary programs never carry a game flag',async()=>{
  const w=run(forecast+'hold("left")\nwait(140)\nrelease("left")');
  const r=await w.play.run;
  assert.equal(r.ok,true,r.why);
  assert.deepEqual(w.events,[{do:'keydown',key:'left',game:true},{do:'keyup',key:'left'},{do:'off'}]);
  const ordinary=run('click(1,2)');
  assert.equal((await ordinary.play.run).ok,true);
  assert.deepEqual(ordinary.events,[{do:'click',x:1,y:2},{do:'off'}]);
});
test('stop releases immediately during a pending capture and ignores the eventual frame',async()=>{
  let finish,start;
  const gate=new Promise(resolve=>{finish=resolve;});
  const capturing=new Promise(resolve=>{start=resolve;});
  const w=run(forecast+'click(t.px,t.py)',{mutate:e=>{if(e.frame===3){start();return gate;}}});
  await capturing;
  const stopped=w.play.stop('test stop');
  assert.deepEqual(w.events,[{do:'off'}]);
  finish();
  assert.match((await stopped).why,/test stop/);
  assert.equal(w.frames.length,2);
  assert.deepEqual(w.events,[{do:'off'}]);
});
test('pause or focus loss during capture cancels the frame, takeover after a forecast invalidates it',async()=>{
  for(const key of ['paused','ending']){
    const w=run(forecast+'move(t.px,t.py)',{mutate:(e,w)=>{if(e.frame===3)w[key]=key==='paused'?true:'gone';}});
    await reject(w,/canceled|gone/);
    assert.equal(w.frames.length,2);
  }
  const w=run(forecast+'move(t.px,t.py)',{
    observe:(f,w)=>{if(f.frame===3)w.paused=true;},slept:w=>{w.paused=false;}
  });
  await reject(w,/expired|takeover|took over/);
});
test('a second takeover revokes a reselected view even with no intervening key or pointer input',async()=>{
  // The helper has already acknowledged off after the first takeover. Reusing
  // that acknowledgment must not skip clearing a new visual authorization.
  const w=run(first+'\n'+forecast+'click(t.px,t.py)',{
    observe:(f,w)=>{if(f.frame===1||f.frame===4)w.paused=true;},
    slept:w=>{w.paused=false;}
  });
  const r=await w.play.run;
  assert.equal(w.frames.length,4);
  assert.equal(w.frames[3].targets[0].state,'aim');
  assert.equal(r.ok,false,r.why);
  assert.match(r.why,/expired|takeover|took over/);
  assert.ok(w.events.length>0&&w.events.every(q=>q.do==='off'));
});
test('starting a new selection cannot replay a prior frame or extend the total reaction budget',async()=>{
  const repeated=run(first+'\n'+first+'\nclick(1,2)',{mutate:e=>{e.frame=1;}});
  await reject(repeated,/Stale game frame/);
  assert.equal(repeated.frames.length,1);
  const late=run(forecast.replace(',35)',',180)')+'wait(36)\nmove(t.px,t.py)');
  await reject(late,/expired/);
  assert.equal(late.frames[2].targets[0].horizonMs,185);
});
