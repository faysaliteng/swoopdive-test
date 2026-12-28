'use strict';
// Development-only renderer check. Run with NODE_PATH pointing to linkedom and @napi-rs/canvas.
// Use a software canvas and a deterministic animation clock, no hardware or display.
const {parseHTML} = require('linkedom');
const {createCanvas} = require('@napi-rs/canvas');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const dir = path.resolve(process.argv[2] || path.join(__dirname,'../app/ui'));
const read = name => readFileSync(path.join(dir,name),'utf8');
async function run(hz,ms,sharp=false) {
  const {document,window} = parseHTML(read('index.html'));
  const el = id=>document.getElementById('eye-'+id);
  const view = createCanvas(640,360);
  el('canvas').getContext=()=>view.getContext('2d');
  const create = document.createElement.bind(document);
  document.createElement=tag=>tag==='canvas'?createCanvas(320,180):create(tag);
  document.getElementById('motion').hidden=false;
  const calls=[];
  window.swoopdive={call:async(name,value)=>{calls.push({name,value});return {ok:true,id:'c'.repeat(36)};}};
  let now=0,next;
  const navigator={mediaDevices:{}};
  const context = {window,document,navigator,MutationObserver:window.MutationObserver,
    requestAnimationFrame:fn=>{next=fn;return 1;}, cancelAnimationFrame:()=>{next=null;},performance:{now:()=>now}};
  // Run only the two local renderer files with host intrinsics, matching Node's
  // own math performance. Never pass untrusted script text to this fixture.
  const api={};
  vm.compileFunction(read('vision-api.js'),['globalThis','module'],{filename:'vision-api.js'})(api,undefined);
  Object.assign(context,api);
  vm.compileFunction(read('motion.js'),Object.keys(context),{filename:'motion.js'})(...Object.values(context));
  el('delay').value=String(ms); el('delay').oninput();
  await el(sharp?'switch':'play').onclick();
  const coverage=[];
  let issued=false;
  for(let i=1;i<=hz*8;i++) {
    now=i*1000/hz; next();
    if (i%hz===0) coverage.push(el('score').textContent);
    if (!el('send').disabled && !issued) {
      assert.equal(calls.length,0);
      await el('send').onclick(); issued=true;
    }
  }
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,'motionSample');
  assert.ok(require('../src/motion-coach').observation(calls[0].value));
  const score=parseInt(el('score').textContent,10);
  await el('stream').onclick();
  for(let i=0;i<hz*3;i++){ now+=1000/hz; next(); await Promise.resolve(); }
  const ticks=calls.filter(c=>c.name==='motionTick');
  assert.ok(ticks.length>=1 && ticks.length<=3);
  for (const tick of ticks) {
    assert.equal(tick.value.id,'c'.repeat(36));
    assert.ok(require('../src/motion-coach').observation(tick.value.sample));
  }
  el('stop').onclick();
  assert.equal(calls.at(-1).name,'motionClose');
  assert.equal(next,null);
  assert.equal(el('json').textContent,'No sample');
  assert.equal(el('send').disabled,true);
  // Stopping while the OS picker is open must close a late stream too.
  let release, closed=0;
  navigator.mediaDevices.getDisplayMedia=()=>new Promise(resolve=>{release=resolve;});
  const opening=el('capture').onclick();
  el('stop').onclick();
  release({getTracks:()=>[{stop(){closed++;}}]}); await opening;
  assert.equal(closed,1); assert.equal(next,null);
  return {hz,delayMs:ms,sharp,coverage,score};
}
(async()=>{
  const results=[];
  for(const sharp of [false,true]) for(const hz of [30,60]) for(const ms of [0,70,150]) results.push(await run(hz,ms,sharp));
  console.log(JSON.stringify({scope:'Actual practice renderer, software pixels, simulated frame timestamps and delay. Coverage is a rounded cumulative percentage, sampled about once a second.',results},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
