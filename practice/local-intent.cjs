'use strict';
// A separate local provider can use the same frozen fictional requests and
// scoring as the Apple study. No desktop, tools, screen, microphone or cloud.
// node practice/local-intent.cjs <private-configuration.json> <new-results-dir>
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createOpenAICompatible}=require('../providers/openai-compatible');
const {design,protocol,requestFor,score}=require('./practical-intent.cjs');

const hash=data=>createHash('sha256').update(data).digest('hex');
const digest=object=>hash(JSON.stringify(object));
const round=v=>Math.round(v*1000)/1000;
const fileHash=name=>hash(fs.readFileSync(require.resolve(name),'utf8').replace(/\r\n/g,'\n'));
function local({baseUrl,model,apiKey},timeoutMs,fetchImpl=fetch) {
  const base=new URL(baseUrl);
  const localHost=base.hostname==='127.0.0.1'||base.hostname==='[::1]';
  assert.ok(base.protocol==='http:'&&localHost&&!base.username&&!base.password&&
    !base.search&&!base.hash&&/^\/(v1\/?)?$/.test(base.pathname));
  assert.ok(typeof model==='string'&&/^[a-zA-Z0-9._:/-]{1,120}$/.test(model));
  return createOpenAICompatible({baseUrl:base.href,model,apiKey,timeoutMs,fetch:(url,opts)=>{
    const dest=new URL(url);
    assert.ok(dest.origin===base.origin&&/^(\/v1)?\/chat\/completions$/.test(dest.pathname));
    return fetchImpl(dest.href,{...opts,redirect:'error'});
  }});
}
async function classify(provider,question,timeoutMs) {
  const t=performance.now();
  try {
    const r=await provider.complete({messages:[{role:'system',content:question.system},
      {role:'user',content:question.text}],signal:AbortSignal.timeout(timeoutMs),maxTokens:8,temperature:0});
    const ms=round(performance.now()-t);
    if(typeof r.text!=='string'||Buffer.byteLength(r.text)>8192)throw Error('Invalid local response');
    return {elapsedMs:ms,providerMs:ms,reply:r.text,error:null};
  }catch(e){
    return {elapsedMs:round(performance.now()-t),providerMs:null,reply:null,
      error:e?.code==='timeout'||e?.name==='TimeoutError'?'timeout':'request_failed'};
  }
}
async function run(config,dir) {
  const plan=design();
  const spec={...protocol(plan),provider:fileHash('../providers/openai-compatible'),
    runner:fileHash(__filename),scorer:fileHash('./practical-intent.cjs'),model:config.model,
    transport:'Loopback chat completions, one call per request, max 8 tokens, temperature 0.'};
  const client=local(config,spec.timeoutMs);
  fs.mkdirSync(dir,{mode:0o700});
  const save=(file,data)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(data,null,2)+'\n',{mode:0o600,flag:'wx'});
  save('plan.json',{frozenAt:new Date().toISOString(),protocol:spec});
  save('questions.json',plan.questions);save('key.json',plan.key);
  const warm=await classify(client,{system:spec.system,text:spec.warmup},spec.timeoutMs);
  save('warmup.json',warm);
  assert.ok(warm.error===null,'The local model did not respond');
  const records=[];
  for(const item of plan.questions){
    const request=requestFor(item);
    const row={n:records.length+1,id:item.id,attempt:1,request:digest(request),...await classify(client,request,spec.timeoutMs)};
    fs.appendFileSync(path.join(dir,'responses.jsonl'),JSON.stringify(row)+'\n',{mode:0o600});
    records.push(row);
    if(records.length%20===0)console.log(records.length,'first responses recorded');
  }
  const report=score(plan,records);
  save('report.json',report);
  return report.summary;
}
function verify(dir) {
  const load=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
  const spec=load('plan.json').protocol,plan=design();
  assert.equal(spec.scorer,fileHash('./practical-intent.cjs'));
  assert.equal(spec.runner,fileHash(__filename));
  assert.equal(spec.provider,fileHash('../providers/openai-compatible'));
  assert.deepEqual(load('questions.json'),plan.questions);
  assert.deepEqual(load('key.json'),plan.key);
  assert.equal(spec.system,protocol(plan).system);
  const rows=fs.readFileSync(path.join(dir,'responses.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  const result=score(plan,rows);
  assert.deepEqual(result,load('report.json'));
  return result.summary;
}
module.exports={local,run,verify};
if(require.main===module){
  const [config,dir]=process.argv.slice(2);
  Promise.resolve().then(()=>config==='--verify'?verify(dir):run(JSON.parse(fs.readFileSync(config)),dir))
    .then(summary=>console.log(JSON.stringify(summary)))
    .catch(()=>{console.error('Check the local model, its loopback configuration and output directory.');process.exitCode=1;});
}
