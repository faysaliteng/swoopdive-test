'use strict';
// A single subscription request for the generated Mac practice board.
// Only fixed prompts and a bounded description of the practice pixels are
// sent. The child inherits neither provider keys nor a desktop session.
const {createSurvey}=require('../../src/field-track');
const {geometry,system,question,rules,same}=require('./motion-survey');
const validModel=id=>typeof id==='string'&&/^[a-zA-Z0-9._-]{1,80}$/.test(id);

function codexChoice(model,client=require('../../src/cli-lines'),source=process.env) {
  if(!validModel(model))throw Error('Choose a Codex model first.');
  const command=client.findAgent('codex');
  if(!command)throw Error('Codex CLI not found.');
  const env={PATH:'/usr/bin:/bin:/usr/sbin:/sbin',LANG:'en_US.UTF-8'};
  for(const key of ['HOME','TMPDIR','CODEX_HOME'])if(source[key])env[key]=source[key];
  return ({system,text,signal})=>client.askAgent({kind:'codex',command,env,model,
    rules:system,text,ms:8150,signal,motion:true});
}

// Fast mode is a second opinion on a goal explicitly chosen by the user.
// No response, including a correct one, can issue or modify a command.
// Measure the board again after the reply before recording agreement.
function createReview({mode,incoming,pattern,choose,signal,now,ms,model}){
  if(!rules.includes(mode)||typeof choose!=='function'||!validModel(model))throw Error('Invalid review');
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted)cancel();
  const eye=createSurvey({x:0,y:0,w:320,h:180,sampleW:320,sampleH:180},p=>p);
  const began=now(),until=began+Math.min(ms,9000);
  let count=0,frames=0,atReply=null,requested=null,answered=null,choice=null;
  let previous=null,measured=null,code=null,firstAfter=null;
  const active=()=>!code&&!controller.signal.aborted;
  function end(status){
    if(!code)code=status;
    signal?.removeEventListener('abort',cancel);
    cancel();eye.reset();
  }
  function observe(data,at){
    if(!active())return;
    if(now()>=until)return end(requested===null?'no_measurement':'timeout');
    frames++;
    // Skip all inspection while the provider is thinking. The existing
    // reflex and its independent frame lease continue at full speed.
    if(requested!==null&&answered===null)return;
    if(answered!==null){
      if(at<=answered)return;
      if(firstAfter===null){eye.reset();previous=null;firstAfter=frames;}
    }
    try{eye.observe({width:320,height:180,data,at},{targets:[]},{});}
    catch{end('interrupted');return;}
    const current=geometry(eye.detections(),++count);
    const stable=same(previous,current);
    previous=current;
    if(count<7||!stable)return;
    if(answered!==null){
      end(!same(measured,current)?'changed':choice===mode?'agreed':'different');
      return;
    }
    if(current.incoming!==incoming||current.target!==(pattern?'motion':'gold')||
        current.axis!==mode.slice(-1))return;
    measured=current;requested=now();
    const text=question(mode.split('-')[0],current.reading);
    void Promise.resolve().then(()=>active()?choose({system,text,signal:controller.signal}):null).then(answer=>{
      if(!active())return;
      answered=now();atReply=frames;
      if(answered>=until||answered<requested)return end('timeout');
      const letter=typeof answer==='string'?answer.trim():'';
      if(!/^[A-D]$/.test(letter))return end('uncertain');
      choice=rules[letter.charCodeAt(0)-65];
    },()=>{if(active())end('unavailable');});
  }
  function finish(){
    end(signal?.aborted?'stopped':requested===null?'no_measurement':'timeout');
    return {model,code,choice,advisoryOnly:true,measurement:measured?.reading||null,
      modelMs:answered===null?null:Math.round(answered-requested),
      requestedMs:requested===null?null:Math.round(requested-began),
      replyMs:answered===null?null:Math.round(answered-began),
      frames,atReply,firstAfter,inspected:count};
  }
  return {observe,finish};
}
module.exports={createReview,codexChoice,validModel};
