'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {inventory,pickTarget,question}=require('../app/lib/motion-pick');
const {createRange,runRange}=require('../app/lib/motion-range');

function board(radii=[10,6,15]) {
  const b=Buffer.alloc(320*180*3);
  const c=[[41,215,102],[46,91,245],[235,43,47]];
  radii.forEach((r,i)=>{
    const x=40+100*i,y=90;
    for(let j=-r;j<r;j++)for(let k=-r;k<r;k++){
      if(Math.hypot(j+.5,k+.5)<r)b.set(c[i],3*((y+j)*320+x+k));
    }
  });
  return b;
}
function previews(bytes=board()){
  const calls=[];
  const send=async mode=>{
    calls.push(mode);
    assert.equal(mode,'preview');
    return {preview:calls.length,rgb:bytes.toString('base64')};
  };
  return {send,calls};
}

test('a visual selection is verified independently of left-right order, with no board data held by a model',async()=>{
  for(const [rule,text,sample] of [['smallest','blue',[46,91,245]],['middle','green',[41,215,102]],['largest','red',[235,43,47]]]){
    const {calls,send}=previews();
    let scratch;
    const picked=await pickTarget({send,rule,choose:async({rgb,system,text:prompt,pictureText})=>{
      assert.match(system,/green, blue, red/);
      assert.match(prompt,/blue = 12 pixels/);
      assert.doesNotMatch(pictureText,/12|20|30/);
      assert.deepEqual(rgb,board());
      scratch=rgb;
      return {text:' '+text.toUpperCase()+'\n',input:'objects',provider:'test'};
    }});
    assert.equal(picked.verified,true);
    assert.equal(picked.color,text);
    assert.deepEqual(picked.sample,sample);
    assert.deepEqual(calls,['preview','preview']);
    assert.ok(scratch.every(x=>!x));
    assert.ok(JSON.stringify(picked).length<600);
  }
  for(const radii of [[6,6,15],[9,10,14],[10,0,15]])assert.throws(()=>inventory(board(radii)));
  assert.throws(()=>question('click',[]));
});

test('rejects invented or compound commands, corrupt frames, aborted choices and stale previews',async()=>{
  for(const text of ['purple','red\nblue','red, click here','return "red";',true, ['red'],{},null,'']){
    const {send,calls}=previews();
    await assert.rejects(pickTarget({send,rule:'largest',choose:async()=>({text})}),{code:'target_unavailable'});
    assert.deepEqual(calls,['preview']);
  }
  for(const i of [0,1,2,3]){
    const controller=new AbortController(),{send,calls}=previews();
    let n=0;
    if(!i)controller.abort();
    await assert.rejects(pickTarget({rule:'largest',signal:controller.signal,
      send:async line=>{const frame=await send(line);if(i===++n)controller.abort();return frame;},
      choose:async()=>{if(i===3)controller.abort();return {text:'red'};}
    }),{code:'target_unavailable'});
    assert.equal(calls.length,Math.min(i,2)-(i===3?1:0));
  }
  for(const key of ['changed','leaked answer','same index','broken bitmap']){
    const b=board(),{send,calls}=previews(b);
    await assert.rejects(pickTarget({rule:'middle',choose:async()=>{b[0]=1;return {text:'green'};},
      send:async line=>{
        const f=await send(line);
        if(key==='leaked answer')f.answer='red';
        if(key==='same index')f.preview=1;
        if(key==='broken bitmap')f.rgb=f.rgb.slice(2);
        return f;
      }}));
    assert.ok(calls.length<=2);
  }
});

test('wrong but visible model selection records the miss and never starts the game',async()=>{
  const io=[],p=previews();
  const start=()=>{
    const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill:()=>{}});
    child.stdin.on('data',async data=>{
      const op=data.toString().trim();io.push(op);
      const reply=op==='stop'?{answer:'green',released:true,hits:0,attempts:0,hiddenActions:0}:await p.send(op);
      child.stdout.write(JSON.stringify({ok:true,...reply})+'\n');
    });
    return child;
  };
  const out=await runRange({start,file:path.resolve('swoopdive-range'),mode:'follow',seed:121,
    level:1,rule:'middle',choose:async()=>({text:'blue'})});
  assert.equal(out.ok,false);
  assert.equal(out.selection.correct,false);
  assert.equal(out.selection.verified,false);
  assert.equal(out.actions,0);
  assert.equal(out.pipeline.started,0);
  assert.deepEqual(io,['preview','preview','stop']);
});

test('only the fixed follow activity can choose a local practice disk',async()=>{
  let n=0;
  const r=createRange({platform:'darwin',exe:path.resolve('SwoopDive'),exists:()=>true,
    seed:()=>9,run:async spec=>{n++;spec.progress({stage:'choosing',secret:'must not be shown'});
      assert.deepEqual(r.state().progress,{stage:'choosing',rule:'middle'});
      throw Error('private data');}});
  for(const bad of [null,'','custom',{},['largest'],'middle\n'])assert.equal(r.start('follow',2,bad).ok,false);
  for(const mode of ['tap','catch-x','jump','dodge-y'])assert.equal(r.start(mode,1,'middle').ok,false);
  assert.equal(r.start('follow',2,'middle').ok,true);
  await new Promise(setImmediate);
  assert.equal(n,1);
  assert.equal(r.active(),false);
  assert.doesNotMatch(JSON.stringify(r.state()),/private data|must not be shown/);
  assert.match(r.state().error,/verify/);
});
test('labels describe all measured disks consistently across goals without putting the answer in the picture question',()=>{
  const observations=inventory(board());
  const prompts=['smallest','middle','largest'].map(rule=>question(rule,observations));
  const table=prompts[0].text.split('\n').slice(0,4);
  assert.deepEqual(table.slice(1),[
    'smallest disk | blue = 12 pixels',
    'middle disk | green = 20 pixels',
    'largest disk | red = 30 pixels'
  ]);
  for(const p of prompts){
    assert.deepEqual(p.text.split('\n').slice(0,4),table);
    assert.doesNotMatch(p.pictureText,/blue|green|red|pixels/);
  }
  assert.equal(new Set(prompts.map(p=>p.text)).size,3);
});
