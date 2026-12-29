'use strict';
// A separate real model chooses one bounded command from an AppKit preview.
// No screen, voice or application data. The local providers see no outcome.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {runRange}=require('../../../../app/lib/motion-range');
const {local}=require('../../../../practice/local-intent.cjs');
const {MOTION_LINES,readMotion}=require('../../../../src/motion-line');
const {picture}=require('./model.cjs');
const sha=s=>createHash('sha256').update(s).digest('hex');
const digest=name=>sha(fs.readFileSync(name));
const colors='Use gold for a yellow-orange disk and motion for an uncolored or striped object. Ignore the small purple distractions.';
const system=[
  'Return exactly ONE motion line for a generated game. No explanation, markup or quotes.',
  MOTION_LINES,
  'Use the exact full area 0 0 319 179 and omit the time suffix. A horizontal paddle at the bottom moves on x. A vertical paddle on the right moves on y.',
  'Use the visible shades. A bright blue-green player is cyan. A hollow cyan pointer ring is not a paddle. For follow or tap give just the disk color and no player color.',
  colors
].join('\n');

function question(mode,incoming) {
  const objective=mode==='jump'?'Jump the small square over the oncoming obstacle.':
    mode==='tap'?'Tap the target disk once.':
    mode==='follow'?'Move the ring along with the target disk without clicking.':
    mode.startsWith('catch')?'Use the paddle to catch the next disk that arrives.':'Keep the paddle out of the way of the incoming disks.';
  return objective+' '+(incoming?'Several matching disks are approaching together.':'There is one target.')+
    ' Identify the correct motion setting from the view. Area 0 0 319 179. Return the command only.';
}
const cases=[
  ['follow',false,false],['catch-x',false,false],['dodge-y',true,true],
  ['catch-y',true,false],['jump',false,true],['dodge-x',false,false],
  ['tap',false,false],['follow',false,true],['catch-x',true,true],
  ['dodge-y',false,true],['jump',false,false],['catch-y',false,true],
  ['dodge-x',true,true],['catch-y',true,true],['catch-x',false,true],
  ['dodge-y',true,false],['catch-x',true,false],['dodge-x',true,false],
  ['catch-y',false,false],['dodge-x',false,true],['dodge-y',false,false]
];
const channels=['pixels','objects','grounded'];
function prepare(n,seed) {
  assert.ok(Number.isInteger(n)&&n>=1&&n<=cases.length*3&&Number.isInteger(seed)&&seed>=1&&seed<4e9);
  return Array.from({length:n},(_,i)=>{
    const [mode,incoming,pattern]=cases[i%cases.length];
    const start=(i+Math.floor(i/3))%3;
    return channels.slice(start).concat(channels.slice(0,start)).map(input=>({
      i,mode,incoming,pattern,input,seed:seed+9013*i,attempt:1,level:2,leadMs:4,ms:8000,
      task:question(mode,incoming)
    }));
  }).flat();
}

function client(file) {
  const config=JSON.parse(fs.readFileSync(file,'utf8'));
  return {model:config.model,client:local(config,14500)};
}

async function run(binary,plain,vision,directory,firstSeed,limit) {
  const file=path.resolve(binary),out=path.resolve(directory);
  assert.equal(path.basename(file),'swoopdive-range');
  assert.ok(fs.lstatSync(file).isFile());
  const pairs={objects:client(plain),pixels:client(vision)};
  pairs.grounded=pairs.pixels;
  const calls=prepare(Number(limit),Number(firstSeed)).map(row=>({...row,model:pairs[row.input].model}));
  const sources={'swoopdive-range':digest(file)};
  for(const name of ['motion-lines.cjs','model.cjs','Range.swift',
      '../../../../app/lib/motion-range.js','../../../../app/lib/motion-request.js',
      '../../../../src/motion-line.js','../../../../src/game-reflex.js','../../../../src/game-pixels.js',
      '../../../../src/plays.js','../../../../src/game-view.js','../../../../src/motion-target.js',
      '../../../../src/game-incoming.js','../../../../src/playfield.js','../../../../practice/local-intent.cjs']){
    sources[name.replace(/^(\.\.\/)+/,'')]=digest(path.resolve(__dirname,name));
  }
  const plan={revision:1,arch:process.arch,host:process.platform,node:process.version,
    scope:'AppKit-generated local practice. No system input, external app, microphone or user pixels.',
    design:'One preassigned attempt per view and input. Exact command, elapsed time to receive model answer, complete trials and observed game scores. Do not retry failed choices or count skipped movements as successful.',
    channels:{pixels:'PNG only',objects:'Measured shapes and colors only',grounded:'PNG plus measured shapes and colors'},
    budget:'8 second game after the choice. 14 seconds to choose. Stop if the second preview does not match the first.',
    messages:{system},sources,calls};
  fs.mkdirSync(out,{mode:0o700});
  const put=(name,data)=>fs.writeFileSync(path.join(out,name),data,{flag:'wx',mode:0o600});
  put('plan.json',JSON.stringify(plan,null,2)+'\n');
  console.log('plan',digest(path.join(out,'plan.json')),calls.length);
  for(const item of calls) {
    const row={...item};
    const chooseMotion=async({rgb,summary,signal})=>{
      const text=item.task+(item.input==='pixels'?'':'\nVisible components in the playfield\n'+summary);
      const content=item.input==='objects'?text:[{type:'text',text},{type:'image_url',image_url:{url:picture(rgb)}}];
      const messages=[{role:'system',content:system},{role:'user',content}];
      row.boardSHA256=sha(rgb);
      row.requestSHA256=sha(JSON.stringify(messages));
      row.summary=summary;
      const r=await pairs[item.input].client.complete({messages,maxTokens:60,temperature:0,signal,stream:item.input==='objects'});
      assert.equal(r.model,item.model);
      row.reply=r.text.slice(0,200);
      row.exactLength=r.text.length;
      row.modelMs=+r.ms.toFixed(3);
      if(Number.isFinite(r.usage?.firstTextMs))row.modelFirstTextMs=+r.usage.firstTextMs.toFixed(3);
      row.parsed=readMotion(r.text)||null;
      return r.text;
    };
    try {row.result=await runRange({...item,file,chooseMotion});}
    catch(e) { row.error=['motion_preview','expired','obscured','delayed','capture','inactive'].includes(e?.code)?e.code:
      ([ 'inactive','launch','disconnected','slow','clock','obscured','delayed','capture','expired','malformed' ].includes(e?.practiceCode)?e.practiceCode:'unavailable'); }
    fs.appendFileSync(path.join(out,'attempts.jsonl'),JSON.stringify(row)+'\n',{mode:0o600});
    const v=row.result;
    console.log(item.i,item.input,item.mode,v?.motion?.verified??'-',v?.hits,v?.attempts,row.modelMs,v?.ok??row.error);
  }
  put('SHA256SUMS',['plan.json','attempts.jsonl'].map(n=>digest(path.join(out,n))+'  '+n).join('\n')+'\n');
}
module.exports={prepare,question,run};
if(require.main===module)run(...process.argv.slice(2)).catch(()=>{console.error('Check the model configs, practice executable and destination.');process.exitCode=1;});
