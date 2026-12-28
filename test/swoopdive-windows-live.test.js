'use strict';
require('./helpers/seal');
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const file=path.resolve(__dirname,'../practice/game-bench/windows-live.cjs');
const {parse,preflight,report,verify,localOrigin}=require(file);
const opts=parse(['--provider','openai','--game','1']);

test('Windows live launcher requires explicit game and provider and accepts every catalog ID',()=>{
  for(const args of [[],['--game','1'],['--provider','gemini'],['--provider','local','--game','1'],
    ['--provider','gemini','--game','all','--game','2'],['--game','1','--provider','openai','--auto','yes'],
    ['--verify'],['--verify','x','--game','1']])assert.throws(()=>parse(args));
  for(const v of ['0','-1','66','1.0','01',' 4','1-65','a','1e1','ALL']){
    assert.throws(()=>parse(['--provider','gemini','--game',v]));
  }
  const games=parse(['--game','all','--provider','gemini']).games;
  assert.equal(games.length,65);
  for(const g of games)assert.deepEqual(parse(['--game',String(g.id),'--provider','openai']).games,[g]);
});

test('no live launch without Windows, an interactive operator and a configured provider',()=>{
  assert.throws(()=>preflight(opts,'linux',{},true),/Windows/);
  assert.throws(()=>preflight(opts,'darwin',{},true),/Windows/);
  assert.throws(()=>preflight(opts,'win32',{},false),/interactive/);
  assert.throws(()=>preflight(opts,'win32',{},true),/OPENAI_API_KEY/);
  assert.throws(()=>preflight({...opts,provider:'gemini'},'win32',{},true),/GEMINI_API_KEY/);
  const run=spawnSync(process.execPath,[file,'--provider','openai','--game','all'],{
    env:{...process.env,OPENAI_API_KEY:'',GEMINI_API_KEY:''},encoding:'utf8',timeout:6000});
  assert.equal(run.status,1);
  assert.match(run.stderr,/Windows desktop|interactive terminal/);
  assert.equal(run.stdout,'');
});

test('operator board must have an uncredentialed loopback origin',()=>{
  for(const invalid of [null,'','file:///C:/bench','https://example.com',
    'https://localhost.example','http://user@localhost:3000','http://localhost@elsewhere.local',
    'http://10.0.0.5','https://127.0.0.2','ws://localhost:3000'])assert.equal(localOrigin(invalid),null);
  for(const origin of ['http://127.0.0.1:8080','http://localhost:3000','https://[::1]']){
    assert.equal(localOrigin(origin),origin);
  }
});

test('checksum protects the exact schema and a no-session record cannot imply a win',()=>{
  // Empty cancellation record only. No model, browser, controller or trial simulation.
  const row={schema:'swoopdive.windows.supervised.v1',id:1,provider:'openai',
    model:require('../providers/realtime').DEFAULT_MODEL.openai,started:new Date().toISOString(),
    approved:false,connected:false,outcome:'unknown',stop:'denied',elapsedMs:0,
    images:0,tools:0,programs:0,observations:0,aims:0,peakAgeMs:0,handRequests:0,handAccepted:0,
    buttons:0,keys:0,moves:0,releases:0};
  const value=report(row);
  assert.deepEqual(verify(JSON.parse(JSON.stringify(value))),row);
  assert.throws(()=>verify({...value,record:{...row,id:2}}),/checksum/);
  assert.throws(()=>verify({...value,secret:'unexpected'}));
  for(const invalid of [{outcome:'won'},{stop:'unknown'},{elapsedMs:-1},{buttons:1},{images:1},
    {connected:true},{id:0},{programs:1},{images:NaN},{model:'unrecognized'},{pixels:[]},{prompt:''}])
    assert.throws(()=>report({...row,...invalid}));
});

test('Windows UI Automation value fallback never overrides a missing or conflicting local origin',()=>{
  const {documentOrigin}=require(file);
  const role='AXWebArea';
  assert.equal(documentOrigin({role,value:'http://127.0.0.1:8080/game?level=3'}),'http://127.0.0.1:8080');
  assert.equal(documentOrigin({role,url:'http://localhost:8000'}),'http://localhost:8000');
  assert.equal(documentOrigin({role,url:'http://localhost:8000',value:'https://example.org'}),null);
  assert.equal(documentOrigin({role,url:'https://example.org',value:'http://localhost:8000'}),null);
  assert.equal(documentOrigin({role:'AXTextField',value:'http://localhost:8000'}),null);
  assert.equal(documentOrigin({role,value:'file:///C:/other'}),null);
  assert.equal(documentOrigin({role}),null);
});

test('game letter permissions require a bound document and match the selected catalog title',()=>{
  const {gameKey}=require(file);
  const alphabet='abcdefghijklmnopqrstuvwxyz';
  for(const letter of alphabet){
    assert.equal(gameKey(49,letter,true),true);
    assert.equal(gameKey(49,letter.toUpperCase(),true),true);
    assert.equal(gameKey(3,letter,true),'dfjk'.includes(letter));
    assert.equal(gameKey(4,letter,true),'wasdzx'.includes(letter));
    for(const id of [3,4,49])assert.equal(gameKey(id,letter,false),false);
  }
  for(const value of ['f1','ctrl+l','ctrl+v','enter','tab','alt+tab','asd','4',' ','é','d\n',null,[]]){
    assert.equal(gameKey(49,value,true),false);
  }
  assert.equal(gameKey(0,'x',true),false);
  assert.equal(gameKey(49,'space',false),false);
});

test('supervised task uses the selected profile and explains advisory motion and board parameters',()=>{
  const {taskFor}=require(file);
  const tasks=parse(['--provider','gemini','--game','all']).games;
  const profiles=require('../src/game-policies.json');
  for(const game of tasks){
    const prompt=taskFor(game);
    assert.ok(profiles.some(p=>p.name===game.name));
    assert.ok(prompt.includes('gameView(l,t,r,b,[],40,[],'+JSON.stringify(game.name)+')'));
    assert.ok(prompt.includes('flow.cells')&&prompt.includes('[cols,rows]')&&prompt.includes('board.changes'));
    assert.ok(prompt.includes('state:"suggest"'));
    assert.equal(prompt.includes('A through Z'),game.name==='Typing Defense');
    assert.equal(prompt.includes('D F J K'),game.name==='Falling Notes');
  }
});

test('the 3D and 2D supervised queues are disjoint and cover the pinned catalog',()=>{
  const pick=v=>parse(['--provider','openai','--game',v]).games;
  const a=pick('3d'),b=pick('2d');
  assert.equal(a.length,15);assert.equal(b.length,50);
  assert.ok(a.every(x=>x.three)&&b.every(x=>!x.three));
  assert.deepEqual(a.concat(b).sort((x,y)=>x.id-y.id),pick('all'));
  for(const v of ['3D','2d ','3d,2d'])assert.throws(()=>pick(v));
  assert.throws(()=>preflight(parse(['--provider','openai','--game','3d']),'darwin',{},true),/Windows/);
});
