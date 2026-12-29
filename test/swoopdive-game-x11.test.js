'use strict';
require('./helpers/seal');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {linuxGame,gamePlatform} = require('../src/game-program');
const {toolsForPlatform,instructions} = require('../src/live-loop');
const {singleStepFor} = require('../src/mcp');
const {createLinuxNative} = require('../src/native');
const {computer} = require('./helpers/computer');

const env={SWOOPDIVE_X11_GAME:'7:2097153',DISPLAY:':99',XDG_SESSION_TYPE:'x11',WAYLAND_DISPLAY:''};
function selected(t){
  const before=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  Object.assign(process.env,env);
  t.after(()=>{ for (const [k,v] of Object.entries(before)) { if(v===undefined)delete process.env[k];else process.env[k]=v; } });
}

test('X11 motion needs an independently selected local display, client ID and owner',()=>{
  assert.equal(linuxGame('linux',env),true);
  assert.equal(gamePlatform('linux'),false);
  for (const p of ['android','darwin','win32','ios']) assert.equal(linuxGame(p,env),false);
  for(const change of [{WAYLAND_DISPLAY:'wayland-0'},{XDG_SESSION_TYPE:'Wayland'},{DISPLAY:''},{DISPLAY:'remote:2.0'},
    {DISPLAY:'host:22'},...['1:23','2:0','2:1','3:09','7:hi','7:','7:8:9','4:4294967296','2147483648:42',''].map(SWOOPDIVE_X11_GAME=>({SWOOPDIVE_X11_GAME}))]){
    assert.equal(linuxGame('linux',{...env,...change}),false,JSON.stringify(change));
  }
});

test('X11 only advertises typed goals, status and stop when selected',t=>{
  selected(t);
  const props=toolsForPlatform('linux').find(q=>q.name==='react').parameters.properties;
  assert.ok(props.intent && props.off && props.goes && !props.program && !props.change);
  assert.match(instructions({platform:'linux'}),/selected foreground X11/);
  const m=singleStepFor('linux').properties;
  assert.ok(m.intent && m.off && m.goes && m.when.enum.includes('program') && !m.program);
  assert.equal(singleStepFor('android').properties.intent,undefined);
});

test('X11 uses the binary only and keeps the selected game identity and last validity check',async t=>{
  selected(t);
  const calls=[];
  const helper={call:async(...a)=>{calls.push(a);return{ok:true}}};
  assert.equal(createLinuxNative({helper,bin:null}).eyes,undefined);
  const native=createLinuxNative({helper,bin:'test-double'});
  const args={game:true,gameWindow:'lease',pid:7};
  const valid=()=>false;
  await native.eyes({...args,after:3,mask:[],ask:[{part:{}}],junk:1});
  await native.hand({...args,do:'keydown',key:'up',gameFrame:4},valid);
  assert.deepEqual(calls[0],['eyes',{...args,after:3,rowPack:1,mask:[],ask:[{part:{}}]}]);
  assert.deepEqual(calls[1],['hand',{...args,do:'keydown',key:'up',gameFrame:4},{valid}]);
});

test('X11 realtime rejects arbitrary code, runs one visual goal and acknowledges release',async t=>{
  selected(t);
  let frame=0,time=1000;
  const actions=[];
  const native={
    eyes:async q=>{
      assert.equal(q.pid,7);assert.equal(q.game,true);
      assert.equal(q.gameWindow,frame?'game':undefined);
      const part=q.ask[0].part;
      const {sampleW:w,sampleH:h}=part;
      const rgb=Buffer.alloc(3*w*h);
      for(let y=42;y<54;y++) for(let x=14+frame;x<26+frame;x++)rgb[3*(x+y*w)+1]=255;
      time+=16;
      return {ok:true,at:time,frame:++frame,gameWindow:'game',saw:[{...part,rgb:rgb.toString('base64')}]};
    },
    hand:async q=>{actions.push(q);return{ok:true};}
  };
  const pc=computer({native,deps:{platform:'linux',now:()=>time}});
  await pc.begin('Follow this permitted moving disk');
  try{
    for (const fields of [{program:'gameView(0,0,180,90);move(20,40)'},{program:'press("left")'},{change:'left'},{off:true,goes:true}]){
      const res=await pc.do('react',{when:'program',...fields});
      assert.equal(res.ok,false);assert.equal(frame,0);
    }
    const result=await pc.do('react',{when:'program',ms:420,intent:{mode:'follow',area:[0,0,180,90],target:[0,255,0]}});
    assert.ok(result.ok,result.reason);
    assert.ok(frame>=3);
  }finally{await pc.end();}
  const moves=actions.filter(a=>a.do==='move');
  assert.ok(moves.length>0,JSON.stringify(actions));
  assert.ok(moves.every(q=>q.pid===7 && q.game===true && q.gameWindow==='game' && q.gameFrame>1));
  assert.equal(actions.at(-1).do,'off');
});

test('X11 pointer refusal must be undelivered and bound to the exact window and frame',async t=>{
  selected(t);
  const event={game:true,gameWindow:'board',gameFrame:8,pid:7,do:'move',x:77,y:55};
  const valid=()=>true;
  const skip={ok:false,code:'newer_game_frame',delivered:false,superseded:8,gameWindow:'board'};
  let response=skip;
  const helper={call(){throw Error('wrong adapter');},async request(cmd,fields,opts){
    assert.equal(cmd,'hand');
    assert.deepEqual(fields,{...event,leave:true});
    assert.equal(opts.valid,valid);
    return response;
  }};
  const native=createLinuxNative({helper,bin:'fixture',leaveAsks:()=>true});
  assert.equal(await native.hand(event,valid),skip);
  for(const extra of [{superseded:9},{gameWindow:'other'},{delivered:true},{delivered:undefined},
      {code:'game_focus'},{ok:undefined}]){
    response={...skip,...extra};
    await assert.rejects(native.hand(event,valid));
  }
  response={ok:true};
  assert.equal(await native.hand(event,valid),response);
});
