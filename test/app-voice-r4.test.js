'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const path=require('node:path');
const fs=require('node:fs');
const {rig,capture}=require('../practice/voice-bench');

test('practice endpoint hints never dispatch a partial and allow a revised utterance',async()=>{
  for (const revised of [true,false]) {
    const x=rig('linux',{},true);
    try {
      x.service.busy=()=>false;
      const play=capture(x,48000);
      const actions=()=>x.events.filter(e=>e.kind==='practice_command').map(e=>e.command);
      x.voice.begin({mode:'tap',from:'practice',practiceToken:3});
      x.transcript=()=> 'Go faster';
      await play(700,.07);
      await play(100);
      assert.deepEqual(actions(),[]);
      if(revised){
        x.transcript=()=> 'Go faster in the next race';
        await play(840,.07);
        await play(350);
        assert.deepEqual(actions(),[]);
        await play(1900);
        assert.deepEqual(actions(),['unknown']);
      }else{
        await play(300);
        assert.deepEqual(actions(),['faster']);
      }
      assert.deepEqual(x.effects,[]);
    } finally {x.voice.close();}
  }
});
function diagnostic(){
  const buttons=new Map(),calls=[];
  const el=name=>{
    if(!buttons.has(name))buttons.set(name,{removeAttribute(){},pause(){}});
    return buttons.get(name);
  };
  let acquire,blob,reader;
  const track={stop(){calls.push('stop');}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const navigator={mediaDevices:{getUserMedia(){calls.push('acquire');return new Promise(r=>{acquire=r;});}}};
  const source=fs.readFileSync(path.resolve(__dirname,'../practice/windows-microphone.html'),'utf8');
  assert.match(source,/connect-src 'none'/);
  const script=source.match(/<script>([\s\S]*?)<\/script>/)[1];
  const win={addEventListener(){}};
  const doc={...win,getElementById:el};
  class AudioContext{
    constructor(){this.sampleRate=48000;}
    resume(){return Promise.resolve();}
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
    createScriptProcessor(){return reader={connect(){},disconnect(){}};}
    close(){calls.push('closed');return Promise.resolve();}
  }
  vm.runInNewContext(script,{window:win,document:doc,navigator,URL:{
    createObjectURL:b=>{blob=b;return 'blob:test';},revokeObjectURL:()=>{calls.push('revoke');}},
    setTimeout:()=>0,clearTimeout(){},Blob,AudioContext});
  return {el,calls,record:()=>reader.onaudioprocess({
    outputBuffer:{getChannelData:()=>new Float32Array(2048)},
    inputBuffer:{getChannelData:()=>new Float32Array(2048).fill(.05)}
  }),blob:()=>blob,grant:()=>acquire(stream)};
}
test('manual microphone check requires Start, closes a late stream and releases playback',async()=>{
  let d=diagnostic();
  assert.deepEqual(d.calls,[]);
  const late=d.el('go').onclick();
  d.el('stop').onclick();d.grant();await late;
  assert.deepEqual(d.calls,['acquire','closed','stop']);
  assert.equal(d.blob(),undefined);
  d=diagnostic();
  const ready=d.el('go').onclick();
  d.grant();await ready;
  d.record();d.el('stop').onclick();
  assert.equal(d.blob().size,44+4096);
  const wav=Buffer.from(await d.blob().arrayBuffer());
  assert.equal(wav.subarray(0,4).toString(),'RIFF');
  assert.equal(wav.readUInt32LE(24),48000);
  assert.equal(wav.readInt16LE(44),1638);
  d.el('erase').onclick();
  assert.deepEqual(d.calls,['acquire','stop','closed','revoke']);
});
