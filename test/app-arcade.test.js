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
