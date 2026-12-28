'use strict';
// Real program dispatcher and interpreter, isolated local input and model fixtures.
// 120 Hz game physics, 20 observations per simulated second. No leaderboard writes.
const {fork}=require('node:child_process'),path=require('node:path'),fs=require('node:fs');
const {load,width,height}=require('./stage.cjs');
const {policy}=require('./agent-policy.cjs');
const {computer}=require('../../test/helpers/computer');
const {readWord}=require('./probe.cjs');
const {distribution}=require('../../src/latency');
const {toolsForPlatform}=require('../../src/live-loop');
const keys={up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',space:' '};
async function run(bench,id,seconds,seed=1){
  const game=bench.open(id-1,seed);
  const {name,group,three,goal,limit}=game;
  const count=Math.min(seconds,limit)*20;
  let time=1000,frames=0,seen=0,tiles=0,eligible=0,active=0,moves=0,inputs=0,releases=0,tools=0;
  const costs=[],state={x:150,y:80,down:false,keys:[]};
  const start=performance.now();
  let capture,latest,previous=null,stopped=null;
  const {createCanvas,ImageData}=require('@napi-rs/canvas');
  const screen=createCanvas(800,500),ctx=screen.getContext('2d');
  let snapshot=null;
  const typing=/type a word/i.test(goal);
  const rgb=Buffer.alloc(width*height*3);
  function render(){
    latest=game.pixels(frames?1/20:0);
    if(!frames&&new Set(latest).size<12)throw Error('Empty render');
    const bytes=Buffer.from(latest.buffer,latest.byteOffset,latest.byteLength);
    if(!previous||!previous.equals(bytes)){
      pc.frame++;pc.still=0;previous=Buffer.from(bytes);snapshot=null;
    }
    for(let i=0,j=0;i<latest.length;i+=4){
      rgb[j++]=latest[i];rgb[j++]=latest[i+1];rgb[j++]=latest[i+2];
    }
  }
  const native={
    eyes:async ({ask,game:scoped,pid,gameWindow})=>{
      if(!scoped||pid!==7||(frames && gameWindow && gameWindow!=='practice'))throw Error('Unscoped capture');
      if(game.done||frames>=count)return {ok:false,error:'trial ended'};
      const p=ask[0].part;
      if(p.x||p.y||p.w!==width||p.h!==height||p.sampleW!==width||p.sampleH!==height)throw Error('Wrong viewport');
      if(!frames||!typing||!latest)render();
      frames++;time+=50;
      const s={...p,rgb:rgb.toString('base64')};
      latest=null;
      game.tick(6);
      capture=performance.now();
      return {ok:true,gameWindow:'practice',frame:frames,at:time,saw:[s]};
    },
    hand:async q=>{
      if(q.do==='off'){releases++;state.keys=[];state.down=false;if(!game.done)game.apply(state);return {ok:true};}
      if(q.do!=='keyup'&&(!q.game||q.pid!==7||q.gameWindow!=='practice'))throw Error('Unscoped input');
      if(game.done)return {ok:true};
      if(q.x!=null){
        if(q.x<0||q.y<0||q.x>=width||q.y>=height)throw Error('Outside game');
        state.x=q.x;state.y=q.y;
      }
      const k=keys[q.key]||q.key;
      if(q.do==='keydown'&&!state.keys.includes(k))state.keys=[...state.keys,k];
      if(q.do==='keyup')state.keys=state.keys.filter(x=>x!==k);
      if(q.do==='down'||q.do==='click')state.down=true;
      if(q.do==='up')state.down=false;
      moves++;
      inputs+=game.apply(state);
      if(q.do==='click'){state.down=false;if(!game.done)inputs+=game.apply(state);}
      return {ok:true};
    }
  };
  const pc=computer({native,deps:{platform:'win32',now:()=>time,
    onGameFrame:f=>{
      costs.push(performance.now()-capture);
      if(f.motion.length)seen++;
      if(f.targets.length)tiles++;
      if(f.targets.some(t=>t.state==='aim'))eligible++;
      if(f.cue)active++;
    }}});
  if(!toolsForPlatform('win32').some(t=>t.name==='react'))throw Error('Missing realtime tool');
  pc.maxMs=700000;
  pc.jpeg=()=>{
    if(!previous)render();
    if(!snapshot){
      ctx.putImageData(new ImageData(new Uint8ClampedArray(previous),width,height),0,0);
      snapshot=screen.toBuffer('image/jpeg',85).toString('base64');
    }
    return snapshot;
  };
  try{
    await pc.begin('Play this permitted local practice game. '+goal);
    while(!game.done&&frames<count){
      const before=frames,span=Math.min(count-frames,typing?16:240);
      let program=policy(goal,span);
      if(typing){
        render();
        const word=readWord({data:latest,width,height});
        program=program.replace('word=""','word='+JSON.stringify(word));
      }
      const result=await pc.do('react',{when:'program',ms:span*50+500,program});
      tools++;
      if(!game.done&&result?.stale&&result?.reason?.includes('same step')){
        stopped='unchanged screen';break;
      }
      if(!game.done&&(!result?.ok||frames-before!==span)){
        throw Error((result?.reason||result?.note||'No result')+' ['+(frames-before)+' / '+span+']');
      }
    }
  }finally{await pc.end();game.close();}
  if(!frames||!releases||costs.length!==frames)throw Error('Missing observations or release');
  return {id,name,group,three,seed,frames,tools,stopped,seen,tileFrames:tiles,aimFrames:eligible,cueFrames:active,handCommands:moves,
    inputs,releases,...game.result(),processingMs:distribution(costs),elapsedMs:Math.round(performance.now()-start)};
}
async function main(){
  const [root,dest,duration='12',ids='',seed='1']=process.argv.slice(2);
  const seconds=Number(duration);
  if(!root||!dest||!Number.isInteger(seconds)||seconds<1||seconds>600)throw Error('Expected source-directory output.json [seconds 1-600] [comma-separated IDs] [seed 1-10000]');
  const list=ids?ids.split(',').map(Number):Array.from({length:65},(_,i)=>i+1);
  if(!list.every(i=>Number.isInteger(i)&&i>0&&i<=65))throw Error('Invalid game');
  if(process.send){
    const bench=await load(path.resolve(root),list[0]>50);
    for(const id of list){
      try{process.send(await run(bench,id,seconds,Number(seed)));}
      catch(e){process.send({id,name:bench.list[id-1].name,error:e.message.slice(0,160)});}
    }
    return;
  }
  // Fresh processes avoid ANGLE texture-cache reuse across 3D games.
  const queue=list.slice().sort((a,b)=>b-a);
  const rows=[];
  const persist=()=>{
    rows.sort((a,b)=>a.id-b.id);
    fs.writeFileSync(dest,JSON.stringify(rows,null,2)+'\n');
  };
  async function next(){
    while(queue.length){
      const id=queue.shift();
      const child=fork(__filename,[root,dest,duration,String(id),seed],{env:{...process.env,LP_NUM_THREADS:'1'}});
      let row;
      child.on('message',m=>{row=m;});
      const code=await new Promise(resolve=>child.on('exit',(code,signal)=>resolve(signal||code)));
      if(code!==0||!row)row={id,error:'No result, process '+code};
      rows.push(row);persist();
      console.log(id,row.name,row.error||[row.frames,row.inputs,row.tileFrames,row.aimFrames,row.progress,row.win].join(' '));
    }
  }
  await Promise.all(Array.from({length:4},next));
  if(rows.some(r=>r.error))process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(String(e).slice(0,500));process.exitCode=1});
module.exports={run};
