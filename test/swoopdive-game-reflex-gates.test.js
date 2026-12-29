'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGameView}=require('../src/game-view');
const {createPlay}=require('../src/plays');
const {compileIntent,createReflex,schema}=require('../src/game-reflex');
const W=200,H=100,area=[0,0,W-1,H-1],target=[233,176,35],player=[28,187,218];
const args=mode=>[...area,[],4,(mode==='follow'?[target]:[target,player]).map(c=>[...area,...c,...c]),'@motion/'+mode];
const point=(x,y)=>({x:Math.round(x),y:Math.round(y)});
function view(part,n,{hidden=false,duplicate=false,jump=false,mark=target,paddle=player}={}) {
  const b=Buffer.alloc(W*H*3);
  function paint(x,y,w,h,rgb) {
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)b.set(rgb,3*(j*W+i));
  }
  if(!hidden)paint(jump?128-n*5:31+n*3,jump?81:33,8,8,mark);
  if(duplicate)paint(134,20,7,8,target);
  paint(90,81,20,8,paddle);
  // A fast bystander, with changes of direction, must not grant an
  // otherwise missing lock. Nor may it steal a valid color lock.
  paint(166+(n%2)*10,7+n%20,10,9,[112,55,147]);
  return {ok:true,frame:n,at:1000+16*n,saw:[{...part,rgb:b.toString('base64')}]};
}
test('named intents keep the area, one-frame lease and ambiguity checks through the interpreter',async()=>{
  const compiled=compileIntent({mode:'catch-x',area,target:'gold',player:'cyan'},410);
  assert.ok(compiled.program.includes('[],30,[],"@motion/catch-x/gold/cyan"'));
  let t=1000,n=0;
  const commands=[];
  const play=createPlay({source:compiled.program,ms:compiled.ms,now:()=>t,sleep:async dt=>{t+=dt;},
    toPoint:point,toSeen:a=>a,eyes:async q=>{
      t+=16;n++;
      const pic=view(q.ask[0].part,n,{duplicate:n===7,hidden:n===8,
        mark:n%2?[248,187,13]:[190,153,49],paddle:n%2?[29,190,242]:[35,212,239]});
      return {...pic,at:t};
    },hand:async q=>{commands.push([q.do,n,q.key]);return {ok:true};}
  });
  const result=await play.run;
  assert.ok(result.ok,result.why);
  assert.deepEqual(commands[0],['keydown',3,'left']);
  assert.deepEqual(commands[1].slice(0,2),['keyup',7]);
  assert.ok(commands.some(([k,id])=>k==='keydown'&&id>=11));
  assert.ok(commands.every(([k,id])=>k!=='keydown'||id<7||id>=11));
  assert.equal(commands.at(-1)[0],'off');
});
test('only enumerated nonoverlapping labels can compile, including a direct game profile',()=>{
  const base={mode:'catch-y',target:'gold',player:'cyan',area};
  for(const s of [{player:'gold'},{player:'orange'},{player:'yellow'},{player:target},
       {target:'refuse'},{target:'gold/cyan'},{target:'constructor'},{target:'__proto__'},
       {target:'gold"); press("space");'},{target:'cyan',player:'blue'},{tolerance:2},{mode:'follow'}])
    assert.throws(()=>compileIntent({...base,...s}));
  for(const suffix of ['catch-x/gold','catch-x/gold/orange','follow/gold/blue','tap/silver','jump/pink/','jump/red/red'])
    assert.throws(()=>createReflex('@motion/'+suffix,[],W,H));
  assert.throws(()=>createReflex('@motion/tap/gold',[[...area,...target,...target]],W,H));
  assert.ok(schema.properties.target.anyOf[1].enum.includes('gold'));
});
test('named goals wait on grey, dark, stationary and transparent evidence, then reacquire',()=>{
  const tracker=createReflex('@motion/follow/red',[],W,H);
  let at=1000;
  function read(x,rgb=[247,47,38,255]){
    const data=new Uint8ClampedArray(W*H*4);
    for(let i=0;i<64;i++)data.set(rgb,4*((52+(i>>3))*W+x+i%8));
    at+=16;
    return tracker.observe({data,width:W,height:H,at},true,10);
  }
  for(const c of [[240,213,211,255],[90,0,0,255],[255,0,0,45],[230,31,37,255]]){
    for(let i=0;i<5;i++)assert.equal(read(c[1]===31?40:32+i*2,c).state,'hold');
  }
  let last;
  for(let i=1;i<=5;i++)last=read(40+i*2);
  assert.equal(last.kind,'move');
  assert.equal(read(52,[239,55,33,0]).state,'hold');
  assert.equal(read(54).state,'hold');
});
test('a reflex authorizes only the current advice, and no movement after a duplicate or stale observation',async()=>{
  for(const mode of ['follow','catch-x']) {
    let n=0,t=1000;
    const v=createGameView({point,toSeen:a=>a,active:()=>true,now:()=>t,capture:async q=>{
      n++;t+=16;return view(q.ask[0].part,n,{duplicate:n===8});
    }});
    let last=await v.gameView(...args(mode));
    assert.equal(v.valid(),false);
    for(let i=2;i<=7;i++)last=await v.gameView();
    const right=mode==='follow'?{do:'move',...point(last.advice.x,last.advice.y)}:{do:'keydown',key:'left'};
    assert.equal(v.valid(right),true,JSON.stringify(last.advice));
    assert.equal(v.valid({do:'keydown',key:'right'}),false);
    assert.equal(v.valid({...right,do:'click'}),false);
    assert.equal(v.valid({...right,x:3,y:4}),false);
    const lost=await v.gameView();
    assert.equal(lost.advice.state,'hold');
    assert.equal(v.releaseOnHold(),true);
    assert.equal(v.valid(right),false);
    for(let i=9;i<=13;i++)last=await v.gameView();
    assert.equal(v.valid(),true);
    t+=121;
    assert.equal(v.valid(),false);
  }
});
test('a short loss releases steering first, then reacquires without a model round trip',async()=>{
  let t=1000,n=0;
  const actions=[];
  const compiled=compileIntent({mode:'catch-x',area,target,player},450);
  const play=createPlay({source:compiled.program,ms:compiled.ms,now:()=>t,sleep:async dt=>{t+=dt;},
    toPoint:point,toSeen:a=>a,
    eyes:async q=>{t+=16;return view(q.ask[0].part,++n,{hidden:n>=7&&n<11});},
    hand:async q=>{actions.push([q.do,n]);return {ok:true};}
  });
  const result=await play.run;
  assert.ok(result.ok,result.why);
  assert.deepEqual(actions.slice(0,2),[['keydown',3],['keyup',7]]);
  assert.ok(actions.some(([k,id])=>k==='keydown'&&id>=13));
  assert.ok(actions.every(([k,id])=>k!=='keydown'||id<7||id>=13));
  assert.equal(actions.at(-1)[0],'off');
});
test('jump never requests an extra screen outside the selected area to time release',async()=>{
  let t=1000,n=0;
  const actions=[];
  const compiled=compileIntent({mode:'jump',area,target,player},320);
  const play=createPlay({source:compiled.program,ms:compiled.ms,now:()=>t,sleep:async dt=>{t+=dt;},
    toPoint:point,toSeen:a=>a,
    eyes:async q=>{
      assert.equal(q.game,true);
      assert.equal(q.ask.length,1);
      t+=16;
      return {...view(q.ask[0].part,++n,{jump:true}),at:t};
    },hand:async q=>{actions.push([q.do,q.key,t]);return {ok:true};}
  });
  const result=await play.run;
  assert.ok(result.ok,result.why);
  assert.equal(actions[0][0],'keydown');
  assert.equal(actions[0][1],'space');
  assert.equal(actions[1][0],'keyup');
  assert.ok(actions[1][2]-actions[0][2]>=22);
  assert.equal(actions.at(-1)[0],'off');
});
