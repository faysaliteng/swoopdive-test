'use strict';
// A user starts these jobs through the usual task field. The model picks a
// bounded visual tool. It cannot provide URLs, input strings, keys or code.
const {codexChoice,validModel}=require('./motion-codex');
const {createArcade}=require('./arcade');
const system=[
  'You are the planner for a Mac desktop agent. Choose a tool that completes the user request.',
  'Only the text of the request is supplied. No screenshot is available. You cannot browse or use other tools.',
  'GRID SLUG plays the online growing snake with real cursor navigation and arrow keys at slow speed.',
  'GRID WORM does the same at medium speed. GRID PYTHON uses the fastest speed.',
  'Use medium speed when the user has no preference. The visual controller steers and checks each turn locally.',
  'PADDLE CATCH is for the offline Raincatch game. It moves a horizontal paddle under falling objects.',
  'If none fits, output STOP. Return exactly one tool command, without explanation.'
].join('\n');
const commands=['GRID SLUG','GRID WORM','GRID PYTHON','PADDLE CATCH'];
const validText=t=>typeof t==='string' && t.length>0 && t.length<=164 && !/[\r\n\x00-\x1f]/.test(t);
function scope(text,application=''){
  if(!validText(text)||typeof application!=='string'||(application&&!/^brave(?: browser)?$/i.test(application.trim())))return null;
  const s=text.trim().toLowerCase().replace(/\s+/g,' ').replace(/[.!?]$/,'');
  // A plain Snake request selects the same fixed site in Brave. No pasted instructions, unknown
  // arguments, alternative domains, credentials, other apps or extra steps.
  if(/^(?:(?:can|could|will|would) you )?(?:please )?(?:open brave and )?(?:play|start) (?:the )?raincatch(?: game)?(?: in brave)?(?: and catch the falling objects| using (?:the )?arrow keys)?(?: now)?$/.test(s))
    return {tool:'rain',level:3};
  const grid=/^(?:(?:can|could|will|would) you )?(?:please )?(?:open (?:the )?brave(?: browser)? and )?(?:play|start|win(?: at)?) (?:the |a game of )?(?:(?:snake(?: game)? (?:on |at ))?(?:https:\/\/)?playsnake\.org\/?|snake(?: game)?)(?: (?:in|on|using|with) (?:the )?brave(?: browser)?)?(?: (?:at|on) (slow|medium|fast|fastest|slug|worm|python)(?: speed)?)?(?: (?:using|with) (?:the )?(?:keyboard|arrow keys))?(?: (?:and )?(?:collect|eat) (10|30|50|100|200|250|300|312)(?: food| apples)?)?(?: please| now)?$/.exec(s);
  if(!grid)return null;
  const speed=['slow','slug'].includes(grid[1])?0:['medium','worm'].includes(grid[1])?1:grid[1]?2:null;
  return {tool:'grid',level:speed,goal:Number(grid[2]||30)};
}
function createMotionJobs({settings,focused,busy,notify,choose=codexChoice,now=()=>Number(process.hrtime.bigint())/1e6,
  make=createArcade,platform=process.platform}){
  let pending=null,meta=null,last=null;
  const emit=s=>{last={...s,...meta};notify(last);};
  const pilot=make({platform,busy,notify:emit});
  const state=()=>last||pilot.state();
  const active=()=>!!pending||pilot.active();
  function stop(){
    if(pending){
      const p=pending;pending=null;meta={...meta,planning:false};p.abort();
      emit({supported:true,running:false,result:'stopped'});
    }
    pilot.stop();
  }
  function request(text,app){
    const allowed=scope(text,app);
    if(!allowed||platform!=='darwin')return null;
    if(active()||busy())return {ok:false,error:'Finish the current activity first.'};
    const s=settings(),model=s.planModels?.codex?.id;
    if(s.backend!=='plan'||s.plan!=='codex'||!validModel(model))
      return {ok:false,error:'Select a Codex subscription model in AI to use live controls in Brave.'};
    if(!pilot.state().supported)return {ok:false,error:'The desktop control helper is unavailable.'};
    if(!focused())return {ok:false,error:'Focus SwoopDive and start the job again.'};
    const job=pending=new AbortController(),start=now();
    meta={model,planning:true};
    emit({running:true,supported:true});
    const fail=reason=>{
      if(pending!==job)return;
      pending=null;job.abort();meta={...meta,planning:false};
      emit({running:false,supported:true,result:reason});
    };
    void Promise.resolve().then(()=>pending===job ? choose(model)({system,text,signal:job.signal}):null).then(answer=>{
      if(pending!==job || job.signal.aborted)return;
      const elapsed=now()-start;
      if(!Number.isFinite(elapsed)||elapsed<0||elapsed>10000)return fail('model reply expired');
      const current=settings();
      if(busy()||!focused()||current.backend!=='plan'||current.plan!=='codex'||current.planModels?.codex?.id!==model)
        return fail('focus or model changed');
      const level=commands.indexOf(typeof answer==='string'?answer.trim():'');
      if(level<0 || (allowed.tool==='rain')!==(level===3) || (allowed.level!==null && level!==allowed.level))return fail('model did not choose a matching tool');
      meta={model,planning:false,modelMs:Math.round(elapsed),command:commands[level]};
      pending=null;
      let r;
      try{r=pilot.start(level===3 ? {tool:'rain',confirmed:true}:{level,goal:allowed.goal,confirmed:true});}catch{pilot.stop();}
      if(!r?.ok)emit({running:false,supported:true,result:'controller could not start'});
    }).catch(()=>fail(now()-start>=8000?'Codex took too long to reply':'Codex could not finish this request'));
    return {ok:true,quick:false};
  }
  return {request,active,stop,state};
}
module.exports={scope,createMotionJobs};
