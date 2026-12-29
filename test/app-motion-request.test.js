'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {intent}=require('../app/lib/motion-range');
const {requestMotion}=require('../app/lib/motion-request');
const {playfield,describeField}=require('../src/playfield');
const {prepare,question,controlList,selectedLine}=require('../tools/hybrid/mac/arena/motion-lines.cjs');
const {gameStepError}=require('../src/game-program');

function paint(rgb,x,y,w,h,c) {
  for(let i=y;i<y+h;i++)for(let j=x;j<x+w;j++)rgb.set(c,3*(320*i+j));
}
function board() {
  const b=Buffer.alloc(320*180*3);
  paint(b,10,20,10,10,[246,188,30]);
  paint(b,25,90,10,10,[147,147,147]);
  paint(b,25,90,4,10,[224,223,224]);
  paint(b,100,150,44,7,[28,190,242]);
  paint(b,184,100,2,2,[255,255,255]);
  paint(b,0,10,9,10,[255,0,0]);
  return b;
}
test('a bounded playfield describes visible colors, sizes and texture without inventing motion',()=>{
  const b=board(),copy=Buffer.from(b);
  const x=playfield(b,320,180);
  assert.deepEqual(x.objects.map(o=>[o.shape,o.color,o.width,o.height]),[
    ['compact','gold',10,10],['compact','neutral',10,10],['horizontal bar','cyan',44,7]]);
  assert.equal(describeField(b,320,180),'1 gold compact | 10x10 at 15,25\n1 neutral compact | 10x10 at 30,95 textured\n1 cyan horizontal bar | 44x7 at 122,153');
  assert.deepEqual(b,copy);
  for(let i=0;i<19;i++)paint(b,12+i*14,40,4,4,[235,30,30]);
  assert.equal(playfield(b,320,180).crowded,true);
  assert.equal(playfield(b,320,180).objects.length,0);
  for(const [w,h] of [[10,9],[160,360],[321,180],[319,180],[320,NaN]])assert.throws(()=>playfield(b,w,h));
  assert.throws(()=>playfield('logged text',320,180));
});
const line='motion catch-x 0 0 319 179 motion cyan group';
function trial(changes={}) {
  const calls=[];
  const rgb=board().toString('base64');
  return {calls,opts:{expected:{...intent('catch-x',4,'motion'),incoming:true},ms:8000,
    send:async q=>{calls.push(q);return {ok:true,preview:calls.length,rgb};},
    choose:async()=>line,...changes}};
}
test('only a whole motion request matching every permitted field can start a controller',async()=>{
  let copy;
  const {opts,calls}=trial({choose:async({rgb,signal,summary})=>{
    assert.equal(signal.aborted,false);
    assert.ok(summary.includes('cyan horizontal bar'));
    copy=rgb;
    assert.ok(rgb.equals(board()));
    rgb[0]=201;  // The client has a disposable copy.
    return line;
  }});
  const v=await requestMotion(opts);
  assert.equal(v.verified,true);
  assert.equal(v.parsed,true);
  assert.ok(copy.every(x=>x===0));
  assert.deepEqual(calls,['preview','preview']);
  assert.ok(v.compiled.program.includes('@motion/incoming/catch-x/motion/cyan'));
  assert.equal(gameStepError({action:'react',when:'program',...v.compiled}),'');
  for(const other of ['motion stop','motion status',line+' 7500ms',line.replace('catch','dodge'),
    line.replace('cyan','blue'),line.replace('319','318'),line.replace(' motion ',' gold '),
    line.replace(' group',''),line+'\nclick 12 70',null,{},'motion tap 0 0 319 179 green']){
    const bad=trial({choose:async()=>other});
    const r=await requestMotion(bad.opts);
    assert.equal(r.verified,false);
    assert.equal(r.compiled,undefined);
    assert.deepEqual(bad.calls,['preview','preview']);
  }
});
test('a replay, mask, changed pixel, hidden answer, delay or bad clock invalidates the plan',async()=>{
  for(const wrong of [{preview:1},{ok:false},{masked:true},{answer:'gold'},
    {rgb:Buffer.alloc(320*180*3).toString('base64')}]){
    const t=trial(),read=t.opts.send;
    await assert.rejects(requestMotion({...t.opts,send:async s=>{
      const part=await read(s);
      return part.preview===2?{...part,...wrong}:part;
    }}),{code:'motion_preview'});
  }
  for(const times of [[1,2,14003],[0,2,10,14003],[1,2,0],[1,2,NaN],[0,0,15,14],[1,0]]){
    const t=trial({now:()=>times.shift()});
    await assert.rejects(requestMotion(t.opts),{code:'motion_preview'});
  }
});
test('cancel an unresponsive model before another preview and clear its temporary pixels',async()=>{
  const a=new AbortController();
  let copy,inner;
  const t=trial({signal:a.signal,choose:({rgb,signal})=>{
    copy=rgb;inner=signal;
    queueMicrotask(()=>a.abort());
    return new Promise(()=>{});
  }});
  await assert.rejects(requestMotion(t.opts),{code:'motion_preview'});
  assert.equal(inner.aborted,true);
  assert.ok(copy.every(x=>x===0));
  assert.deepEqual(t.calls,['preview']);
  const early=trial({signal:a.signal});
  await assert.rejects(requestMotion(early.opts),{code:'motion_preview'});
  assert.deepEqual(early.calls,[]);
});
test('the matched preview study assigns each layout once to each modality with a common prompt',()=>{
  const rows=prepare(21,321);
  assert.equal(new Set(rows.map(a=>a.mode)).size,7);
  assert.equal(new Set(rows.map(a=>a.seed)).size,21);
  assert.equal(rows.length,63);
  for(let i=0;i<21;i++){
    const batch=rows.slice(i*3,i*3+3);
    assert.deepEqual(batch.map(a=>a.input).sort(),['grounded','objects','pixels']);
    assert.equal(new Set(batch.map(a=>a.task)).size,1);
    assert.equal(new Set(batch.map(a=>a.seed)).size,1);
  }
  assert.throws(()=>prepare(0,7));
});

const {motionMenu,readMotion}=require('../src/motion-line');

test('All 21 visual practice cases have one attainable choice and keep source order separate from the answer',()=>{
  const plan=prepare(21,38137);
  const seen=new Set(),lists=new Map();
  for (let k=0;k<21;k++) {
    const trials=plan.slice(3*k,3*k+3);
    assert.equal(trials.length,3);
    assert.deepEqual(trials.map(t=>t.input).sort(),['grounded','objects','pixels']);
    const {mode,pattern,incoming,task}=trials[0];
    assert.equal(task,question(mode,incoming));
    const choices=controlList(task);
    const paddles=/^(catch|dodge)-/.test(mode);
    const key=paddles ? (incoming?'many':'one') : 'other';
    assert.equal(choices.length,paddles?8:5);
    if(lists.has(key))assert.deepEqual(choices,lists.get(key));
    else lists.set(key,choices);
    const correct=choices.filter(c=>{
      const r=readMotion(c.line).intent;
      return r.mode===mode && !!r.incoming===incoming && r.target===(pattern?'motion':'gold');
    });
    assert.equal(correct.length,1,'case '+k);
    assert.ok(!seen.has(correct[0].line));
    seen.add(correct[0].line);
    for(const trial of trials){
      assert.equal(trial.task,task);
      assert.equal(trial.attempt,1);
      assert.equal(trial.seed,38137+k*9013);
    }
  }
  assert.equal(lists.size,3);
  assert.deepEqual(seen,new Set(motionMenu([0,0,319,179],['gold','motion'],'cyan')));
});

test('A reply must name exactly one available letter or full caption',()=>{
  for(const [mode,group] of [['jump',false],['dodge-y',true],['catch-x',false]]){
    const choices=controlList(question(mode,group));
    for (const c of choices) {
      assert.equal(selectedLine(c.tag,choices),c.line);
      assert.equal(selectedLine(' '+c.label+'\n',choices),c.line);
      for(const token of [null,42,'',{},[c.tag],c.tag.toLowerCase(),c.tag+'.',c.label.slice(0,-1),
        c.tag+' '+c.tag,c.label+'\nA',c.line,c.tag+'\nStop','Z',c.label+'!',c.tag+'\x00']){
        assert.equal(selectedLine(token,choices),null);
      }
    }
  }
});
