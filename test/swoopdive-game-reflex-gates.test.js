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
test('a pointer ring must actually cover the split pixels of a previously tracked disk',()=>{
  const w=138,h=84,gold=[244,184,30,255],blue=[28,190,242,255],bg=[12,22,44,255];
  function trial({mode='follow',gap=false,duplicate=false,missing=false,shift=0,mixed=false}={}){
    const ref=createReflex('@motion/'+mode+'/gold',[],w,h);
    let plan;
    for(let f=0;f<=4;f++){
      const data=new Uint8ClampedArray(4*w*h);
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const ball=Math.hypot(i-30.5-8*f,j-39.5)<4;
        let c=ball?gold:bg;
        if(f===4) {
          // Exact same cut, including on the negative examples. Only a
          // visible pointer under the most recent aim may explain it.
          const d=Math.hypot(i-56.5,j-39.5);
          if(d>=7&&d<9)c=gap?bg:blue;
          if(mixed&&ball&&c===blue&&d<7.7)c=[138,186,133,255];
          if(duplicate&&Math.hypot(i-114,j-22)<4)c=gold;
          if(missing&&ball)c=bg;
        }
        data.set(c,4*(j*w+i));
      }
      plan=ref.observe({data,width:w,height:h,at:20*f+(f===4?shift:0)},true,7);
    }
    return plan;
  }
  for(const mixed of [true,false]){
    const plan=trial({mixed});
    assert.equal(plan.kind,'move');
    assert.ok(plan.x>=62&&plan.x<=67&&Math.abs(plan.y-39.5)<1);
  }
  for(const opts of [{mode:'tap'},{gap:true},{duplicate:true},{missing:true},{shift:32},{shift:123}])
    assert.equal(trial(opts).state,'hold',JSON.stringify(opts));
});
test('a high contrast cursor can cut a large disk, but cannot explain a second disk or unrelated ink',()=>{
  const W=138,H=84;
  for(const kind of ['edge','duplicate','other','blank']){
    const ref=createReflex('@motion/follow',[[0,0,W-1,H-1,211,19,23,255,67,71]],W,H);
    let plan;
    for(let i=0;i<5;i++){
      const data=new Uint8ClampedArray(W*H*4);
      for(let y=0;y<H;y++)for(let x=0;x<W;x++){
        const k=4*(y*W+x);
        const inside=Math.hypot(x+.5-38-4*i,y+.5-42)<15;
        const d=Math.hypot(x+.5-51,y+.5-42);
        let c=inside?[235,43,47]:[10,21,40];
        if(i===4){
          if(d>=7&&d<9)c=[28,190,242];
          if(d>=6.5&&d<7)c=kind==='other'?[206,92,57]:[206,63,73];
          if(kind==='blank'&&inside)c=[10,21,40];
          if(kind==='duplicate'&&Math.hypot(x-107,y-40)<13)c=[235,43,47];
        }
        data.set([...c,255],k);
      }
      plan=ref.observe({data,width:W,height:H,at:20*i},true,7);
    }
    if(kind==='edge')assert.equal(plan.kind,'move');
    else assert.equal(plan.state,'hold',kind);
  }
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
    assert.equal(last.targets[0].state,'aim');
    assert.equal(last.targets[0].vx,187.5);
    assert.equal(last.targets[0].vy,0);
    assert.match(v.summary(),/7 frames, 5 aims, 2 holds/);
    assert.match(v.summary(),/Latest forecast/);
    assert.match(v.summary(),/moving 188,0 picture units\/s/);
    const right=mode==='follow'?{do:'move',...point(last.advice.x,last.advice.y)}:{do:'keydown',key:'left'};
    assert.equal(v.valid(right),true,JSON.stringify(last.advice));
    assert.equal(v.valid({do:'keydown',key:'right'}),false);
    assert.equal(v.valid({...right,do:'click'}),false);
    assert.equal(v.valid({...right,x:3,y:4}),false);
    const lost=await v.gameView();
    assert.equal(lost.advice.state,'hold');
    assert.deepEqual(lost.targets,[{state:'hold',slot:0}]);
    assert.doesNotMatch(v.summary(),/Latest forecast/);
    assert.equal(v.releaseOnHold(),true);
    assert.equal(v.valid(right),false);
    for(let i=9;i<=13;i++)last=await v.gameView();
    assert.equal(v.valid(),true);
    t+=121;
    assert.equal(v.valid(),false);
  }
});
test('one early progress message while tracking continues, then stop prevents late input',async()=>{
  let t=1000,n=0,unblock;
  const pending=new Promise(resolve=>{unblock=resolve;});
  const actions=[];
  const {program,ms}=compileIntent({mode:'follow',area,target},2000);
  const play=createPlay({source:program,ms,now:()=>t,sleep:async dt=>{t+=dt;},
    toPoint:point,toSeen:a=>a,
    eyes:async q=>{t+=16;if(++n===5)await pending;return view(q.ask[0].part,n);},
    hand:async q=>{actions.push([q.do,n]);return {ok:true};}
  });
  try{
    await play.news(500);
    assert.equal(play.speaks,true);
    assert.equal(!!play.ended,false);
    assert.ok(n<=5);
    assert.ok(actions.some(([kind])=>kind==='move'));
    const report=play.report();
    assert.match(report,/Local tracking continues/);
    assert.equal(play.speaks,false);
  }finally{void play.stop('takeover');unblock();}
  await play.run;
  assert.ok(actions.every(([kind,id])=>kind==='off'||id<5));
  assert.equal(actions.at(-1)[0],'off');
  assert.doesNotMatch(play.report(),/Local tracking continues/);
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
test('superseded observations never count as delivered or trigger a retry on old pixels',async()=>{
  for(const mode of ['follow','tap','catch-x']) {
    let t=1000,n=0,dropped=null;
    const sent=[];
    const compiled=compileIntent({mode,area,target,...(mode==='catch-x'?{player}:{})},400);
    const play=createPlay({source:compiled.program,ms:compiled.ms,now:()=>t,sleep:async dt=>{t+=dt;},
      toPoint:point,toSeen:a=>a,eyes:async q=>{t+=16;return view(q.ask[0].part,++n);},
      hand:async q=>{
        if(!dropped){
          dropped=[q.do,n,q.x];
          return {ok:false,code:'newer_game_frame',delivered:false};
        }
        sent.push([q.do,n,q.x,q.key]);
        return {ok:true};
      }
    });
    const result=await play.run;
    assert.ok(result.ok,result.why);
    assert.ok(dropped);
    assert.equal(dropped[0],mode==='follow'?'move':mode==='tap'?'click':'keydown');
    assert.equal(sent[0][0],dropped[0]);
    assert.ok(sent[0][1]>dropped[1]);
    if(mode!=='catch-x')assert.notEqual(sent[0][2],dropped[2]);
    if(mode==='tap')assert.equal(sent.filter(([doIt])=>doIt==='click').length,1);
    // The target crosses the fixture's fixed paddle in the last frames.
    if(mode==='catch-x')assert.deepEqual(sent.filter(([doIt])=>doIt==='keydown').map(a=>a[3]),['left','right']);
    assert.equal(sent.at(-1)[0],'off');
  }
});
test('a late steering read releases before a single fresh capture and cannot hide a cut',async()=>{
  for(const kind of ['short','expired','repeat','twice','interrupted','cut','masked','late cut','gap','clock','release']){
    let t=1000,n=0,stopped=false;
    const calls=[],drops=[],frames=[];
    const {program,ms}=compileIntent({mode:'catch-x',area,target,player},550);
    const play=createPlay({source:program,ms,now:()=>t,sleep:async dt=>{t+=dt;},over:()=>stopped?'takeover':'',
      gameMap:{onDroppedSample:age=>drops.push(age)},toPoint:point,toSeen:a=>a,
      onGameFrame:f=>frames.push([n,f.advice.state]),
      eyes:async q=>{
        t+=16;n++;calls.push('frame '+n);
        const pic={...view(q.ask[0].part,n),at:t};
        if(n===5){
          t+=kind==='expired'?190:132;
          if(kind==='masked')pic.saw=[];
        }
        if(n===6){
          assert.equal(q.after,5);
          if(kind==='repeat')pic.frame=5;
          if(kind==='twice')t+=130;
          if(kind==='clock'){t-=35;pic.at=t;}
          if(kind==='gap'){t+=72;pic.at=t;}
        }
        if((n===5&&kind==='cut')||(n===6&&kind==='late cut'))
          pic.saw[0].rgb=Buffer.alloc(W*H*3,229).toString('base64');
        return pic;
      },hand:async(q,valid)=>{
        calls.push(q.do+' '+n);
        if(q.do==='keyup'&&n===5){
          if(kind==='interrupted')stopped=true;
          if(kind==='release')return {ok:false,code:'release_failed'};
        }
        if(q.do==='keydown')assert.ok(valid());
        return {ok:true};
      }});
    const result=await play.run;
    assert.ok(calls.includes('keydown 3'),kind);
    assert.ok(!frames.some(([i])=>i===5));
    assert.ok(!calls.includes('keydown 5'));
    if(kind==='short'){
      assert.equal(result.ok,true,result.why);
      assert.deepEqual(drops,[132]);
      assert.ok(calls.indexOf('keyup 5')>0&&calls.indexOf('keyup 5')<calls.indexOf('frame 6'));
      assert.deepEqual(frames.slice(4,6),[[6,'hold'],[7,'hold']]);
      assert.equal(calls.find(x=>x.startsWith('keydown ')&&x!=='keydown 3'),'keydown 8');
    }else{
      assert.ok(n<=6,kind);
      assert.equal(calls.filter(x=>x.startsWith('keydown ')).length,1,kind);
      if(kind.includes('cut'))assert.match(result.why,/scene cut/);
      if(kind==='gap')assert.match(result.why,/discontinuity/);
      if(['interrupted','masked','release','cut','expired'].includes(kind))assert.equal(n,5,kind);
    }
    assert.ok(calls.at(-1).startsWith('off '));
  }
});
test('an unsent expired move waits for new evidence, other expired commands still stop',async()=>{
  for(const [mode,stall,canRecover] of [['follow',121,true],['follow',155,true],['follow',181,false],
      ['follow',215,false],['tap',130,false],['catch-x',125,false]]){
    let t=1000,n=0,dropped=0,late=0;
    const moves=[];
    const {program,ms}=compileIntent({mode,area,target,...(mode==='catch-x'?{player}:{})},590);
    const play=createPlay({source:program,ms,now:()=>t,sleep:async dt=>{t+=dt;},
      gameMap:{onDroppedMove(){dropped++;}},
      onGameFrame:f=>{if(!late&&f.advice.state==='ready'){late=n;t+=stall;}},
      toPoint:point,toSeen:a=>a,eyes:async q=>{t+=16;return {...view(q.ask[0].part,++n),at:t};},
      hand:async(q,valid)=>{
        if(q.do!=='off'){
          assert.ok(valid());moves.push(n);
        }
        return {ok:true};
      }});
    const result=await play.run;
    assert.ok(late>0);
    assert.equal(dropped,canRecover?1:0,mode+' '+stall);
    if(canRecover){
      assert.ok(result.ok,result.why);
      assert.ok(moves.length>0&&moves.every(frame=>frame>=late+3));
    }else{
      assert.equal(moves.length,0);
      assert.match(result.why,/expired/);
    }
  }
});
test('a late explicit non-delivery discards the old lease before acquiring a new one',async()=>{
  for(const wait of [130,350]){
    let t=1000,n=0,skipped=0;
    const moves=[];
    const {program,ms}=compileIntent({mode:'follow',area,target},380);
    const play=createPlay({source:program,ms,now:()=>t,sleep:async dt=>{t+=dt;},
      toPoint:point,toSeen:a=>a,eyes:async q=>{t+=16;return {...view(q.ask[0].part,++n),at:t};},
      hand:async(q,valid)=>{
        if(q.do!=='move')return {ok:true};
        assert.ok(valid());
        if(!skipped){
          skipped=n;t+=wait;
          return {ok:false,code:'newer_game_frame',delivered:false};
        }
        moves.push(n);
        return {ok:true};
      }});
    const result=await play.run;
    assert.ok(result.ok,result.why);
    assert.ok(skipped>0);
    assert.ok(moves.every(frame=>frame>skipped));
    if(wait===130)assert.ok(moves.length>0);
    else assert.equal(moves.length,0);
  }
});
test('an uncertain acknowledgment or a context error still ends a motion goal',async()=>{
  for(const failure of [{ok:false,code:'newer_game_frame'},{ok:false,code:'elsewhere',delivered:false}]) {
    let t=1000,n=0;
    const sent=[];
    const {program,ms}=compileIntent({mode:'tap',area,target},400);
    const play=createPlay({source:program,ms,now:()=>t,sleep:async dt=>{t+=dt;},
      toPoint:point,toSeen:a=>a,eyes:async q=>{t+=16;return view(q.ask[0].part,++n);},
      hand:async q=>{sent.push(q.do);return q.do==='off'?{ok:true}:failure;}
    });
    const result=await play.run;
    assert.equal(result.ok,false);
    assert.deepEqual(sent,['click','off']);
  }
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
