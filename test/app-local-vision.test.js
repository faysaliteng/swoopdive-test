'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createVisionHost}=require('../app/lib/vision-host');
const {frameOK,normalize,sha,decode}=require('../app/lib/local-vision');
const {tracker}=require('../app/lib/object-tracks');
const {createMotionCoach}=require('../src/motion-coach');

test('model input and packaged weights are fixed and bounded',()=>{
  assert.equal(frameOK(new Uint8Array(320*180)),false);
  assert.equal(frameOK({length:320*180*4}),false);
  const digest=require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync(
    require.resolve('../app/lib/vision-model/nanodet.onnx'))).digest('hex');
  assert.equal(digest,sha);
  const frame=new Uint8ClampedArray(320*180*4).fill(255),t=new Float32Array(416*416*3);
  normalize(frame,t);
  assert.ok(t[0]<0 && t[91*416]>2 && t[325*416]<0);
  assert.throws(()=>normalize(frame.subarray(4),t));
});
test('detector decodes a known synthetic model tensor and clips padding',()=>{
  const tensors=[];
  for(const pitch of [52,26,13])for(const c of [80,32]){
    const data=new Float32Array(pitch*pitch*c);
    if(pitch===52 && c===80) {
      data[(26*52+26)*80+2]=.94;
      data[(26*52+27)*80+2]=.8;
      data[0]=.98;
    }
    tensors.push({dims:[1,pitch*pitch,c],data});
  }
  const boxes=decode(tensors);
  assert.equal(boxes.length,1);assert.equal(boxes[0].label,'car');
  assert.equal(boxes[0].score,.94);
});
test('only one frame is in flight, stopped or crashed workers cannot resolve a new request',async()=>{
  const workers=[];
  const host=createVisionHost(()=>{
    const w=new EventEmitter();
    w.postMessage=()=>{};w.kill=()=>{w.killed=true;}; workers.push(w);return w;
  });
  assert.equal((await host.detect('invalid')).ok,false);
  const data=new Uint8Array(320*180*4),p=host.detect(data);
  assert.equal((await host.detect(data)).ok,false);
  host.stop();assert.equal((await p).ok,false);assert.ok(workers[0].killed);
  const q=host.detect(data);
  workers[0].emit('message',{ok:true,boxes:[1]});
  workers[1].emit('message',{ok:true,boxes:[]});
  assert.deepEqual((await q).boxes,[]);
  const r=host.detect(data);
  workers[1].emit('exit',1);
  assert.equal((await r).ok,false);
});
test('object tracks use class-aware matching and expire on a gap',()=>{
  const box=(x,label='car')=>({label,x,y:10,w:18,h:14,score:.9});
  const step=tracker();const [a,b]=step([box(4),box(33,'dog')],0);
  const next=step([box(34,'dog'),box(6)],90);
  assert.equal(next[0].id,a.id);assert.equal(next[1].id,b.id);
  assert.equal(step([box(7)],85).length,0);
  assert.equal(step([],160).length,0);
  assert.equal(step([box(8)],210)[0].id,a.id);
  assert.notEqual(step([box(10)],900)[0].id,a.id);
});
test('practice aligns forecasts to the first action frame and low rate observations can mature',()=>{
  for(const [hz,delay,horizon] of [[60,150,150],[60,70,83],[30,0,1],[10,100,100]]){
    const c=createMotionCoach();
    let p;
    for(let i=0;i<15;i++){
      const at=i*1000/hz;
      p=c.update({width:320,height:180,at,tracks:[{id:1,x:45,y:36,w:12,h:13,vx:0,vy:0,confidence:.9,
        uncertainty:1,state:'visible',ageMs:at+33,lastSeenAt:at}]},{delayMs:delay,frameLocked:true});
    }
    assert.equal(p.horizonMs,horizon);
    assert.equal(p.tracks[0].usable,true);
  }
});

test('practice voice has a closed vocabulary, avoids desktop effects and rejects concurrent jobs',()=>{
  const x=require('../practice/voice-bench').rig('linux');
  try {
    assert.equal(x.voice.begin({from:'practice'}).ok,false);
    x.service.busy=()=>false;
    let token=0;
    for (const [text,command] of [['Speed up.','faster'],['Slow down!','slower'],['Tell me the score','score'],['Open the calculator','unknown'],['Stuck the game.','stop'],['Struck the game','stop'],['SPEEN up','faster'],['Speed up this computer','unknown'],['Stop the music','unknown'],['Stop','stop']]) {
      token++;
      assert.ok(x.voice.begin({from:'practice',practiceToken:token}).ok);
      const w=x.workers[0];
      w.send({kind:'partial',id:token,text});
      w.send({kind:'final',id:token+1000,text:'Go faster'});
      assert.equal(x.voice.status().listening,true);
      w.send({kind:'final',id:token,text});
      const last=x.events.at(-1);
      assert.deepEqual([last.kind,last.token,last.command],['practice_command',token,command]);
      assert.equal(x.voice.status().listening,false);
    }
    assert.deepEqual(x.effects,[]);
  }finally{x.voice.close();}
});

test('detector rejects merged identities, resets selection and rejects stale samples',()=>{
  const {createBoxDecision}=require('../src/visual-decision');
  const step=tracker(), choose=createBoxDecision(320,180);
  const box=(x,w=30)=>({label:'clock',x,y:40,w,h:30,score:.95});
  const before=step([box(60),box(100)],0);
  assert.equal(choose.select(before,75,55,0,0),true);
  step([box(66),box(94)],33);
  const merge=step([box(62,64)],66);
  assert.equal(merge.length,1);
  assert.equal(merge[0].ambiguous,true);
  assert.equal(choose.update(merge,66,66,20).action,'hold');
  assert.deepEqual(step([box(80)],66),[]);
  const separated=step([box(60),box(100)],99);
  assert.equal(separated.length,2);
  assert.ok(separated.every(b=>!before.some(a=>a.id===b.id)));
  assert.equal(choose.update(separated,99,99,20).action,'hold');
  assert.equal(choose.select(merge,80,55,66,66),false);
});
test('detector reverses promptly and expires the last observation across a gap',()=>{
  const update=tracker();
  const box=x=>({label:'clock',x,y:20,w:40,h:40,score:.95});
  for(let i=0;i<6;i++)update([box(12+i*7)],i*33);
  const [back]=update([box(40)],198);
  assert.ok(back.vx<0);
  const [fresh]=update([box(40)],519);
  assert.notEqual(fresh.id,back.id);
  assert.equal(fresh.vx,0);
});
