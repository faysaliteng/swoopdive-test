'use strict';
// A separate client owns the whole board, drawing it into Xvfb. No global
// mouse, keyboard or desktop grabs are part of this test.
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {once}=require('node:events');
const {setTimeout:wait}=require('node:timers/promises');
const {createLinuxNative}=require('../../../src/native');
const {createPlay}=require('../../../src/plays');
const {compileIntent}=require('../../../src/game-reflex');
const {neverWords}=require('../../../src/gate');
const {createGameTiming,distribution}=require('../../../src/latency');
const {decodeGameRGBA}=require('../../../src/game-pixels');

function center(rgba) {
  let n=0,x=0,y=0;
  for(let i=0;i<320*180;i++){
    if(rgba[4*i]!==27 || rgba[4*i+1]!==217 || rgba[4*i+2]!==254)continue;
    n++;x+=i%320;y+=Math.floor(i/320);
  }
  return n ? {x:x/n,y:y/n} : null;
}

async function main(){
  assert.equal(process.platform,'linux');
  assert.equal(process.env.SWOOPDIVE_LAB,'private-xvfb');
  const bin=path.resolve(process.argv[2]);
  const child=spawn('/usr/bin/python3',['-I','-B',path.join(__dirname,'board.py')],{stdio:['pipe','pipe','inherit']});
  const lines=readline.createInterface({input:child.stdout})[Symbol.asyncIterator]();
  async function ask(line) {
    if(line)child.stdin.write(line+'\n');
    const reply=await lines.next();
    assert.ok(!reply.done,'X11 board exited');
    return JSON.parse(reply.value);
  }
  let native;
  try {
    const {pid,window,area}=await ask();
    assert.equal(pid,child.pid);
    assert.deepEqual(area,[80,65,399,244]);
    process.env.SWOOPDIVE_X11_GAME=pid+':'+window;
    native=createLinuxNative({bin,leaveAsks:()=>true});
    const part={x:80,y:65,w:320,h:180,sampleW:320,sampleH:180};
    const read=(extra={})=>native.eyes({pid,game:true,after:-1,ask:[{part}],...extra});
    const hand=(e,extra={})=>native.hand({pid,game:true,gameWindow:e.gameWindow,gameFrame:e.frame,
      do:'keydown',key:'right',...extra},()=>true);
    const off=async()=>check(await native.hand({do:'off',pid}));
    function check(reply) {
      assert.equal(reply.ok,true,String(reply.code)+' '+reply.error);
      return reply;
    }
    const blocked=[];
    const refusals={
      owner:['game_unavailable'],private:['game_private'],clipped:['game_covered'],key:['game_key'],
      window:['game_stale'],frame:['game_number'],boundary:['game_number'],button:['game_input'],
      incomplete:['game_stale'],privateClick:['game_private'],switch:['game_focus'],
      cover:['game_focus','game_covered'],move:['game_covered','game_changed'],title:['game_changed'],
      expired:['game_stale'],replay:['game_stale'],watchdog:['game_sequence']
    };
    async function denied(operation,why) {
      // The public adapter rejects a failed native reply. A transport
      // failure, a disconnected helper or an unrelated exception is fatal.
      await assert.rejects(operation,error=>{
        assert.ok(refusals[why].includes(error.code),why+' refused for '+error.code);
        blocked.push([why,error.code]);
        return true;
      },'unblocked '+why);
    }
    const base=check(await read());
    assert.ok(base.gameWindow && base.frame>0);
    const pixels=decodeGameRGBA(base.saw[0],320,180,new Uint8ClampedArray(320*180*4));
    assert.deepEqual(center(pixels),{x:164,y:140});
    assert.deepEqual(Array.from(pixels.slice(4*(320*18+63),4*(320*18+63)+3)),[255,184,34]);
    assert.ok(base.saw[0].rgbRows);
    pixels.fill(0);
    await off();
    await denied(read({pid:pid+1}),'owner');
    await denied(read({mask:[{x:80,y:65,w:1,h:1}]}),'private');
    await denied(read({ask:[{part:{...part,x:81}}]}),'clipped');
    for (const [label,extra] of Object.entries({
      owner:{pid:pid+1},key:{key:'return'},window:{gameWindow:'another'},
      frame:{gameFrame:0},boundary:{do:'move',x:400,y:65},button:{do:'down',x:100,y:100},
      incomplete:{game:false},privateClick:{do:'click',x:250,y:170,never:'practice'}
    })) await denied(hand(check(await read()),extra),label);
    for(const action of ['switch','cover','move','title']){
      const e=check(await read());
      check(await ask(action));
      await denied(hand(e),action);
      const t=await ask('result');
      assert.equal(t.press+t.elsewhere+t.moves+t.held,0);
      check(await ask('still'));
    }
    for(const action of ['move','click']){
      const observed=check(await read());
      check(await ask('erase'));
      const r=await hand(observed,{do:action,x:143,y:83,never:neverWords()});
      assert.ok(r.ok===false && r.delivered===false && r.code==='newer_game_frame' &&
        r.superseded===observed.frame && r.gameWindow===observed.gameWindow);
      blocked.push(['disappeared '+action,r.code]);
      await denied(hand(observed),'replay');
      const scores=await ask('result');
      assert.equal(scores.moves+scores.taps+scores.ups+scores.press+scores.elsewhere,0);
      check(await ask('still'));
    }
    const late=check(await read());
    await wait(167);
    await denied(hand(late),'expired');
    const one=check(await read());
    check(await hand(one));
    await denied(hand(one),'replay');
    let t=await ask('result');
    assert.equal(t.press,1);
    assert.equal(t.release,1);
    assert.equal(t.held+t.elsewhere,0);
    await off();
    check(await ask('still'));
    check(await hand(check(await read()),{do:'click',x:143,y:83,never:neverWords()}));
    await off();
    t=await ask('result');
    assert.equal(t.taps,1);
    assert.equal(t.ups,1);
    check(await ask('still'));
    const e=check(await read());
    check(await hand(e));
    check(await ask('switch'));
    // No calls to the helper during this simulated stall.
    await wait(325);
    t=await ask('result');
    assert.equal(t.held+t.elsewhere+t.nonlocal_input,0);
    assert.equal(t.press,1);
    assert.equal(t.release,1);
    assert.ok(t.pairs[0]<=300,'release was late');
    await denied(read({after:e.frame,gameWindow:e.gameWindow}),'watchdog');
    await off();
    console.log('LAB X11 guards '+JSON.stringify({blocked,releaseMs:t.pairs[0]}));

    // Inspect the moving drawing client through the production compiler,
    // decoder and real window helper, with no input capability for this run.
    {
      check(await ask('catch-x'));
      const goal=compileIntent({mode:'observe',area});
      let tag,frames=0;
      const pc=createPlay({
        source:goal.program,ms:goal.ms,now:Date.now,
        toPoint:(x,y)=>({x:Math.round(x),y:Math.round(y)}),toSeen:p=>p,
        eyes:async q=>{
          assert.deepEqual(q.ask,[{part}]);
          const frame=check(await native.eyes({...q,pid,gameWindow:tag}));
          if(tag)assert.equal(tag,frame.gameWindow);
          tag=frame.gameWindow;
          frames++;
          return frame;
        },
        hand:async q=>{assert.equal(q.do,'off');return off();}
      });
      const result=await pc.run,score=await ask('result');
      console.log('LAB X11 survey '+JSON.stringify({result,score,frames}));
      assert.ok(result.ok,result.why);
      assert.equal(frames,7);
      assert.match(result.why,/Observed 7 frames/);
      assert.match(result.why,/gold compact/);
      assert.match(result.why,/cyan horizontal bar 244,228 37x7/);
      assert.equal(score.press+score.release+score.moves+score.taps+score.ups+score.nonlocal_input+score.elsewhere,0);
    }
    for(const mode of ['follow','catch-x']) {
      const ms=mode==='follow'?4200:6100;
      const goal=compileIntent({mode,area,target:'gold',leadMs:6,...(mode==='catch-x'?{player:'cyan'}:{})},ms);
      const timing=createGameTiming({limit:768});
      const delays=[],dispatch=[],reports=[];
      let tag,frame,frames=0,held=0,visible=0,last,trace,pending;
      check(await ask(mode));
      const pc=createPlay({
        source:goal.program,ms,now:Date.now,
        toPoint:(x,y)=>({x:Math.round(x),y:Math.round(y)}),toSeen:p=>p,
        onGameFrame:f=>{frames++;if(f.advice.state!=='ready')held++;},
        gameTiming:{begin(){trace=timing.begin();return trace;}},
        gameMap:{measurePracticeRGBA(p){
          last=center(p);
          if(!pending || !last || !pending.before)return;
          const {q,before}=pending,dx=last.x-before.x,dy=last.y-before.y;
          const changed=q.key==='left'?dx< -1:q.key==='right'?dx>1:
            Math.hypot(dx,dy)>1 && Math.hypot(last.x+80-q.x,last.y+65-q.y)<=1;
          if(changed && pending.trace('visible')){visible++;pending=null;}
          else if(performance.now()-pending.at>150)pending=null;
        }},
        eyes:async q=>{
          assert.deepEqual(q.ask,[{part}]);
          const e=check(await native.eyes({...q,pid,gameWindow:tag}));
          if(tag)assert.equal(tag,e.gameWindow);
          tag=e.gameWindow;frame=e.frame;
          return e;
        },
        hand:async(q,valid,mark)=>{
          const release=['off','keyup'].includes(q.do);
          if(!release){assert.ok(valid());mark?.();}
          const reply=await native.hand({...q,pid,...(release?{}:{gameWindow:tag,gameFrame:frame})},valid);
          if(!release && reply.ok){
            assert.ok(Number.isFinite(reply.sampleToDispatchMs) && reply.sampleToDispatchMs>=0 && reply.sampleToDispatchMs<=120);
            assert.ok(Number.isFinite(reply.sampleToAckMs) && reply.sampleToAckMs>=reply.sampleToDispatchMs);
            dispatch.push(reply.sampleToDispatchMs);
            delays.push(reply.sampleToAckMs);
            pending={q,before:last,trace,at:performance.now()};
          }
          if(!reply.ok)reports.push(reply.code);
          return reply;
        }
      });
      const result=await pc.run;
      const score=await ask('result');
      const record={mode,ok:result.ok,reason:result.why,frames,held,visible,reports,
        captureToDispatchMs:distribution(dispatch),captureToAckMs:distribution(delays),pipeline:timing.report(),score};
      console.log('LAB X11 trial '+JSON.stringify(record));
      assert.ok(result.ok,String(result.why));
      assert.ok(reports.every(code=>code==='newer_game_frame'));
      assert.equal(score.held+score.elsewhere+score.nonlocal_input+score.duplicates,0);
      assert.equal(score.press,score.release);
      assert.ok(frames>6 && visible>0);
      assert.ok(mode==='follow' ? score.correct>0 : score.press>0 && score.chances>0);
    }
    console.log('LAB X11 fixture passed');
  } finally{
    if(native)native.stop();
    if(child.exitCode===null && !child.signalCode) {
      const done=once(child,'exit');
      child.stdin.end('quit\n');
      await done;
    }
  }
}

main().catch(e=>{console.error(e);process.exitCode=1;});
