'use strict';
// Supervised source launcher. Importing this file performs no desktop or network operations.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createHash,randomUUID}=require('node:crypto');
const {setTimeout:sleep}=require('node:timers/promises');
const {DEFAULT_MODEL}=require('../../providers/realtime');
const catalog=require('./catalog-r6.json');
const providers=['openai','gemini'];
const stops=['denied','scope-lost','provider-failed','tool-refused','input-refused','operator-stop',
  'timeout','agent-done','agent-stopped','agent-asked','agent-failed','setup-failed'];
const outcomes=['won','lost','unfinished','unknown'];
const counts=['elapsedMs','images','tools','programs','observations','aims','peakAgeMs',
  'handRequests','handAccepted','buttons','keys','moves','releases'];
const schema='swoopdive.windows.supervised.v1';
const usage='node practice/game-bench/windows-live.cjs --provider openai|gemini --game 1..65|3d|2d|all [--out directory]\nnode practice/game-bench/windows-live.cjs --verify file.json';
const fail=message=>{throw new Error(message);};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function parse(args){
  if(args.length===2&&args[0]==='--verify'&&args[1]&&!args[1].startsWith('-'))return {verify:args[1]};
  const opts={};
  for(let i=0;i<args.length;i+=2){
    const k=args[i],v=args[i+1];
    if(!['--game','--provider','--out'].includes(k)||Object.hasOwn(opts,k)||!v||v.startsWith('-'))fail(usage);
    opts[k]=v;
  }
  if(!providers.includes(opts['--provider'])||!(/^(?:all|3d|2d|[1-9]|[1-5][0-9]|6[0-5])$/).test(opts['--game']))fail(usage);
  if(catalog.length!==65||catalog.some((g,i)=>g.id!==i+1||typeof g.name!=='string'||!g.name||
    !Number.isSafeInteger(g.limit)||g.limit<1||g.limit>600||typeof g.three!=='boolean'))fail('Invalid game catalog.');
  return {provider:opts['--provider'],games:catalog.filter(g=>opts['--game']==='all'||
    opts['--game']===(g.three?'3d':'2d')||g.id===Number(opts['--game'])),
    out:path.resolve(opts['--out']||'windows-live-results')};
}
function preflight(opts,platform,env,interactive){
  if(platform!=='win32')fail('A Windows desktop is required. No trial was started.');
  if(!interactive)fail('Use an interactive terminal with the operator present.');
  const key=opts.provider==='openai'?'OPENAI_API_KEY':'GEMINI_API_KEY';
  if(!env[key]?.trim())fail('Missing '+key+'. No trial was started.');
  return key;
}
function report(row){
  const fields=['schema','id','provider','model','started','approved','connected','outcome','stop',...counts];
  if(!row||Object.keys(row).length!==fields.length||fields.some(k=>!Object.hasOwn(row,k))||
     row.schema!==schema||!Number.isSafeInteger(row.id)||!catalog[row.id-1]||
     !providers.includes(row.provider)||row.model!==DEFAULT_MODEL[row.provider]||
     typeof row.approved!=='boolean'||typeof row.connected!=='boolean'||
     !outcomes.includes(row.outcome)||!stops.includes(row.stop)||
     typeof row.started!=='string'||!Number.isFinite(Date.parse(row.started))||new Date(row.started).toISOString()!==row.started||
     counts.some(k=>!Number.isSafeInteger(row[k])||row[k]<0)||
     row.handAccepted!==row.buttons+row.keys+row.moves||row.handRequests<row.handAccepted||
     row.programs>row.tools||(!row.approved&&row.connected)||
     (!row.connected&&(row.images||row.tools))||(!row.programs&&(row.observations||row.handRequests))||
     (!row.observations&&(row.handAccepted||row.aims||row.peakAgeMs))||
     (row.outcome==='won'&&(!row.handAccepted||!row.images)))fail('Invalid live evidence.');
  const record=Object.fromEntries(fields.map(k=>[k,row[k]]));
  return {record,sha256:hash(record)};
}
function verify(value){
  if(!value||Object.keys(value).length!==2||!Object.hasOwn(value,'record')||!Object.hasOwn(value,'sha256'))fail('Invalid report.');
  const expected=report(value.record);
  if(value.sha256!==expected.sha256)fail('Report checksum mismatch.');
  return expected.record;
}
function localOrigin(url){
  try {
    if(typeof url!=='string'||!/^https?:\/\//i.test(url))return null;
    const u=new URL(url);
    return ['http:','https:'].includes(u.protocol)&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&
      !u.username&&!u.password ? u.origin : null;
  } catch { return null; }
}
function documentOrigin(doc){
  if(doc?.role!=='AXWebArea')return null;
  // Chrome and Gecko normally expose an origin in url. Some Windows UIA
  // providers give a Document only its ValuePattern address.
  const origin=localOrigin(doc.url||doc.value);
  if(typeof doc.value==='string'&&/^https?:\/\//i.test(doc.value)&&localOrigin(doc.value)!==origin)return null;
  return origin;
}
function gameKey(id,key,bound){
  if(!bound||!Number.isSafeInteger(id)||!catalog[id-1]||typeof key!=='string')return false;
  if(/^(?:left|right|up|down|space)$/i.test(key))return true;
  const name=catalog[id-1].name;
  if(name==='Typing Defense')return /^[a-z]$/i.test(key);
  if(name==='Falling Notes')return /^[dfjk]$/i.test(key);
  return /^[wasdzx]$/i.test(key);
}
function taskFor(game){
  const letters=game.name==='Falling Notes'?'D F J K':game.name==='Typing Defense'?'A through Z, one plain letter at a time':'W A S D Z X';
  return [
    'Play only the authorized local game '+game.name+'. Read the objective and controls from its visible board.',
    'Use react with when="program" and gameView for decisions. Select an inclusive rectangle inside the visible playfield.',
    'For local suggestions the eighth argument is the exact game profile. Use gameView(l,t,r,b,[],40,[],'+JSON.stringify(game.name)+') with your measured bounds.',
    'For an exact board grid optionally append [cols,rows] as argument nine, at most 20 each. Inspect board.cells in row-major order and board.changes for changed indices.',
    'Refresh with gameView() before acting. The advice slot can be null, hold, or {state:"suggest",kind,keys[],ms,rest,x,y,x2,y2} with relevant fields only.',
    'Verify every suggestion against the rules. On hold, release and observe again. For motion check flow.dx, flow.dy, flow.intervalMs and flow.expansion. At confidence >=0.3 each flow.cells entry can include residual rx,ry after camera motion.',
    'Use only in-bounds pointer input or left, right, up, down, space and '+letters+' when the game has keyboard focus.',
    'Do not navigate, open dialogs, change settings, type in fields, use other apps or submit results. Stop when the game ends or scope is uncertain.'
  ].join(' ');
}
const inside=(outer,r)=>[r?.x,r?.y,r?.w,r?.h].every(Number.isSafeInteger)&&r.w>0&&r.h>0&&
  r.x>=outer.x&&r.y>=outer.y&&r.x+r.w<=outer.x+outer.w&&r.y+r.h<=outer.y+outer.h;

// Require one visible browser document. Read UI Automation only to establish and
// revalidate scope. The provider receives the cropped picture, never this tree.
async function board(native){
  const a=await native.keys(),pid=a?.app?.pid;
  if(!Number.isSafeInteger(pid)||pid<=0||!Number.isSafeInteger(a.window)||a.window<=0||
    !/^(?:chrome|msedge|firefox)(?:\.exe)?$/i.test(a.app.bundleId))fail('scope-lost');
  const raw=await native.tree({pid,budgetMs:1700,maxNodes:4500});
  if(raw?.app?.pid!==pid||raw?.focus?.secure||raw.secureFrames?.length)fail('scope-lost');
  const docs=raw.nodes.filter(n=>n.role==='AXWebArea'&&n.w>=300&&n.h>=160&&!n.off);
  const doc=docs[0],origin=documentOrigin(doc);
  if(docs.length!==1||!origin||raw.nodes.filter(n=>n.p===-1).length!==1)fail('scope-lost');
  const nodes=new Map(raw.nodes.map(n=>[n.i,n]));
  const focus=raw.nodes.filter(n=>n.focused===true);
  let field=focus.length===1?focus[0]:null;
  const editable=/TextField|TextArea|ComboBox|SearchField|Secure/i;
  let keyboard=false;
  if(raw.focusKnown===true&&raw.focus?.inTree&&!editable.test(raw.focus.role)){
    for(let n=0;n<100&&field;n++){
      if(field.off||editable.test(field.role))break;
      if(field===doc){keyboard=true;break;}
      field=nodes.get(field.p);
    }
  }
  let root=doc;
  for(let n=0;n<100&&root?.p>=0;n++)root=nodes.get(root.p);
  if(root?.i!==0||root.p!==-1)fail('scope-lost');
  const crop={x:Math.ceil(doc.x),y:Math.ceil(doc.y),w:Math.floor(doc.x+doc.w)-Math.ceil(doc.x),h:Math.floor(doc.y+doc.h)-Math.ceil(doc.y)};
  if(!inside(root,crop)||crop.w<300||crop.h<160||crop.w>8192||crop.h>8192)fail('scope-lost');
  const b=await native.keys();
  if(a.window!==b?.window||pid!==b?.app?.pid)fail('scope-lost');
  const address=localOrigin(doc.value)===origin?doc.value:doc.url;
  const identity=hash([address,doc.title||'']);
  return {pid,window:a.window,token:a.window.toString(16).toUpperCase(),origin,identity,crop,keyboard,raw};
}
function same(a,b){
  return a.pid===b.pid&&a.window===b.window&&a.origin===b.origin&&a.identity===b.identity&&
    ['x','y','w','h'].every(k=>a.crop[k]===b.crop[k]);
}
function scoped(raw,selected,row,stop,isOpen,hasGrant){
  const {pid,crop,token}=selected;
  const block=(why='scope-lost')=>{stop(why);fail(why);};
  async function check(){
    if(!isOpen())block();
    const current=await board(raw).catch(()=>null);
    if(!current||!same(selected,current)||!isOpen())block();
    return current;
  }
  const api={platform:'win32'};
  for(const name of ['available','status','ping','monitorBin','monitorSpawn','activity','watchStatus','watchStop','stop','letGo','beside']){
    if(raw[name])api[name]=raw[name];
  }
  api.tree=async()=> (await check()).raw;
  api.front=async()=>{const r=await raw.front();if(r.front?.pid!==pid)block();return r;};
  api.keys=async()=>{const r=await raw.keys();if(r.app?.pid!==pid||r.window!==selected.window)block();return r;};
  api.watchStart=async q=>{
    await check();
    const w=await raw.watchStart({...q,crop,pid});
    if(w.scope!=='window'||w.originX!==crop.x||w.originY!==crop.y||w.pointsWidth!==crop.w||w.pointsHeight!==crop.h)block();
    return w;
  };
  api.frame=async q=>{
    await check();
    const f=await raw.frame(q);
    if(!inside(crop,{x:f.originX,y:f.originY,w:f.pointsWidth,h:f.pointsHeight}))block();
    await check();
    return f;
  };
  let keyboardAt=-Infinity;
  const letterGame=['Falling Notes','Typing Defense'].includes(catalog[row.id-1].name);
  api.eyes=async q=>{
    const part=q.ask?.[0]?.part;
    if(!isOpen()||!hasGrant()||q.game!==true||q.pid!==pid||(q.gameWindow!==undefined&&q.gameWindow!==token)||
       q.ask?.length!==1||!inside(crop,part)||!part.sampleW||!part.sampleH)block();
    // Verify the keyboard target before acquiring a timed sample. A slow UIA
    // lookup between a forecast and dispatch would make the forecast stale.
    if(letterGame||performance.now()-keyboardAt>=100){
      const current=await check();
      keyboardAt=current.keyboard?performance.now():-Infinity;
    }
    const result=await raw.eyes({...q,gameWindow:token}).catch(()=>null);
    if(!isOpen()||result?.gameWindow!==token)block();
    return result;
  };
  api.hand=async q=>{
    if(q.do==='off'||q.do==='keyup'){row.releases++;return raw.hand(q);}
    row.handRequests++;
    const key=q.do==='keydown';
    if(!isOpen()||!hasGrant()||!row.observations||q.game!==true||q.pid!==pid||q.gameWindow!==token||
       !(key?gameKey(row.id,q.key,performance.now()-keyboardAt<=120):
         ['move','click','down','up'].includes(q.do)&&inside(crop,{x:q.x,y:q.y,w:1,h:1})))block('input-refused');
    const ack=await raw.hand(q).catch(()=>null);
    if(!ack?.ok)block('input-refused');
    if(!ack.early){
      row.handAccepted++;
      row[key?'keys':q.do==='move'?'moves':'buttons']++;
    }
    return ack;
  };
  return api;
}

async function trial(game,backend,realtime,rl){
  const {createAgent}=require('../..');
  const {createWinNative}=require('../../src/native');
  const {askWithDialog}=require('../../src/dialog');
  const {takeTurn}=require('../../src/one-at-a-time');
  const raw=createWinNative({leaveAsks:()=>true});
  const row={schema,id:game.id,provider:backend,model:realtime.model,started:new Date().toISOString(),
    approved:false,connected:false,outcome:'unknown',stop:'setup-failed',...Object.fromEntries(counts.map(k=>[k,0]))};
  let reason='',agent,session,timer,began,dialog=false,controlGrant=false;
  const stop=why=>{reason||=why;agent?.stop('user');};
  const interrupt=()=>stop('operator-stop');
  const allowed=()=>row.approved&&!reason&&!dialog;
  const ask=async opts=>{
    if(reason||dialog)return false;
    dialog=true;
    try {return await askWithDialog(opts);}
    finally {dialog=false;}
  };
  rl.on('SIGINT',interrupt);
  try {
    await raw.ping();
    console.log('Switch to the permitted local game window now. Selecting in 7 seconds.');
    await sleep(7000);
    const selected=await board(raw).catch(()=>fail('scope-lost'));
    row.approved=await ask({title:'SwoopDive supervised game trial',lines:[
      'Game '+game.id+' · '+game.name,'Board origin '+selected.origin,
      'Share the visible browser document with '+backend+' / '+row.model+' for up to '+game.limit+' seconds?',
      'This permits supervised gameplay input and may incur API charges. Keep the board unobstructed.',
      'Allow only if this is the correct game, local board and window. Press Escape twice to stop.'
    ]});
    if(!row.approved||reason){reason||='denied';return row;}
    if(!same(selected,await board(raw).catch(()=>fail('scope-lost'))))fail('scope-lost');
    const native=scoped(raw,selected,row,stop,allowed,()=>controlGrant);
    const tools=new Set(['react','look','wait','done','ask']);
    const provider={...realtime,open:async opts=>{
      if(!allowed())fail('scope-lost');
      session=await realtime.open({...opts,tools:opts.tools.filter(t=>tools.has(t.name)),onEvent:event=>{
        if(event.kind==='toolCall'){
          if(!tools.has(event.name)||(event.name==='react'&&event.args?.when!=='program')){
            stop('tool-refused');return;
          }
          if(event.name==='react'&&event.args.program)row.programs++;
        }
        if(event.kind==='error')stop('provider-failed');
        opts.onEvent(event);
      }});
      row.connected=true;
      return session;
    }};
    agent=createAgent({native,realtime:provider,turn:takeTurn,vault:null,openApp:null,openTerminal:null,
      systemQuestions:false,approvals:'ask',ownPointer:false,
      grantsFile:path.join(os.tmpdir(),randomUUID()+'.trial-grants.json'),
      journal:{append:()=>{}},
      requestGrant:async({app,signal})=>{
        if(app?.pid!==selected.pid)return false;
        const yes=await ask({title:'Allow game controls?',signal,
          lines:['Use limited gameplay controls in the selected browser for this trial only?']});
        if(!yes){stop('denied');return false;}
        const current=await board(raw).catch(()=>null);
        if(!current||!same(current,selected)){stop('scope-lost');return false;}
        controlGrant=allowed();
        return controlGrant;
      },
      confirm:ask,
      onGameFrame:frame=>{row.observations++;row.aims+=frame.targets.filter(t=>t.state==='aim').length;
        row.peakAgeMs=Math.max(row.peakAgeMs,Math.ceil(frame.ageMs));}
    });
    began=Date.now();
    timer=setTimeout(()=>stop('timeout'),game.limit*1000);
    const result=await agent.run({view:'app',mode:'drive',maxMs:game.limit*1000,
      task:taskFor(game)});
    reason||=({denied:'denied',done:'agent-done',stopped:'agent-stopped',asked:'agent-asked',timeout:'timeout'})[result?.status]||
      (row.connected?'agent-failed':'provider-failed');
  } catch(e) {
    reason||=stops.includes(e.message)?e.message:'setup-failed';
  } finally {
    clearTimeout(timer);
    row.stop=reason||'setup-failed';
    if(began)row.elapsedMs=Date.now()-began;
    if(session){
      const stats=session.stats();row.images=stats.sentFrames;row.tools=stats.toolCalls;
    }
    rl.off('SIGINT',interrupt);
    if(row.handRequests)await raw.hand({do:'off'}).catch(()=>{});
    await agent?.close().catch(()=>{});
    raw.stop();
  }
  return row;
}

async function main(args){
  const opts=parse(args);
  if(opts.verify){
    const r=verify(JSON.parse(fs.readFileSync(opts.verify,'utf8')));
    console.log('Checksum and fields valid. This does not certify a win.',r);return;
  }
  const key=preflight(opts,process.platform,process.env,process.stdin.isTTY&&process.stdout.isTTY);
  const realtime=require('../..').createRealtime({backend:opts.provider,apiKey:process.env[key].trim()});
  delete process.env.OPENAI_API_KEY;delete process.env.GEMINI_API_KEY;
  if(!realtime.available())fail('Realtime provider unavailable. Install the source dependencies.');
  fs.mkdirSync(opts.out,{recursive:true});
  const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
  try {
    for(const game of opts.games){
      const answer=await rl.question('\n'+game.id+' · '+game.name+' · '+game.limit+' s. Type start, skip, or quit. ');
      if(answer==='skip')continue;
      if(answer!=='start')break;
      const row=await trial(game,opts.provider,realtime,rl);
      console.log('Stopped',row.stop,'Images',row.images,'Tools',row.tools,'Game observations',row.observations,'Accepted hand actions',row.handAccepted);
      if(row.handAccepted&&row.images&&row.connected){
        const outcome=await rl.question('Operator observation only. Type won, lost, unfinished, or unknown. ');
        row.outcome=outcomes.includes(outcome)?outcome:'unknown';
      }
      const filename=path.join(opts.out,'game-'+game.id+'-'+randomUUID()+'.json');
      fs.writeFileSync(filename,JSON.stringify(report(row),null,2)+'\n',{flag:'wx',mode:0o600});
      console.log('Saved',filename);
      if(['operator-stop','agent-stopped','denied'].includes(row.stop))break;
    }
  }finally{rl.close();}
}
module.exports={parse,preflight,report,verify,localOrigin,documentOrigin,gameKey,taskFor};
if(require.main===module)main(process.argv.slice(2)).catch(err=>{
  const known=[usage,'A Windows desktop is required.','Use an interactive','Missing OPENAI_API_KEY','Missing GEMINI_API_KEY','Realtime provider unavailable.','Invalid game catalog.','Invalid live evidence.','Invalid report.','Report checksum mismatch.'];
  console.error(known.some(s=>err.message?.startsWith(s))?err.message:'Launch or verification failed. Check the source dependencies, local report path and terminal.');
  process.exitCode=1;
});
