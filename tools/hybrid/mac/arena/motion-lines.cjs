'use strict';
// A separate real model chooses one bounded command from an AppKit preview.
// No screen, voice or application data. The local providers see no outcome.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {runRange}=require('../../../../app/lib/motion-range');
const {local}=require('../../../../practice/local-intent.cjs');
const {motionMenu,readMotion}=require('../../../../src/motion-line');
const {picture}=require('./model.cjs');
const sha=s=>createHash('sha256').update(s).digest('hex');
const digest=name=>sha(fs.readFileSync(name));
const options=motionMenu([0,0,319,179],['gold','motion'],'cyan');
const system=[
  'Choose one complete command from the list for this practice game. Reply with that exact line only.',
  'Use follow to move the ring, tap for a single click, jump for the square, catch for interception and dodge for avoidance.',
  'A horizontal cyan bar uses -x. A vertical cyan bar uses -y. Use group only for several matching disks.',
  'Use gold for a yellow-orange disk and motion for a neutral or striped disk. Ignore purple distractions.',
  ...options
].join('\n');

// Narrow only by words in the practice request. All answers still require
// both a goal and target. The image is the only source of paddle axis
// and appearance. Every candidate is a full, prevalidated motion command.
const selectSystem='Select the best matching control for this practice game. The paddle or player is cyan. Ignore purple distractions. Reply with just the matching letter or its entire line.';
function controlList(task) {
  const paddles=task.includes('paddle');
  const group=task.includes('Several matching disks');
  const options=[];
  for(const line of motionMenu([0,0,319,179],['gold','motion'],'cyan')){
    const {mode,target,incoming}=readMotion(line).intent;
    if(/^(catch|dodge)-/.test(mode)!==paddles||!!incoming!==group)continue;
    const goal=mode==='jump'?'Jump the square over':mode==='follow'?'Follow without clicking':mode==='tap'?'Tap once on':
      mode.startsWith('catch')?'Catch':'Avoid';
    const palette=target==='gold'?'gold disk':'striped gray disk';
    const paddle=paddles?' with a '+(mode.endsWith('x')?'horizontal':'vertical')+' paddle':'';
    const tag=String.fromCharCode(65+options.length);
    options.push({tag,line,label:tag+'. '+goal+' '+palette+(group?'s':'')+paddle});
  }
  return options;
}
function selectedLine(reply,choices){
  const token=typeof reply==='string'?reply.trim():'';
  return choices.find(c=>c.tag===token||c.label===token)?.line||null;
}

function question(mode,incoming) {
  const objective=mode==='jump'?'Jump the small square over the oncoming obstacle.':
    mode==='tap'?'Tap the target disk once.':
    mode==='follow'?'Move the ring along with the target disk without clicking.':
    mode.startsWith('catch')?'Use the paddle to catch the next disk that arrives.':'Avoid the incoming disks using the paddle.';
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

async function run(binary,plain,vision,directory,firstSeed,limit,method='command') {
  assert.ok(['choice','command'].includes(method));
  const choosing=method==='choice';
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
  const plan={revision:5,method,arch:process.arch,host:process.platform,node:process.version,
    scope:'AppKit-generated local practice. No system input, external app, microphone or user pixels.',
    design:'One preassigned attempt per view and input. Exact command, elapsed time to receive model answer, complete trials and observed game scores. Do not retry failed choices or count skipped movements as successful.',
    channels:{pixels:'PNG only',objects:'Measured shapes and colors only',grounded:'PNG plus measured shapes and colors'},
    budget:'8 second game after the choice. 14 seconds to choose. Stop if the second preview does not match the first.',
    messages:{system:choosing?selectSystem:system},sources,
    ...(choosing?{selection:'Task words determine single or group and whether to offer paddle controls. Reply must be the exact label or exact letter. The target appearance and paddle axis are never supplied from the scoring key.'}:{}),calls};
  fs.mkdirSync(out,{mode:0o700});
  const put=(name,data)=>fs.writeFileSync(path.join(out,name),data,{flag:'wx',mode:0o600});
  put('plan.json',JSON.stringify(plan,null,2)+'\n');
  console.log('plan',digest(path.join(out,'plan.json')),calls.length);
  for(const item of calls) {
    const row={...item};
    const chooseMotion=async({rgb,summary,signal})=>{
      const options=choosing?controlList(item.task):null;
      const task=choosing?item.task.split(' Identify the correct')[0]:item.task;
      const text=task+(item.input==='pixels'?'':'\nVisible components in the playfield\n'+summary)+
        (choosing?'\nWhich controls apply?\n'+options.map(o=>o.label).join('\n')+'\nX. Unclear':'');
      if(choosing)row.options=options;
      const content=item.input==='objects'?text:[{type:'text',text},{type:'image_url',image_url:{url:picture(rgb)}}];
      const messages=[{role:'system',content:choosing?selectSystem:system},{role:'user',content}];
      row.boardSHA256=sha(rgb);
      row.requestSHA256=sha(JSON.stringify(messages));
      row.summary=summary;
      const maxTokens=choosing?32:60;
      const r=await pairs[item.input].client.complete({messages,maxTokens,temperature:0,signal,stream:item.input==='objects'});
      assert.equal(r.model,item.model);
      row.reply=r.text.slice(0,200);
      row.exactLength=r.text.length;
      row.modelMs=+r.ms.toFixed(3);
      if(Number.isFinite(r.usage?.firstTextMs))row.modelFirstTextMs=+r.usage.firstTextMs.toFixed(3);
      row.finish=r.finish;
      row.tokens=r.usage?.completion_tokens??null;
      // A token limit, embedded tool call or incomplete stream can leave a
      // syntactically valid prefix. Never send that prefix to the verifier.
      const complete=r.finish==='stop'&&!r.toolCalls?.length&&(row.tokens===null||row.tokens<maxTokens);
      const line=complete?(choosing?selectedLine(r.text,options):r.text):null;
      if(choosing)row.selection=line;
      row.parsed=readMotion(line)||null;
      return line;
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
module.exports={prepare,question,controlList,selectedLine,run};
if(require.main===module)run(...process.argv.slice(2)).catch(()=>{console.error('Check the model configs, practice executable and destination.');process.exitCode=1;});
