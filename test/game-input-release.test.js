'use strict';
require('./helpers/seal');
const test = require('node:test');
const assert = require('node:assert/strict');
const {createPlay} = require('../src/plays');
const tick = () => new Promise(setImmediate);
const toPoint = (x,y) => ({x,y});
function play(source, hand) {
  let time = 0;
  return createPlay({source, hand, toPoint, now:()=>time, sleep:async ms=>{ time+=ms; }, eyes:async ({wait=0})=>({ok:true,frame:1,at:time+=wait,saw:[]})});
}
test('input release requires a positive final response',async()=>{
  for (const ack of [{},{ok:0},{ok:true,early:true},null,{ok:false}]) {
    const p=play('hold("a")', q=>q.do==='off'?ack:{ok:true});
    assert.equal((await p.run).releaseFailed,true); assert.equal(p.free,false);
  }
});
for (const [body,release] of [['press("a")','keyup'],['hold("a");release("a")','keyup'],['down(2,3);up()','up']]) {
  test('failed '+body+' release stops even inside a try block',async()=>{
    for (const fault of [()=>({ok:false}),()=>({ok:true,early:true}),()=>({}),()=>{throw Error('lost');}]) {
      const actions=[];
      const p=play('try {'+body+'} catch(e) {} click(1,2)', q=>{
        actions.push(q.do); return q.do===release?fault():{ok:true};
      });
      const result=await p.run;
      assert.equal(result.ok,false); assert.equal(p.free,true);
      assert.deepEqual(actions,[release==='up'?'down':'keydown',release,'off']);
    }
  });
}
test('handover stays busy until key, button and cleanup acknowledgments arrive',async()=>{
  for (const [source,delayed] of [['hold("a")','keydown'],['press("a")','keyup'],['down(2,3)','down'],['down(2,3);up()','up'],['hold("a")','off']]) {
    let done;
    const p=play(source,q=>q.do===delayed?new Promise(resolve=>{done=resolve;}):{ok:true});
    await tick(); assert.equal(typeof done,'function');
    const busy=!p.free; done({ok:true}); assert.equal((await p.run).ok,true);
    assert.equal(busy,true,delayed); assert.equal(p.free,true);
  }
});
test('repeated early acknowledgments stop inside the first dispatch deadline',async()=>{
  for (const step of [0,400]) {
    let t=0, n=0;
    const p=createPlay({source:'click(1,1)', toPoint,now:()=>t, hand:q=>{
      if (q.do==='off') return {ok:true};
      t+=step; return {ok:true,early:++n<6};
    }});
    assert.equal((await p.run).ok,false); assert.equal(n,step?2:3);
  }
});
const {EventEmitter}=require('node:events');
const {createHelperClient}=require('../src/helper-client');
const {createWinNative}=require('../src/native');
function fixture() {
  const log=[], killed=[];
  let child;
  function spawnFn(){
    const c=child=new EventEmitter();
    c.stdin=new EventEmitter(); c.stdout=new EventEmitter();
    c.stdin.write=s=>log.push(s.trim()?JSON.parse(s):'wake');
    c.stdin.end=()=>{}; c.kill=s=>killed.push(s);
    return c;
  }
  const h=createHelperClient({binPath:'fake',platform:'win32',platforms:['win32'],spawnFn});
  const native=createWinNative({scriptPath:'fake',helper:h});
  const answer=(fields={},id=log.at(-1).id)=>child.stdout.emit('data',JSON.stringify({ok:true,id,...fields})+'\n');
  return {h,native,answer,log,killed,crash:()=>child.emit('exit',1)};
}
test('teardown waits for any possibly held input, even while release is pending or failed',async()=>{
  for (const key of [false,true]) for (const kind of ['pending','failed','confirmed']) {
    const {h,answer,killed}=fixture();
    const start=h.request('hand',key?{do:'keydown',key:'s'}:{do:'down'});
    answer();await start;
    const end=h.request('hand',key?{do:'keyup',key:'s'}:{do:'off'}).catch(()=>null);
    if (kind!=='pending') answer({ok:kind==='confirmed'});
    h.stop(); await end;
    assert.equal(killed.length,kind==='confirmed'?1:0,kind);
  }
});
test('a queued action needs a current lease at helper dispatch, off stays ordered',async()=>{
  const {h,native,answer,log}=fixture();
  const busy=h.request('front');let live=true;
  const pending=native.hand({do:'click',x:3,y:4},()=>live).catch(e=>e.code);
  const off=native.hand({do:'off'});
  live=false;answer();await busy;
  if(log.at(-1).do==='click') answer();
  answer(); await off;
  assert.equal(await pending,'elsewhere');
  assert.deepEqual(log.map(q=>q.do||q.cmd),['front','off']);h.stop();
});
test('the helper replacement cannot confirm release or replay input from a crashed helper',async()=>{
  const {h,log,answer,crash}=fixture();
  const down=h.request('hand',{do:'down'});answer();await down;
  const busy=h.request('front').catch(()=>null);
  const queued=h.request('hand',{do:'click'});
  crash();await busy;
  if(log.at(-1).do==='click')answer();
  const off=h.request('hand',{do:'off'});
  if(log.at(-1).do==='off')answer();
  assert.equal((await queued).ok,false);assert.equal((await off).ok,false);
  assert.deepEqual(log.map(q=>q.do||q.cmd),['down','front']);h.stop();
});
test('a stale id-less reply cannot acknowledge an ordered stop during a Windows move',async()=>{
  const {h,log,answer}=fixture();
  const move=h.request('hand',{do:'move',ms:2000});
  const off=h.request('hand',{do:'off'});
  const woke=log.at(-1)==='wake';answer({},log[0].id);await move;
  let done=false;off.then(()=>{done=true;});
  answer({},null);await tick();const premature=done;
  answer();await off;h.stop();
  assert.equal(woke,true);assert.equal(premature,false);
});

const {computer,button}=require('./helpers/computer');
async function heldComputer(onRelease) {
  const events=[];
  const pc=computer({controls:[button('Next',100,100)],deps:{platform:'win32'},
    native:{eyes:()=>new Promise(()=>{}),hand:q=>{
      events.push(q.do);return q.do==='off'?onRelease():{ok:true};
    }}});
  await pc.begin('Play the game');
  const result=await pc.do('react',{when:'program',program:'hold("a");tell("running");next()'});
  assert.ok(result.ok,result.reason);return {pc,events};
}
test('a stopped session waits for cleanup and cannot overlap a new run',async()=>{
  let done,ended=false;
  const {pc,events}=await heldComputer(()=>new Promise(resolve=>{done=resolve;}));
  const end=pc.end().then(result=>{ended=true;return result;});await tick();
  const premature=ended;
  const next=await pc.loop.run({task:'again'}).catch(e=>e.code);
  done({ok:false}); const result=await end;
  assert.equal(premature,false);assert.equal(next,'busy');
  assert.equal(result.code,'release_failed');assert.deepEqual(events,['keydown','off']);
});
for (const [name,args] of [['react',{when:'program',off:true}],['click',{name:'Next'}],['react',{when:'program',program:'click(5,5)'}]]) {
  test('unconfirmed release blocks '+JSON.stringify(args),async()=>{
    const {pc,events}=await heldComputer(()=>({ok:false}));
    const action=await pc.do(name,args);const result=await pc.end();
    assert.equal(action.ok,false);assert.equal(result.code,'release_failed');
    assert.equal(pc.clicks(),0);assert.deepEqual(events,['keydown','off']);
  });
}

test('unconfirmed key or pointer down aborts before scripted recovery can move held input',async()=>{
  for(const body of ['down(1,2)','hold("w")','press("s")']){
    for(const ack of [{},{ok:false,code:'interrupted'},null]){
      const actions=[];
      const p=play('try {'+body+'} catch(e) {} click(3,4)', q=>{
        actions.push(q.do);
        return q.do.endsWith('down')?ack:{ok:true};
      });
      assert.equal((await p.run).ok,false);
      assert.deepEqual(actions.slice(1),['off']);assert.equal(p.free,true);
    }
  }
});
