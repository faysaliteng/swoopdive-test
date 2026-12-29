'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readMotion,pictureId,motionStep}=require('../src/motion-line');
const {createLineReader}=require('../src/hand-lines');
const W=require('./helpers/world');

test('movement instructions never supply example screen coordinates as valid actions',()=>{
  const {MOTION_LINES,motionMenu}=require('../src/motion-line');
  for(const text of MOTION_LINES.split('\n'))assert.equal(readMotion(text),null);
  const items=motionMenu([15,23,314,182],['gold','motion'],'cyan');
  assert.equal(items.length,21);
  assert.equal(new Set(items).size,items.length);
  for(const line of items)assert.deepEqual(readMotion(line)?.intent.area,[15,23,314,182]);
  for(const targets of [[],['gold','gold'],['stop'],['red\nclick'],['cyan']])
    assert.throws(()=>motionMenu([0,0,319,179],targets,'cyan'));
  assert.throws(()=>motionMenu([0,0,300,'179'],['motion'],'cyan'));
});

test('only one complete movement instruction compiles to a bounded typed goal',()=>{
  assert.deepEqual(readMotion('motion catch-x 30 55 350 235 motion cyan group'),{
    action:'react',when:'program',ms:8000,
    intent:{mode:'catch-x',area:[30,55,350,235],target:'motion',player:'cyan',incoming:true}
  });
  assert.equal(readMotion('motion follow 0 0 399 199 pink 500ms').ms,500);
  assert.equal(readMotion('motion stop').off,true);
  assert.equal(readMotion('motion status').goes,true);
  for(const line of ['motion','motion stop now','look\nmotion status','motion tap 0 0 399 199 motion',
    'motion jump 0 0 399 199 gold','motion catch-x 0 0 0 0 green cyan',
    'motion follow 0 0 399 199 gold trash','motion follow 0 0 399 199 pink 30001ms',
    'motion follow 0 0 399 199 green\nclick 22 17','motion catch-x 0 0 399 199 cyan cyan group',
    'motion tap 0 0 399 199 gold group','motion jump 0 0 399 199 motion cyan group','motion stop | click Save'])
    assert.equal(readMotion(line),null,line);
});
test('a late, mixed, partial or blind answer cannot initiate motion',()=>{
  const text='motion follow 0 0 399 199 green';
  const msg={text,stop:'stop',calls:[]};
  const tools={motion:true,view:()=>({frameId:2,jpeg:'QUJD'})};
  const r=createLineReader();
  r.feed(text.slice(0,9));assert.deepEqual(r.steps,[]);
  r.feed(text+'\n');assert.deepEqual(r.steps,[]);
  const o={tools,sees:true,photo:pictureId(tools,{data:'QUJD'})};
  assert.ok(motionStep(msg,r,o)?.intent);
  assert.equal(pictureId(tools,{data:'a private thumbnail'}),null);
  for (const fields of [{photo:1},{photo:null},{sees:false},{canceled:true},{tools:{motion:false}}])
    assert.equal(motionStep(msg,r,{...o,...fields}),null);
  assert.equal(motionStep({...msg,motionComplete:false},r,o),null);
  for(const stop of ['length','max_tokens','refusal','cut',undefined,''])
    assert.equal(motionStep({...msg,stop},r,o),null);
  assert.equal(motionStep({...msg,calls:[{}]},r,o),null);
  r.feed(text+'\nclick Save\n',true);
  assert.deepEqual(r.steps,[]);
  assert.equal(motionStep({...msg,text:text+'\nclick Save'},r,o),null);
});

async function lineTrial(t,lines,task){
  const k=W(),w=k.screen([]);
  const captures=[],moves=[],prompts=[];
  let frame=0;
  Object.assign(w.parts.native,{
    eyes:async q=>{
      const part=q.ask[0].part;
      const rgb=Buffer.alloc(part.sampleW*part.sampleH*3);
      for(let y=42;y<54;y++) for(let x=14+frame;x<26+frame;x++)rgb[3*(x+y*part.sampleW)+1]=255;
      await new Promise(resolve=>setTimeout(resolve,16));
      captures.push(q);
      return {gameWindow:'board',frame:++frame,ok:true,at:Date.now(),saw:[{...part,rgb:rgb.toString('base64')}]};
    },
    hand:async q=>{moves.push(q);return{ok:true}}
  });
  t.after(()=>w.tools.close());
  // An explicit transport fixture. It is not a real provider response.
  const driver=k.createChatDriver({baseUrl:'https://ai.example.org/v1',apiKey:'service-fixture',model:'test',
    format:'openai',sees:true,tools:()=>w.tools,hands:'lines',retryMs:1,
    fetchFn:async(_url,q)=>{
      prompts.push(JSON.stringify(JSON.parse(q.body).messages));
      const text=lines[prompts.length-1]||'stop Fixture complete';
      const out=[...text.split(' ').map((word,i)=>({choices:[{index:0,delta:{content:(i?' ':'')+word},finish_reason:null}]})),
        {choices:[{index:0,delta:{},finish_reason:'stop'}]}];
      return new Response(out.map(j=>'data: '+JSON.stringify(j)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
    }});
  await driver.run({task});
  const commands=w.calls.filter(x=>x[0]==='swoopdive_step').map(x=>x[1]);
  return {commands,prompts,moves,captures,calls:w.calls};
}
test('the line driver routes a motion request through one picture-bound tool step',async t=>{
  const {commands,prompts,moves,captures,calls}=await lineTrial(t,
    ['motion follow 0 0 199 99 green 400ms','motion stop'],'Play this practice game, follow the green disk.');
  assert.ok(prompts[0].includes('motion catch-x'));
  assert.ok(!prompts[0].includes('For a stretch in which things move'));
  assert.deepEqual(commands.map(x=>x.intent?.mode??x.off),['follow',true],JSON.stringify(calls).slice(0,800));
  assert.ok(captures.length>=3,JSON.stringify(calls).slice(0,800));
  assert.ok(moves.some(q=>q.game && q.do==='move' && q.pid===5 && q.gameWindow==='board'));
  assert.equal(moves.at(-1).do,'off');
});
test('a provider receives a fresh read-only interval over the normal driver, without any control',async t=>{
  const {commands,prompts,moves,captures,calls}=await lineTrial(t,
    ['motion observe 0 0 199 99','done Measured the green disk.'],'Watch the moving target in my practice game without any input.');
  assert.deepEqual(commands.map(x=>x.intent?.mode),['observe'],JSON.stringify(calls).slice(0,800));
  assert.equal(captures.length,7);
  assert.ok(moves.every(m=>m.do==='off'));
  assert.ok(prompts[0].includes('motion observe'));
  assert.ok(prompts[1].includes('Observed 7 frames'),prompts[1].slice(-800));
  assert.ok(prompts[1].includes('green compact 26,48 12x12'),prompts[1].slice(-800));
});
