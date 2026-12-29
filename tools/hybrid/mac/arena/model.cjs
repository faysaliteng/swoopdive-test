'use strict';
// A separate native practice window is the only source of pixels. The two
// controlled providers are private loopback endpoints. No commercial accounts,
// system capture, OS events, application history or audio are used here.
const path=require('node:path');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {runRange}=require('../../../../app/lib/motion-range');
const {rules}=require('../../../../app/lib/motion-pick');
const {local}=require('../../../../practice/local-intent.cjs');
const {PNG}=require('pngjs');
const sha=x=>createHash('sha256').update(x).digest('hex');
const digest=p=>sha(fs.readFileSync(p));
function picture(rgb) {
  assert.equal(rgb.length,320*180*3);
  const png=new PNG({width:320,height:180});
  for(let i=0,k=0;i<rgb.length;){
    png.data[k++]=rgb[i++];png.data[k++]=rgb[i++];png.data[k++]=rgb[i++];png.data[k++]=255;
  }
  const bytes=PNG.sync.write(png);
  png.data.fill(0);
  return 'data:image/png;base64,'+bytes.toString('base64');
}
function model(config) {
  const x=JSON.parse(fs.readFileSync(config,'utf8'));
  return {name:x.model,client:local(x,14500)};
}
async function run(binary,plain,vision,directory,firstSeed='8129153',count='12',variant='default') {
  const n=Number(count),base=Number(firstSeed);
  assert.ok(Number.isInteger(n)&&n>=1&&n<=150&&Number.isInteger(base)&&base>=0&&base<4e9);
  const output=path.resolve(directory),file=path.resolve(binary);
  assert.ok(path.basename(file)==='swoopdive-range'&&!fs.lstatSync(file).isSymbolicLink());
  assert.ok(['default','--grounded'].includes(variant));
  const byType={objects:model(plain),pixels:model(vision)};
  byType.grounded=byType.pixels;
  const inputs=variant==='--grounded'?['objects','pixels','grounded']:['objects','pixels'];
  const sources={};
  for(const name of ['model.cjs','../../../../app/lib/motion-pick.js','../../../../app/lib/motion-range.js',
    '../../../../src/motion-target.js','../../../../src/motion-eye.js',
    '../../../../src/game-incoming.js','../../../../src/assignment.js',
    '../../../../src/game-pixels.js','../../../../src/game-reflex.js','../../../../src/game-view.js',
    '../../../../src/visual-decision.js','../../../../src/plays.js','../../../../practice/local-intent.cjs',
    '../../../../providers/openai-compatible.js']){
    sources[path.basename(name)]=digest(path.join(__dirname,name));
  }
  sources['swoopdive-range']=digest(file);
  const calls=[];
  for(let i=0;i<n;i++){
    const seed=(base+104729*i)>>>0;
    // Each three-trial block covers all goals. Rotate presentation order
    // independently of the size being requested.
    const phase=(i+Math.floor(i/3))%inputs.length;
    for(const input of inputs.slice(phase).concat(inputs.slice(0,phase))){
      calls.push({i,seed,attempt:1,rule:rules[i%rules.length],mode:'follow',input,
        model:byType[input].name,ms:5200,level:2,leadMs:4});
    }
  }
  const plan={platform:process.platform,arch:process.arch,versions:process.versions.node,
    task:'Choose the requested disk by size from a generated AppKit preview and follow it with local view events.',
    variant,grounded:variant==='--grounded'?'The same vision model receives the actual PNG and a table of visible colors, measured diameters and size ranks. This is separate from direct image recognition.':null,
    methods:'The text model receives visible colors, measured diameters and size ranks. The vision model receives the actual PNG and the available color names. Each gets one attempt. Compare selections, hits and frames separately. Playback uses a real display clock. Timing can vary between matched runs.',
    sources,calls};
  fs.mkdirSync(output,{mode:0o700});
  fs.writeFileSync(path.join(output,'plan.json'),JSON.stringify(plan,null,2)+'\n',{mode:0o600,flag:'wx'});
  for(const item of calls){
    const row={...item};
    const choose=async({system,text,pictureText,rgb,signal})=>{
      const content=item.input!=='objects'?[{type:'text',text:item.input==='grounded'?text:pictureText},
        {type:'image_url',image_url:{url:picture(rgb)}}]:text;
      row.bitmap=sha(rgb);
      const messages=[{role:'system',content:system},{role:'user',content}];
      row.request=sha(JSON.stringify(messages));
      const r=await byType[item.input].client.complete({messages,maxTokens:10,temperature:0,signal,stream:item.input==='objects'});
      assert.equal(r.model,item.model);
      row.reply=r.text.slice(0,100);
      row.modelMs=+r.ms.toFixed(3);
      if(Number.isFinite(r.usage?.firstTextMs))row.modelFirstTextMs=+r.usage.firstTextMs.toFixed(3);
      return {text:r.text,input:item.input,provider:item.model};
    };
    try{row.game=await runRange({...item,file,choose});}
    catch(e){row.error=e.code==='target_unavailable'?'unverified target':'interrupted or unavailable';}
    fs.appendFileSync(path.join(output,'results.jsonl'),JSON.stringify(row)+'\n',{mode:0o600});
    const result=row.game;
    console.log(item.i,item.input,item.rule,result?.selection?.correct??'unknown',
      result?.hits,result?.attempts,result?.hiddenActions,result?.seen,row.modelMs,row.error||result?.ok);
  }
  for(const name of ['plan.json','results.jsonl'])
    fs.appendFileSync(path.join(output,'SHA256SUMS'),digest(path.join(output,name))+'  '+name+'\n',{mode:0o600});
}
module.exports={picture,run};
if(require.main===module)run(...process.argv.slice(2)).catch(()=>{console.error('Check the local model configurations, binary and new destination.');process.exitCode=1;});
