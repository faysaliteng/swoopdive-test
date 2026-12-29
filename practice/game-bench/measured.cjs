'use strict';
// Offline evaluation of local advisers on the pinned external game renderer.
// No OS input, screen, microphone or account. The default uses virtual time.
// Add --wall-seconds=30 to advance physics against actual monotonic elapsed time.
// A subsequent render may change without input. visibleOutcome remains unknown.
const fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto');
const {fork}=require('node:child_process');
const {createGameView}=require('../../src/game-view');
const {createVisualPolicy,specialist,observationTicks}=require('../../src/game-visual-policy');
const {createGameTiming,distribution}=require('../../src/latency');
const {load,width,height}=require('./stage.cjs');
const {random,input}=require('./learn-r6.cjs');
const {createWallClock,virtualPlan}=require('./wall-clock.cjs');
const {checkpoints,playObserved}=require('./checkpoints.cjs');
const catalog=require('./catalog-r6.json'), pin=require('./pinned.json');

function check(ok,message){if(!ok)throw Error(message);}
// Match the adviser's priority. A hand-written practice heuristic is not a
// learned policy even when the same title also appears in the weights file.
function profileFor(name){
  if(name==='Fruit Storm')return 'game-fruit.json';
  if(name==='Air Hockey')return 'game-hockey.json';
  return createVisualPolicy(name)?'game-visual-policy.js':'game-policies.json';
}
function outcome(r){
  if(r.error)return 'failure';
  if(!r.commands)return 'no input';
  if(r.win)return 'win';
  return r.progress>0?'partial':'no progress';
}
function wallOption(value){
  if(value===undefined)return {};
  check(/^--wall-seconds=[1-9][0-9]{0,2}$/.test(value),'Expected --wall-seconds=1 to 600');
  const wallSeconds=Number(value.split('=')[1]);
  check(wallSeconds<=600,'Invalid wall budget');
  return {wallSeconds};
}
async function evaluate(root,id,seed,{wallSeconds,observeTicks=0}={}){
  const entry=catalog[id-1];
  check(entry&&entry.id===id&&Number.isInteger(seed)&&seed>=1&&seed<=10000,'Invalid game or seed');
  check(wallSeconds===undefined||(Number.isInteger(wallSeconds)&&wallSeconds>=1&&wallSeconds<=600),'Invalid wall budget');
  const profile=profileFor(entry.name),heuristic=profile==='game-visual-policy.js';
  const sha=createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,'../../src',profile))).digest('hex');
  const sourceHashes={[profile]:sha};
  const moduleName=heuristic&&specialist(entry.name)?.source;
  if(moduleName){
    sourceHashes[moduleName]=createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,'../../src',moduleName))).digest('hex');
  }
  const passiveMs=[];
  let passiveReads=0,phase='startup',refusalPhase=null;
  check(!observeTicks||entry.three,'Practice checkpoints are reserved for 3D trials');
  check(!observeTicks||!['Rail Runner','Coast Race'].includes(entry.name),entry.name+' requires a fresh player decision at every observation');
  const checkpoint=observeTicks===0?null:checkpoints(observeTicks,async()=>{
    phase='checkpoint';
    await view.observeOnly();
    phase='rest';
    passiveReads++;
    passiveMs.push(performance.now()-encoded);
  });
  const wall=performance.now(),b=await load(root,entry.three);
  const game=b.open(id-1,seed);
  check(game.name===entry.name&&game.three===entry.three,'Catalog drift');
  const rgb=Buffer.alloc(width*height*3);
  const timing=createGameTiming({limit:4096}),compute=[],response=[],readback=[],holds={};
  let ticks=0,last=0,steps=0,suggestions=0,tentative=0,commands=0,held=0,firstAt=null;
  let observed,encoded,lastInput=null,reason='time budget',error=null;
  let firstWall=null,decisions=0,proposals=0;
  const ended=Symbol('budget or game ended');
  const pace=wallSeconds===undefined?null:createWallClock(game,Math.min(wallSeconds,entry.limit));
  const clock=()=>pace?pace.elapsed():Math.round(ticks/120*1000);
  const view=createGameView({
    point:(x,y)=>({x,y}),toSeen:p=>p,active:()=>true,now:clock,random:random(seed*37+id*13),timing,
    practiceObserver:!!checkpoint,
    capture:async q=>{
      const at=pace?.capture();
      if(at===null)throw ended;
      if(pace)ticks=pace.ticks;
      observed=performance.now();
      const data=game.pixels((ticks-last)/120);last=ticks;
      if(lastInput!==null){readback.push(performance.now()-lastInput);lastInput=null;}
      for(let i=0,j=0;i<data.length;i+=4){rgb[j++]=data[i];rgb[j++]=data[i+1];rgb[j++]=data[i+2];}
      const part=q.ask[0].part;
      check(part.sampleW===width&&part.sampleH===height,'Bad sample');
      const row={frame:++steps,at:at??clock(),saw:[{...part,rgb:rgb.toString('base64')}]};
      encoded=performance.now();
      return row;
    }
  });
  const cap=entry.limit*120;
  const holdTicks=observationTicks(entry.name);
  const observedGame={get done(){return game.done;},tick(n){game.tick(n);ticks+=n;}};
  const hold=why=>{
    held++;holds[why]=(holds[why]||0)+1;
    // Re-observe before the motion tracker's 200 ms discontinuity threshold.
    // An unsupported decision is never converted into a guessed action.
    if(pace)return pace.hold(holdTicks,checkpoint);
    const skip=Math.min(cap-ticks,holdTicks);
    if(checkpoint)return playObserved({events:[],ticks:skip},observedGame,checkpoint);
    game.tick(skip);ticks+=skip;
  };
  try{
    // First rasterization can exceed the observation lease for 2D and 3D.
    // Discard that frame and charge its full cost to the same wall budget.
    if(pace)pace.prime();
    while(pace?pace.active():ticks<cap&&!game.done){
      phase='decision';
      const v=steps?await view.gameView():await view.gameView(0,0,width-1,height-1,[],40,[],game.name);
      compute.push(performance.now()-encoded);
      const a=v.advice;
      decisions++;
      phase='dispatch';
      if(a?.state==='suggest')proposals++;
      if(pace){
        // Account for drawing, readback and inference before validating or
        // applying an action. A completed game cannot accept a delayed reply.
        pace.sync();
        if(!pace.active())break;
      }
      if(a.state==='hold'){
        if(a.reason==='no positive training examples'){reason=a.reason;held++;holds[reason]=1;break;}
        await hold(a.reason||'hold');continue;
      }
      check(a.state==='suggest'&&Number.isFinite(a.ms+a.rest),'Invalid model output');
      const permitted=()=>view.valid(a)&&(a.kind!=='drag'||view.valid({x:a.x2,y:a.y2}));
      if(!permitted()){await hold('lock or endpoint rejected');continue;}
      const elapsed=Math.round(a.ms*.12)+Math.round(a.rest*.12);
      if(elapsed<=0||(!pace&&ticks+elapsed>cap))break;
      suggestions++;if(a.tentative)tentative++;
      let first=true;
      const shim={
        tick:game.tick,
        apply(action){
          if(!first)return game.apply(action);
          if(pace&&!permitted())throw Error('Game decision expired before virtual input');
          first=false;
          const mark=view.trace();
          mark('dispatch');
          const when=pace?.elapsed(),sentAt=performance.now(),count=game.apply(action);
          mark('ack');
          if(count){
            if(firstAt===null){
              firstAt=pace?Math.round(pace.ticks*1000/120):clock();
              if(pace)firstWall=when;
            }
            response.push(sentAt-observed);lastInput=performance.now();
          }
          return count;
        }
      };
      const apply=action=>{
        const count=shim.apply(action);
        commands+=count;
        return count;
      };
      if(pace)await pace.play(virtualPlan(a),apply,checkpoint);
      else if(checkpoint)await playObserved(virtualPlan(a),{
        apply,tick:observedGame.tick,get done(){return game.done;}
      },checkpoint);
      else {commands+=input(a,shim);ticks+=elapsed;}
    }
  }catch(e){
    // Stop instead of reacquiring a different scene under the old authorization.
    if(e!==ended){
      refusalPhase=phase;
      reason='observation refused';error=String(e.message||e).slice(0,180);
    }
  }
  try{
    if(pace)pace.sync();
    const measured=pace?.report();
    const result=game.result();
    const row={id,name:game.name,three:entry.three,seed,attempt:1,revision:pin.revision,
      mode:'offline virtual game controls',profile,modelSHA256:heuristic?null:sha,device:process.platform+'-'+process.arch,
      node:process.version,renderer:entry.three?String(b.gpu):'@napi-rs/canvas',limitSeconds:entry.limit,
      steps,commands,suggestions,tentative,held,holds,holdTicks,reason:result.win?'game signaled win':reason,error,
      firstInputSimulationMs:firstAt,...result,wallMs:+(performance.now()-wall).toFixed(3),
      stages:timing.report(),frameToSuggestionMs:distribution(compute),
      sampleToVirtualInputMs:distribution(response),nextRenderAfterInputMs:distribution(readback)};
    if(checkpoint)Object.assign(row,{decisionFrames:decisions,passiveReads,observeTicks,refusalPhase,
      passiveComputeMs:distribution(passiveMs),refusedReads:steps-decisions-passiveReads});
    row.outcome=outcome(row);
    Object.assign(row,{sourceHashes,controller:heuristic?'local visual heuristic':'frozen local visual adviser',
      provider:null,input:'renderer callbacks',osInput:false});
    if(heuristic)Object.assign(row,{
      controller:'local visual heuristic',policySHA256:sha,heuristicSuggestions:proposals,modelSuggestions:0
    });
    if(pace)Object.assign(row,{
      mode:'offline wall-clock physics with virtual game controls',
      controller:row.controller??'frozen local visual adviser',provider:null,input:'renderer callbacks',osInput:false,
      requestedWallSeconds:wallSeconds,shortTrial:wallSeconds<entry.limit,
      decisionFrames:decisions,modelSuggestions:heuristic?0:proposals,firstInputWallMs:firstWall===null?null:+firstWall.toFixed(3),
      outcomeSource:'pinned renderer game.result()',verifiedWin:row.outcome==='win'&&result.win===true,
      ...measured
    });
    return row;
  }finally{rgb.fill(0);view.clear();game.close();}
}
async function main(){
  const [root,dst,value,...rest]=process.argv.slice(2);
  const flag=rest.at(-1)?.startsWith('--')?rest.pop():undefined;
  const options=wallOption(flag);
  check(rest.length<=1,'Expected optional IDs then --wall-seconds=N');
  const [ids]=rest;
  const seed=Number(value);
  check(root&&dst&&Number.isInteger(seed)&&seed>=1&&seed<=10000,'Expected checkout, new results directory, seed and optional comma-separated IDs');
  const list=ids?ids.split(',').map(Number):[...catalog.filter(c=>c.three),...catalog.filter(c=>!c.three)].map(c=>c.id);
  check(list.length&&list.every(id=>Number.isSafeInteger(id)&&catalog[id-1])&&new Set(list).size===list.length,'Bad IDs');
  if(process.send){process.send(await evaluate(root,list[0],seed,options));return;}
  fs.mkdirSync(dst,{recursive:false});
  for(const id of list){
    const proc=fork(__filename,[path.resolve(root),path.resolve(dst),String(seed),String(id),...(flag?[flag]:[])],{env:{...process.env,LP_NUM_THREADS:'1',OMP_NUM_THREADS:'1'}});
    let row;
    proc.on('message',r=>{row=r;});
    const code=await new Promise(resolve=>proc.on('exit',(c,s)=>resolve(s||c)));
    if(code||!row){row={id,seed,outcome:'failure',error:'Renderer exited '+code};process.exitCode=1;}
    if(row.error)process.exitCode=1;
    fs.writeFileSync(path.join(dst,id+'.json'),JSON.stringify(row)+'\n',{flag:'wx'});
    console.log(id,row.name,row.outcome,row.commands,row.steps);
  }
}
if(require.main===module)main().catch(e=>{console.error(String(e).slice(0,180));process.exitCode=1;});
module.exports={evaluate,outcome,wallOption,profileFor};
