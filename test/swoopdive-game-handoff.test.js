'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {computer,until,tick}=require('./helpers/computer');

const target=[244,184,30],player=[28,190,242],area=[0,0,199,99];
const goal=mode=>({when:'program',intent:{mode,area,target,...(mode==='follow'?{}:{player})},ms:30000});

// Run two actual live-loop programs against generated frames. Block the old
// sixth read even while the operator corrects the goal. The helper does not
// complete "off" until the test explicitly acknowledges it.
function rig(platform,cameraClock=false) {
  let index=0,flight=0,request,unblock,released=false;
  const events=[];
  const now=()=>(cameraClock?1000:pc.now())+flight;
  const native={eyes:async q=>{
    const p=q.ask[0].part;
    if(index===5&&!released)return new Promise(r=>{unblock=r;});
    flight+=16;
    const frame=++index,rgb=Buffer.alloc(p.sampleW*p.sampleH*3);
    const fill=(x,y,w,h,c)=>{
      for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)rgb.set(c,(j*p.sampleW+i)*3);
    };
    fill(23+2*frame,19+3*frame,11,11,target);
    fill(100,80,22,6,player);
    return {ok:true,at:now(),frame,gameWindow:'A',saw:[{...p,rgb:rgb.toString('base64')}]};
  },hand:async q=>{
    events.push({action:q.do,at:now(),frame:q.gameFrame});
    if(q.do==='off'&&!released)return new Promise(r=>{request=r;});
    return {ok:true};
  }};
  const pc=computer({native,deps:{platform,now}});
  return {pc,events,now,advance:ms=>{flight+=ms;},reads:()=>index,blocked:()=>!!unblock,off:()=>!!request,
    ack:(ok=true)=>{
      released=true;
      request?.({ok});
      unblock?.({ok:false,error:'canceled read'});
    }};
}
for(const [platform,mode] of [['darwin','catch-x'],['win32','follow']])
  test(platform+' motion correction releases immediately, waits for confirmation and reobserves',async()=>{
    const r=rig(platform),{pc,events}=r;
    try {
      await pc.begin('Catch the orange ball and switch on request');
      assert.ok((await pc.do('react',goal(mode))).ok);
      assert.ok(await until(r.blocked));
      const prior=events.length;
      assert.equal(events.at(-1).action,mode==='follow'?'move':'keydown');
      const invalid=await pc.do('react',goal('bad'));
      assert.equal(invalid.ok,false);
      assert.equal(events.length,prior);
      const start=r.now();
      const next=pc.do('react',goal(mode==='follow'?'catch-x':'follow'));
      assert.ok(await until(r.off));
      const off=events[prior];
      assert.equal(off.action,'off');
      assert.ok(off.at-start<100,'unnecessary wait '+(off.at-start));
      for(let i=0;i<8;i++)await tick();
      assert.equal(events.length,prior+1);
      assert.equal(r.reads(),5);
      r.ack();
      const reply=await next;
      assert.ok(reply.ok,JSON.stringify(reply));
      assert.equal(events[prior+1].action,mode==='follow'?'keydown':'move');
      assert.ok(events[prior+1].frame>=8);
    } finally {r.ack();await pc.end();}
  });
for(const reason of ['unconfirmed release','focus change','speaker interruption'])
  test('motion correction stops on '+reason+' during handoff',async()=>{
    const r=rig('darwin'),{pc,events}=r;
    try{
      await pc.begin('Steer the paddle towards the ball');
      assert.ok((await pc.do('react',goal('catch-x'))).ok);
      assert.ok(await until(r.blocked));
      const next=pc.do('react',goal('follow'));
      assert.ok(await until(r.off));
      if(reason==='focus change')pc.front={name:'Elsewhere',bundleId:'another',pid:11};
      if(reason==='speaker interruption')pc.loop.halt();
      r.ack(reason!=='unconfirmed release');
      const result=await next;
      if(reason==='unconfirmed release')assert.equal((await pc.run).code,'release_failed');
      else assert.equal(result.stale,true,JSON.stringify(result));
      assert.equal(r.reads(),5);
      assert.deepEqual(events.map(x=>x.action),['keydown','off']);
    } finally {r.ack();await pc.end();}
  });
for(const mode of ['follow','catch-x'])test(mode+' progress reads the current measurement without waiting for the next eye frame',async()=>{
  const r=rig('darwin',true),{pc,events}=r;
  try{
    await pc.begin('Describe the movement of the orange ball.');
    assert.ok((await pc.do('react',goal(mode))).ok);
    assert.ok(await until(r.blocked));
    const prior=events.slice();
    const check=async()=>{
      const count=pc.results.length;
      const reply=pc.do('react',{when:'program',goes:true});
      assert.ok(await until(()=>pc.results.length>count,1000),'progress waited for a new frame');
      const result=await reply;
      assert.ok(result.ok,JSON.stringify(result));
      assert.ok(pc.loop.playing());
      assert.equal(r.reads(),5);
      assert.deepEqual(events,prior);
      return result.note;
    };
    const fresh=await check();
    assert.match(fresh,/Observation 5 was 0 ms old/);
    assert.match(fresh,/Latest forecast.*moving .*projected/);
    r.advance(135);
    const stale=await check();
    assert.match(stale,/Waiting for a fresh observation/);
    assert.doesNotMatch(stale,/Latest forecast|projected/);
  } finally {r.ack();await pc.end();}
});
