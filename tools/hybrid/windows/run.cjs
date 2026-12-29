'use strict';
// A synthetic 320x180 task inside the fixture only. No desktop launcher,
// native monitor, input injection, accounts, provider, or image files.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:wait}=require('node:timers/promises');
const {verify,hash}=require('./extract.cjs');
const {createHelperClient}=require('../../../src/helper-client');
const {createWinNative}=require('../../../src/native');
const {createPlay}=require('../../../src/plays');
const {compileIntent}=require('../../../src/game-reflex');
const {decodeGameRGBA}=require('../../../src/game-pixels');
const {createGameTiming,distribution}=require('../../../src/latency');
const {neverWords}=require('../../../src/gate');

function launch(work,windows) {
  const cs=path.join(work,'motion.cs');
  const env={TEMP:work,TMP:work,TMPDIR:work};
  let exe,args=[];
  if(windows) {
    const root=process.env.SystemRoot;
    assert.ok(root && path.isAbsolute(root));
    Object.assign(env,{SystemRoot:root,windir:root});
    exe=path.join(work,'motion.exe');
    const compiler=path.join(root,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
    execFileSync(compiler,['/nologo','/noconfig','/target:exe','/platform:x64','/define:WINFORMS',
      '/codepage:65001','/unsafe+','/optimize+','/r:System.dll','/r:System.Core.dll','/r:System.Drawing.dll',
      '/r:System.Web.Extensions.dll','/r:System.Windows.Forms.dll','/out:'+exe,cs],
      {cwd:work,env,stdio:['ignore','inherit','inherit'],windowsHide:true,timeout:30000});
  } else {
    exe=process.env.SWOOPDIVE_TEST_PWSH;
    assert.ok(exe && path.isAbsolute(exe) && path.basename(exe)==='pwsh','Set SWOOPDIVE_TEST_PWSH for portable smoke');
    Object.assign(env,{HOME:work,CFFIXED_USER_HOME:work,DOTNET_CLI_HOME:work,PATH:'/usr/bin:/bin',
      LANG:'en_US.UTF-8',POWERSHELL_TELEMETRY_OPTOUT:'1',POWERSHELL_UPDATECHECK:'Off',DOTNET_EnableDiagnostics:'0',
      DOTNET_CLI_TELEMETRY_OPTOUT:'1'});
    args=['-NoLogo','-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop'; Add-Type -Path './motion.cs' -CompilerOptions '/unsafe','/optimize+'; [MotionFixture]::Main()"];
  }
  let child;
  const spawnFn=(name,argv,opts)=>{
    assert.equal(name,'fixture-only');assert.deepEqual(argv,[]);assert.ok(!child,'helper must not restart');
    child=spawn(exe,args,{cwd:work,env,stdio:opts.stdio,windowsHide:true});
    child.stderr.pipe(process.stderr,{end:false});
    return child;
  };
  const helper=createHelperClient({platform:'win32',platforms:['win32'],binPath:'fixture-only',spawnFn,startMs:20000});
  const native=createWinNative({helper,scriptPath:'fixture-only',spawnFn,leaveAsks:()=>true});
  async function close() {
    try {
      assert.ok(child && child.exitCode===null && !child.signalCode,'unexpected helper exit');
      child.ref();
      const done=once(child,'exit',{signal:AbortSignal.timeout(6000)});
      child.stdin.end();
      assert.deepEqual(await done,[0,null]);
    } finally { helper.stop(); }
  }
  return {native,close,fixture:(test,values)=>helper.call('fixture',{test,...values})};
}

const area=[80,65,399,244],pid=42;
const part={x:80,y:65,w:320,h:180,sampleW:320,sampleH:180};
const stamp=e=>({gameWindow:e.gameWindow,gameFrame:e.frame});
function center(pixels) {
  let n=0,x=0,y=0;
  for(let i=0;i<320*180;i++) {
    if(pixels[4*i]!==27 || pixels[4*i+1]!==217 || pixels[4*i+2]!==254)continue;
    n++;x+=i%320;y+=Math.floor(i/320);
  }
  return n?{x:x/n,y:y/n}:null;
}
function balanced(s) {
  assert.equal(s.board.held,false);
  assert.equal(s.board.duplicates,0);
  assert.equal(s.watching,false);
  assert.equal(s.owed,0);
  return s.board.events.map(x=>x.kind);
}
function movements(board) {
  const events=board.events.filter(e=>['keydown','down','move'].includes(e.kind));
  for(const e of events) {
    assert.ok(e.frame>0 && e.sample<=e.dispatch && e.dispatch<=e.received && e.received<=e.ack);
  }
  return {events:events.length,sampleToDispatchMs:distribution(events.map(e=>e.dispatch-e.sample)),
    sampleToEventMs:distribution(events.map(e=>e.received-e.sample)),
    sampleToHandlerReturnMs:distribution(events.map(e=>e.ack-e.sample)),
    over120AtEvent:events.filter(e=>e.received-e.sample>120).length,
    aimErrorPx:distribution(events.filter(e=>e.kind==='move').map(e=>e.errorPx))};
}

async function exercise({fixture,native},proof) {
  const label=proof.helper.backend;
  const read=(extra={})=>native.eyes({pid,game:true,after:-1,ask:[{part}],...extra});
  const command=(e,q={},valid=()=>true)=>native.hand({pid,game:true,...stamp(e),do:'keydown',key:'right',...q},valid);
  const off=()=>native.hand({do:'off',pid});
  const state=()=>fixture('state');
  const fault=value=>fixture('fault',{value});
  const reset=async(mode='still')=>{await off();await fixture('reset',{mode});};
  const down={do:'down',key:undefined,x:141,y:100};
  async function reject(name,operation,expected='elsewhere',message) {
    await assert.rejects(operation,err=>{
      assert.equal(err.code,expected,name+' '+err.message);
      if(message)assert.match(err.message,message);
      proof.refused.push({name,code:err.code,message:err.message});
      return true;
    },name);
  }

  const base=await read();
  assert.equal(base.gameWindow,'20000000000001');assert.ok(base.saw[0].rgbRows);
  const pixels=decodeGameRGBA(base.saw[0],320,180,new Uint8ClampedArray(320*180*4));
  const gold=4*(18*320+63);
  assert.deepEqual(Array.from(pixels.slice(gold,gold+3)),[255,184,34]);
  assert.deepEqual(center(pixels),{x:164,y:140});
  proof.firstBitmapSHA256=hash(pixels);pixels.fill(0);
  assert.equal(proof.firstBitmapSHA256,'d842d51e699e019cae523ecf7a198b768bf9324ff602641ce614c6e8941dcb27');
  // One acknowledged button pair, followed by pure refusal cases.
  await command(await read(),{...down,do:'click'});
  assert.deepEqual(balanced(await state()),['move','down','up']);
  await reset();
  await reject('wrong owner',read({pid:43}));
  await reject('extra region',read({ask:[{part},{part}]}),'bad_request');
  await reject('outside board',read({ask:[{part:{...part,x:81}}]}),'bad_request');
  await reject('invalid mask',read({mask:[{}]}),'no_frame');
  for(const name of ['blurAfter','resizeAfter','invisible','minimized','no_frame']) {
    await fault(name);
    await reject(name,read(),name==='no_frame'?'no_frame':'elsewhere');
    await fault('');
  }
  await fault('slowAfter');
  await reject('delayed post-capture check',read(),'elsewhere',/game capture expired/);
  await fault('');
  for(const name of ['mask','maskAfter','caller-mask']) {
    await fault(name==='caller-mask'?'':name);
    const e=await read(name==='caller-mask'?{mask:[{x:81,y:65,w:1,h:1}]}:{});
    assert.deepEqual(e.saw,[null]);
    assert.throws(()=>decodeGameRGBA(e.saw[0],320,180,pixels),/masked/);
    await reject('masked input '+name,command(e),'elsewhere',/no matching game sample/);
    proof.masks.push(name);await fault('');
  }
  const sample=await read();
  await read();
  await reject('superseded frame',command(sample));
  await reject('window token',command(await read(),{gameWindow:'20000000000002'}));
  await reject('invalid frame type',command(await read(),{gameFrame:'1'}));
  await reject('client validity',command(await read(),{},()=>false));
  const old=await read(),lateAt=performance.now();
  await wait(171);
  await reject('expired',command(old),'elsewhere',/sample expired/);
  proof.expiredWaitMs=performance.now()-lateAt;
  for(const [name,code] of [['switch'],['invisible'],['resize'],['shift'],['cover'],['canceled'],
      ['prompt','system_asks'],['protected','never'],['locked','locked']]) {
    const e=await read(); await fault(name);
    await reject('before delivery '+name,command(e,{...down,never:neverWords()}),code);
    await fault('');
  }
  assert.deepEqual(balanced(await state()),[]);
  await fault('cursor');
  await reject('pointer changed before down',command(await read(),down));
  assert.deepEqual(balanced(await state()),['move']);
  async function afterPause() {
    // The timer works unaided. Under a slow CI scheduler allow extra time,
    // checking only its state and preserving actual elapsed time in the log.
    const end=performance.now()+1800;
    await wait(300);
    let s=await state();
    while((s.board.held || s.owed) && performance.now()<end) { await wait(50);s=await state(); }
    return s;
  }
  for(const name of ['blur','invisible','resize']) {
    await reset();
    const button=name==='resize';
    await command(await read(),button?down:{});
    const {at}=await fault(name);
    // No requests during the stall. Only the production hold timer can release.
    const after=await afterPause();
    assert.deepEqual(balanced(after),button?['move','down','up']:['keydown','keyup']);
    assert.ok(after.lost);
    const delay=after.board.events.at(-1).received-at;
    assert.ok(delay>=0);
    proof.watchdog.push({name,lossToReleaseMs:delay,events:after.board.events});
    await fault('');
    await reject('latched '+name,read());
  }
  await reset();
  const renew=(e,extra={})=>read({gameWindow:e.gameWindow,after:e.frame,...extra});
  const lease=proof.lease={ms:150,ends:[]};
  function released(name,s,last,button=false) {
    assert.deepEqual(balanced(s),button?['move','down','up']:['keydown','keyup']);
    assert.ok(s.lost);
    const events=s.board.events;
    const age=events.at(-1).received-last;
    assert.ok(age>=lease.ms && Number.isFinite(age),'early game release');
    lease.ends.push({name,lastSample:last,age,events});
  }

  // With the window still focused, missing frames alone must end the hold.
  const held=await read();
  await command(held);
  const idle=await afterPause();
  proof.heldPastLease=idle.board.held;
  released('idle',idle,idle.board.events[0].sample);
  await reject('expired duplicate press',command(held),'elsewhere',/no matching game sample/);

  await reset();
  const drag=await read();
  await command(drag,down);
  await fixture('block');
  const stalled=reject('capture stalled during drag',renew(drag),'elsewhere',/game capture canceled/);
  try {
    const after=await afterPause();
    assert.ok(after.stalled && after.board.events.at(-1).captureBlocked);
    released('blocked',after,after.board.events[0].sample,true);
  } finally { await fixture('resume'); }
  await stalled;

  // New validated observations sustain an intentional hold without another
  // keydown. A duplicate request must not move the measured sample time.
  await reset();
  let view=await read();
  await command(view);
  const stamps=lease.stamps=[(await state()).stamp];
  for(let i=0;i<5;i++) {
    await wait(25);
    view=await renew(view);
    const s=await state();
    assert.ok(s.watching && s.board.held && s.frame===view.frame);
    assert.ok(s.stamp>stamps.at(-1));stamps.push(s.stamp);
  }
  assert.ok(stamps.at(-1)-stamps[0]>lease.ms);
  await wait(40);
  await command(view);
  assert.equal((await state()).stamp,stamps.at(-1));
  released('renewed',await afterPause(),stamps.at(-1));

  for(const [name,extra] of [['sequence',{after:-1}],['type',{}],['owner',{pid:43}],
      ['no token',{gameWindow:undefined}],['masked',{mask:[{x:80,y:65,w:1,h:1}]}]]) {
    await reset();
    const e=await read(); await command(e);
    if(name==='type')extra.after=String(e.frame);
    await reject('renewal '+name,renew(e,extra));
    assert.deepEqual(balanced(await state()),['keydown','keyup']);
  }

  // A scheduled command owns the same lock as the timer.
  await reset();
  const first=await read();await command(first);
  await reject('scheduled beyond hold',command(first,{when:Date.now()+1000}),'elsewhere',/hold expired/);
  const scheduled=await state();
  released('scheduled',scheduled,scheduled.board.events[0].sample);

  // The expiry path retains failed releases for the original repayment worker.
  await reset();await command(await read());
  await fixture('debt',{value:true});
  await wait(300);
  const limit=performance.now()+1500;
  let due=await state();
  while(!due.lost && performance.now()<limit) { await wait(50);due=await state(); }
  assert.ok(due.lost && !due.watching && due.board.held && due.owed===1 && due.denied>0);
  await reject('unconfirmed timer release',off(),'release_failed');
  await fixture('debt',{value:false});
  const recovered=await afterPause();
  assert.deepEqual(balanced(recovered),['keydown','keyup']);
  lease.expiryDebt={denied:due.denied,events:recovered.board.events};

  // The game timer must not take ownership of an ordinary job's key or button.
  await reset();
  const ordinary=kind=>fixture('ordinary',{kind});
  await ordinary('key');await ordinary('button');await wait(200);
  await reject('ordinary to game',command(await read()),'elsewhere',/ordinary inputs/);
  const normal=await state();
  assert.ok(normal.board.held && !normal.watching && !normal.lost);
  const began=performance.now();
  await native.hand({do:'keyup',key:'left',when:Date.now()+240});
  lease.ordinaryWaitMs=performance.now()-began;
  assert.ok(lease.ordinaryWaitMs>210,'ordinary release was shortened');
  await off();
  const done=await state();
  assert.deepEqual(balanced(done),['keydown','move','down','keyup','up']);
  lease.ordinary=done.board.events;
  await reset();await command(await read());
  await reject('game to ordinary',ordinary('button'),'elsewhere',/ended or changed/);
  assert.deepEqual(balanced(await state()),['keydown','keyup']);

  for(const button of [false,true]) {
    await reset();
    await command(await read(),button?down:{});
    await fixture('debt',{value:true});
    await reject('unconfirmed '+(button?'button':'key')+' release',off(),'release_failed');
    const during=await state();
    assert.ok(during.board.held && during.owed===1 && during.denied>0);
    const {at}=await fixture('debt',{value:false});
    const after=await afterPause();
    assert.deepEqual(balanced(after),button?['move','down','up']:['keydown','keyup']);
    proof.repaid.push({button,denied:during.denied,unblockToReleaseMs:after.board.events.at(-1).received-at,
      events:after.board.events});
  }
  console.log(label,'controls',JSON.stringify({refused:proof.refused.length,masks:proof.masks,
    watchdog:proof.watchdog.map(s=>s.lossToReleaseMs),repaid:proof.repaid.length,heldPastLease:proof.heldPastLease,
    expiries:lease.ends.map(e=>[e.name,e.age]),renewedMs:stamps.at(-1)-stamps[0],expiryDebt:due.denied,
    scheduledOrdinaryWaitMs:lease.ordinaryWaitMs,ordinaryHeldMs:lease.ordinary.at(-1).received-lease.ordinary[0].received}));

  // One exchange places the helper's Stopwatch on Node's monotonic clock.
  // Use the *start* of the bracket. This charges clock uncertainty against
  // freshness and never grants extra time. No retries or clock resets.
  const anchor=proof.clock={before:performance.now(),helper:(await fixture('clock')).at,after:performance.now()};
  assert.ok(Number.isFinite(anchor.helper) && anchor.helper>=0 && anchor.after>=anchor.before &&
    anchor.after-anchor.before<proof.deadlineMs,'invalid clock bracket');
  console.log(label,'clock',JSON.stringify(anchor));
  for(const trial of ['observe','masked','follow','catch-x','stop']) {
    const mode=trial==='stop'?'catch-x':trial==='masked'?'follow':trial;
    const goal=mode==='observe'?compileIntent({mode,area}):
      compileIntent({mode,area,target:'gold',leadMs:6,...(mode==='catch-x'?{player:'cyan'}:{})},
        mode==='follow'?2450:3600);
    await reset(mode==='observe'?'catch-x':mode);
    if(trial==='masked')await fault('maskAfter');
    const timing=createGameTiming({limit:512});
    const marks={},observations=[],dropped=[],samples=[];
    let pc,tag,latest,trace,pending,last,visible=0,armed=false,interruption;
    const watch=async()=>{
      const end=performance.now()+2200;
      try {
        while(!(await state()).stalled) {
          if(performance.now()>end)throw Error('capture did not stall');
          await wait(5);
        }
        pc.stop('test takeover');
        while(!marks.release) {
          if(performance.now()>end)throw Error('no release under blocked capture');
          await wait(5);
        }
        const heldState=await state();
        assert.equal(heldState.stalled,true);
        assert.deepEqual(balanced(heldState),['keydown','keyup']);
        proof.stop={cancelToReleaseAckMs:marks.release-marks.cancel,
          confirmedWhileCaptureBlocked:true,events:heldState.board.events};
      } finally { await fixture('resume'); }
    };
    pc=createPlay({
      source:goal.program,ms:goal.ms,now:()=>performance.now(),mark:k=>{marks[k]=performance.now();},
      toPoint:(x,y)=>({x:Math.round(x),y:Math.round(y)}),toSeen:p=>p,
      gameTiming:{begin(){trace=timing.begin();return trace;}},
      onGameFrame:f=>observations.push({frame:f.frame,ageMs:f.ageMs,state:f.advice?.state}),
      gameMap:{
        onDroppedSample:age=>dropped.push({age}),onDroppedMove:()=>dropped.push({move:true}),
        measurePracticeRGBA(data) {
          last=center(data);
          if(!last || !pending?.from)return;
          const {q,from}=pending;
          const dx=last.x-from.x,dy=last.y-from.y;
          const seen=q.key==='left'?dx< -1:q.key==='right'?dx>1:
            Math.hypot(dx,dy)>1 && Math.hypot(last.x+80-q.x,last.y+65-q.y)<=1;
          if(seen && pending.trace('visible')) { visible++;pending=null; }
          else if(performance.now()-pending.at>150)pending=null;
        }
      },
      eyes:async q=>{
        assert.deepEqual(q.ask,[{part}]);
        const stop=armed; armed=false;
        if(stop)await fixture('block');
        const requested=performance.now();
        const capture=native.eyes({...q,pid,gameWindow:tag});
        if(stop) {
          // The capture was in flight at stop. The native helper must now
          // reject its publication, in addition to rejecting old inputs.
          const refused=reject('delayed capture after stop',capture,'elsewhere',/game capture canceled/);
          interruption=Promise.all([refused,watch()]).then(()=>{
            Object.assign(proof.stop,{frameAtCancel:latest.frame,delayedCaptureRejected:true});
          });
          await interruption;
          throw Error('capture canceled');
        } else latest=await capture;
        if(tag)assert.equal(latest.gameWindow,tag);
        tag=latest.gameWindow;
        const received=performance.now(), wall=Date.now();
        const {frame,at:utc,fixtureTaken:taken,fixtureReply:reply}=latest;
        const projected=anchor.before+(taken-anchor.helper);
        samples.push({frame,requested,taken,reply,received,projected,utc,wall});
        // The entire exchange must admit a sample between request and receipt.
        // Never translate an impossible stamp, and retain the independent UTC
        // gross-skew check. Truly late samples still reach gameView's age guard.
        if(![taken,reply,utc].every(Number.isFinite) || taken<anchor.helper || reply<taken ||
            anchor.after+(taken-anchor.helper)<requested || anchor.before+(reply-anchor.helper)>received ||
            (Math.abs(wall-utc)>proof.deadlineMs && received-projected<=proof.deadlineMs))
          throw Error('Invalid motion sample clock');
        // Keep the UTC stamp in the receipt. The interpreter and native
        // lease use the same acquisition instant, never message arrival.
        return {...latest,at:projected};
      },
      hand:async(q,valid,mark)=>{
        const release=['off','keyup'].includes(q.do);
        if(!release) { assert.ok(valid());mark?.(); }
        const reply=await native.hand({...q,pid,...(release?{}:stamp(latest))},valid);
        if(!release && reply.ok) {
          pending={q,from:last,trace,at:performance.now()};
          if(trial==='stop' && q.do==='keydown')armed=true;
        }
        return reply;
      }
    });
    const result=await pc.run;
    if(interruption)await interruption;
    const final=await state();
    const board=final.board;
    const row={trial,result,observations,dropped,samples,visible,board,pipeline:timing.report(),metrics:movements(board)};
    proof.trials.push(row);
    const wallAnomalies=samples.filter((s,i)=>s.utc>s.wall || s.wall-s.utc>proof.deadlineMs ||
      (i>0 && s.utc<=samples[i-1].utc));
    console.log(label,'trial',JSON.stringify({trial,result,frames:observations.length,
      samples:samples.length,wallAnomalies:wallAnomalies.length,firstAnomaly:wallAnomalies[0],
      lastSamples:result.ok?undefined:samples.slice(-2),
      dropped:dropped.length,visible,correct:board.correct,moves:board.moves,hits:board.hits,chances:board.chances,
      ...row.metrics}));
    const kinds=balanced(final);
    if(trial==='stop') {
      assert.ok(interruption && proof.stop);
      assert.equal(result.ok,false);assert.equal(result.why,'test takeover');
      await reject('input after stop',command(latest),'elsewhere',/no matching game sample/);
      assert.deepEqual(balanced(await state()),['keydown','keyup']);
    } else if(trial==='masked') {
      assert.equal(result.ok,false);assert.match(result.why,/masked/);assert.deepEqual(kinds,[]);
    } else if(trial==='observe') {
      assert.ok(result.ok,result.why);assert.equal(observations.length,7);
      assert.match(result.why,/gold compact/);assert.match(result.why,/cyan horizontal bar 244,228 37x7/);
      assert.deepEqual(kinds,[]);
    } else {
      assert.ok(result.ok,result.why);assert.ok(observations.length>6 && visible>0);
      assert.equal(kinds.filter(k=>k==='keydown').length,kinds.filter(k=>k==='keyup').length);
      assert.ok(mode==='follow'?board.correct>0 && board.hiddenFrames>0:board.chances>0 && kinds.includes('keydown'));
    }
  }
  await off();
  assert.equal(proof.refused.length,46);
  console.log(label,'takeover',JSON.stringify({refusals:proof.refused.length,...proof.stop}));
}

async function main() {
  const [flag,dir,...extra]=process.argv.slice(2);
  assert.ok(['--winforms','--portable'].includes(flag) && dir && !extra.length,'--winforms|--portable NEW_DIRECTORY');
  const windows=flag==='--winforms';
  assert.equal(windows,process.platform==='win32','Windows requires its own hidden form. Portable mode is separate.');
  if(windows)assert.equal(process.arch,'x64');
  const {compiled,audit}=verify();
  const work=path.resolve(dir);
  fs.mkdirSync(work,{mode:0o700});
  fs.writeFileSync(path.join(work,'motion.cs'),compiled,{flag:'wx'});
  const proof={passed:false,mode:flag,host:process.platform,arch:process.arch,node:process.version,
    startedUTC:new Date().toISOString(),audit,units:'ms',deadlineMs:120,
    scope:'Self-generated pixels only. Fixture foreground, geometry, masks and in-process events. No desktop automation.',
    refused:[],masks:[],watchdog:[],repaid:[],trials:[]};
  const out=path.join(work,'proof.json');
  try {
    const client=launch(work,windows);
    try {
      const hello=await client.fixture('hello');
      assert.equal(hello.bits,64);assert.equal(hello.owner,pid);
      assert.equal(hello.backend,windows?'windows-x64-hidden-winforms':'portable-managed-array');
      proof.helper=hello;
      console.log('Motion helper',JSON.stringify(hello),audit.extractedSHA256);
      await exercise(client,proof);
    } finally { await client.close(); }
    proof.passed=true;
  } catch(e) { proof.failure=String(e.message).slice(0,200);throw e; }
  finally {
    proof.finishedUTC=new Date().toISOString();
    fs.writeFileSync(out,JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
    console.log('Motion study',proof.passed?'passed':'failed','SHA256',hash(fs.readFileSync(out)));
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
