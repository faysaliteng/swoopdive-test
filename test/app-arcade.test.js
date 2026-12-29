'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {EventEmitter}=require('node:events');
const {createArcade,snakeRequest}=require('../app/lib/arcade');
const choice={level:2,goal:30,confirmed:true};
function rig() {
  const x={starts:[],events:[],shown:0,blocked:false,closed:[]};
  const executable=path.resolve('example', 'MacOS','SwoopDive');
  const snake=createArcade({
    platform:'darwin',executable,
    available:name=>name===path.join(path.dirname(executable),'swoopdive-play'),
    busy:()=>x.blocked,
    notify:s=>x.events.push(s),show:()=>x.shown++,
    spawn:(file,args,options)=>{
      const task=new EventEmitter();
      task.stdout=new EventEmitter();
      task.kill=sig=>x.closed.push(sig);
      x.starts.push({file,args,options,task});
      return task;
    }
  });
  return Object.assign(x,{snake});
}
test('Only explicit requests offer the local game and never open the website',()=>{
  const x=rig();
  for(const s of ['Play Snake','could you play the snake game and win it?','play snake on playsnake.org','Win at Snake'])assert.equal(x.snake.offer(s).ok,true);
  for(const s of ['do not play snake','write a Snake app','start snake and click Download','visit https://example.com','play a game','play serpent',{},null])assert.equal(snakeRequest(s),false);
  assert.equal(x.shown,4);
  assert.equal(x.starts.length,0);
});
test('Rejects an unconfirmed game, a busy application and unsupported capabilities',()=>{
  const x=rig();
  for(const p of [{},undefined,{...choice,level:-1},{...choice,level:3},{...choice,goal:1},{...choice,confirmed:false},{...choice,goal:'30'}])
    assert.equal(x.snake.start(p).ok,false);
  x.blocked=true;
  assert.equal(x.snake.start(choice).ok,false);
  assert.equal(x.starts.length,0);
  assert.equal(createArcade({platform:'linux'}).start(choice).ok,false);
});
test('Single private window has a fixed executable and arguments, no ambient keys, and current-session events only',()=>{
  const x=rig();
  assert.equal(x.snake.start({...choice,url:'https://example.com',shell:true}).ok,true);
  assert.equal(x.snake.start(choice).ok,false);
  const a=x.starts[0];
  assert.equal(path.basename(a.file),'swoopdive-play');
  assert.deepEqual(a.args,['2','600','30']);
  assert.equal(a.options.shell,false);
  assert.ok(Object.keys(a.options.env).every(k=>['PATH','HOME','TMPDIR','LANG','CFFIXED_USER_HOME'].includes(k)));
  const sample=JSON.stringify({step:10,apples:1,length:3,secret:'ignored'})+'\n';
  a.task.stdout.emit('data',Buffer.from(sample.slice(0,5)));
  a.task.stdout.emit('data',Buffer.from(sample.slice(5)));
  assert.equal(x.snake.state().food,1);
  assert.equal(x.snake.state().secret,undefined);
  x.snake.stop();x.snake.stop();
  assert.deepEqual(x.closed,['SIGTERM']);
  assert.equal(x.snake.start(choice).ok,false);
  a.task.emit('close');
  assert.equal(x.snake.state().result,'stopped');
  assert.equal(x.snake.start(choice).ok,true);
  a.task.stdout.emit('data',sample);
  assert.equal(x.snake.state().food,0);
  x.starts[1].task.emit('close');
  assert.equal(x.snake.state().result,'helper exited');
});
test('late-board goals have a fixed 15 minute ceiling and always require confirmation',()=>{
  for(const goal of [250,300,312]){
    const x=rig();
    assert.equal(x.snake.start({...choice,goal,confirmed:false}).ok,false);
    assert.equal(x.snake.start({...choice,goal}).ok,true);
    assert.deepEqual(x.starts[0].args,['2','900',String(goal)]);
    x.snake.stop();x.starts[0].task.emit('close');
  }
  for(const goal of [201,311,313,Infinity])assert.equal(rig().snake.start({...choice,goal}).ok,false);
});
test('Only bounded, internally consistent terminal counts can report a target reached',()=>{
  const report={steps:245,apples:30,length:32,local:true,confirmedTurns:45,wrongTurns:2,pendingTurn:false,
    arrowPairs:47,speed:'Python',result:'target reached',captureToKeyMs:{p95:3.14}};
  for(const [edit,result] of [[{},'target reached'],[{apples:2},'invalid helper report'],[{wrongTurns:0},'invalid helper report'],
      [{local:false},'invalid helper report'],[{speed:'Worm'},'invalid helper report'],[{steps:-1},'invalid helper report']]){
    const x=rig();x.snake.start(choice);
    const task=x.starts[0].task;
    task.stdout.emit('data',JSON.stringify({...report,...edit})+'\n');task.emit('close');
    assert.equal(x.snake.state().result,result);
    if(result==='target reached')assert.equal(x.snake.state().p95,3.14);
  }
});
test('Unframed output and broken pipes stop the helper and release admission after close',()=>{
  for(const data of ['[]\n','too long'.repeat(1500),'no json\n',null]){
    const x=rig();x.snake.start(choice);
    const task=x.starts[0].task;
    if(data)task.stdout.emit('data',data);else task.stdout.emit('error',new Error('pipe'));
    assert.equal(x.closed.length,1);
    task.emit('close');
    assert.ok(!x.snake.active());
  }
});

test('The Brave helper can report navigation and calibrated timings without exposing browser content',()=>{
  const x=rig();x.snake.start(choice);
  const a=x.starts[0].task;
  const say=msg=>a.stdout.emit('data',JSON.stringify(msg)+'\n');
  for(const brave of ['permissions','opening','private','address','typed','website','menu','playing']){
    say({brave,step:0,length:0,apples:0});
    assert.equal(x.snake.state().brave,brave);
    assert.deepEqual(x.closed,[]);
  }
  const measurement={n:81,p50:5.7,p95:8,p99:9};
  say({brave:'playing',steps:290,apples:30,length:32,local:true,confirmedTurns:81,
    wrongTurns:0,pendingTurn:false,arrowPairs:81,speed:'Python',result:'target reached',
    captureToKeyMs:{...measurement,note:'private'},captureMs:{n:1,p50:23,p95:17,p99:18},
    dispatchMs:{n:1,p50:0,p95:'guess',p99:9},policyMs:{n:500000,p50:1,p95:1,p99:1},
    camera:{complete:1224,replaced:5,unrecognized:4,window:'private'},captures:1213,validatedFrames:1180,unknown:33,
    site:'private',input:'private',page:'private',discarded:-4
  });
  a.emit('close');
  const result=x.snake.state();
  assert.equal(result.result,'target reached');
  assert.equal(result.confirmed,81);
  assert.deepEqual(result.timings,{captureToKeyMs:measurement});
  assert.deepEqual(result.camera,{complete:1224,replaced:5,unrecognized:4});
  assert.equal(result.captures,1213);
  assert.equal(result.discarded,undefined);
  assert.ok(!JSON.stringify(result).includes('private'));
});
test('A missing Mac permission is shown before any input is claimed',()=>{
  for (const result of ['screen recording unavailable','device control unavailable']){
    const x=rig();x.snake.start(choice);
    const a=x.starts[0].task;
    a.stdout.emit('data',JSON.stringify({result,brave:'permissions',steps:0,apples:0,length:0,local:true,
      confirmedTurns:0,wrongTurns:0,pendingTurn:false,arrowPairs:0,speed:'Python'})+'\n');
    a.emit('close');
    assert.equal(x.snake.state().result,result);
    assert.equal(x.snake.state().turns,0);
    assert.deepEqual(x.closed,[]);
  }
});

// Synthetic reports use the same seven Rust counters and the Brave pilot's
// terminal field names. Neither a browser nor a native child is launched.
const braveEnd={brave:'playing',steps:290,apples:30,length:32,local:true,confirmedTurns:81,
  wrongTurns:0,pendingTurn:false,arrowPairs:81,speed:'Python',result:'target reached',
  validatedFrames:1180,captures:1213,unknown:33,rejected:0,skippedSteps:4};
function receipt(report, prior=[],goal=choice.goal){
  const x=rig();
  assert.equal(x.snake.start({...choice,goal}).ok,true);
  const a=x.starts[0].task;
  for (const msg of prior.concat([report])) a.stdout.emit('data',JSON.stringify(msg)+'\n');
  a.emit('close');
  return x.snake.state();
}
test('A receipt must use exactly the move counter for its phase and preserve Brave identity',()=>{
  const ready={brave:'playing',step:0,apples:0,length:0};
  for(const sample of [
    {...ready,step:undefined,steps:0}, {...ready,steps:1}, {...ready,result:null},
    {...ready,brave:'unlisted'}, {...ready,apples:1}, {...ready,length:2},
    {...braveEnd,steps:undefined,step:290}, {...braveEnd,step:0},
    {...braveEnd,brave:undefined}, {...braveEnd,brave:'other'}
  ]) assert.equal(receipt(sample,[ready]).result,'invalid helper report');
  assert.equal(receipt({...braveEnd,brave:undefined,camera:{}}).result,'invalid helper report');
});
test('Brave only accepts a measured target before another key, with a matching body and turn history',()=>{
  for (const edit of [
    {brave:'address'}, {apples:31}, {steps:29}, {steps:0,length:0,validatedFrames:0},
    {length:0}, {length:31}, {length:34}, {wrongTurns:1,arrowPairs:82},
    {pendingTurn:true,arrowPairs:82}, {confirmedTurns:290,arrowPairs:290},
    {validatedFrames:undefined}, {validatedFrames:0}, {validatedFrames:290},
    {validatedFrames:500001}, {validatedFrames:291.5}, {rejected:1},
    {captures:0}, {captures:1179}, {captures:60001}, {captures:undefined}
  ]) assert.equal(receipt({...braveEnd,...edit}).result,'invalid helper report');
  for(const goal of [10,30,50,100,200,250,300,312]){
    for (const length of [goal+2,goal+3]){
      const r=receipt({...braveEnd,steps:930,apples:goal,length},[],goal);
      assert.equal(r.result,'target reached');
      assert.equal(r.food,goal);
      assert.equal(r.moves,930);
    }
  }
});
test('Brave early exits keep their reason and may leave an outstanding turn',()=>{
  const empty={steps:0,apples:0,length:0,confirmedTurns:0,arrowPairs:0,
    pendingTurn:false,wrongTurns:0,speed:'Python',local:true,camera:{}};
  for(const [brave,result] of [
    ['permissions','device control unavailable'],['permissions','screen recording unavailable'],
    ['opening','private window unavailable'],['address','keyboard takeover'],
    ['website','unexpected page'],['menu','capture unavailable'],['playing','no board']
  ]) assert.equal(receipt({...empty,brave,result}).result,result);
  for(const edit of [
    {result:'turn not confirmed',wrongTurns:1,arrowPairs:82},
    {result:'focus lost',pendingTurn:true,arrowPairs:82},
    {result:'board discontinuity',rejected:1,pendingTurn:true,arrowPairs:82},
    {result:'no safe move',pendingTurn:true,arrowPairs:82},
    {result:'time limit',apples:29}
  ]) assert.equal(receipt({...braveEnd,...edit}).result,edit.result);
});
test('Brave p95 and counters use only bounded, measured samples, including long runs',()=>{
  const d={n:81,p50:2,p95:3,p99:4};
  for(const bad of [{n:0},{n:80},{n:82},{n:81.5},{p50:4},{p99:2},{p95:'3'},{p50:-1},{p99:10000}]){
    const r=receipt({...braveEnd,captureToKeyMs:{...d,...bad}});
    assert.equal(r.result,'target reached');
    assert.equal(r.p95,undefined);
    assert.deepEqual(r.timings,{});
  }
  const cap={...d,n:60000};
  const r=receipt({...braveEnd,validatedFrames:70001,captures:60000,unknown:10,
    captureMs:cap,policyMs:cap,dispatchMs:d,nextChangeMs:d,captureToKeyMs:d,
    camera:{complete:70020,unrecognized:70021,replaced:-1,private:'omit'},
    skippedSteps:579,discarded:500001});
  assert.equal(r.validatedFrames,70001);
  assert.equal(r.p95,3);
  assert.deepEqual(r.timings,{captureMs:cap,policyMs:cap,dispatchMs:d,nextChangeMs:d,captureToKeyMs:d});
  assert.deepEqual(r.camera,{complete:70020});
  assert.equal(r.skippedSteps,undefined);
  assert.equal(r.discarded,undefined);
});
