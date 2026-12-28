'use strict';
// Run with a trusted extracted r3 source directory and local 320x180 RGBA clip.
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {distribution}=require('../src/latency');
const assert=require('node:assert/strict');
const W=320,H=180,size=4*W*H;
function controller(folder){
  const load=name=>require(path.resolve(folder,'src',name));
  return ()=> {
    const eye=load('motion-eye').createMotionEye({maxTracks:16,horizonMs:80});
    const coach=load('motion-coach').createMotionCoach();
    return (frame,delayMs)=>{
      const scene=eye.update(frame);
      const packet=coach.update(scene,{delayMs});
      return {scene,packet};
    };
  };
}
function texture(){
  const base=new Uint8ClampedArray(size);
  let state=17;
  for(let i=0;i<base.length;i++){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    base[i]=i%4===3?255:state>>>24;
  }
  return i=>{
    const pixels=base.slice(),offset=(5*i)%84;
    for(let y=30;y<145;y++){
      const dest=4*(y*W+40),src=dest+offset*4;
      pixels.set(base.subarray(src,src+167*4),dest);
    }
    return pixels;
  };
}
function square(x){
  const data=new Uint8ClampedArray(size);
  const row=new Uint8ClampedArray(16*4).fill(255);
  for(let y=60;y<76;y++)data.set(row,(y*W+x)*4);
  return data;
}
function compare(before,after,supply,hz){
  const times=[[],[]], detail=[0,0];
  let eyeDiffs=0,packetDiffs=0;
  for(let pass=0;pass<4;pass++){
    const engines=[before(),after()];
    for(let i=0;i<100;i++){
      const frame={width:W,height:H,data:supply(i),at:1000*i/hz};
      const results=[];
      for(const k of (i+pass)%2?[0,1]:[1,0]){
        const start=performance.now();
        results[k]=engines[k](frame,65);
        const elapsed=performance.now()-start;
        if(pass)times[k].push(elapsed);
      }
      if(!pass){
        if(JSON.stringify(results[0].scene)!==JSON.stringify(results[1].scene))eyeDiffs++;
        if(JSON.stringify(results[0].packet)!==JSON.stringify(results[1].packet))packetDiffs++;
        results.forEach((r,k)=>{detail[k]+=r.packet.tracks.filter(t=>t.usable).length;});
      }
    }
  }
  return {hz,uniqueFrames:100,eyeDiffs,packetDiffs,beforeEligible:detail[0],afterEligible:detail[1],
    beforeMs:distribution(times[0]),afterMs:distribution(times[1])};
}
function slow(make){
  // An unambiguous square moves at constant speed. The scorer includes
  // startup and all abstentions. Reinitialize for every 12-frame clip.
  let frames=0,eligible=0,hits=0;
  for(const [step,interval] of [[8,100],[20,100],[19,125],[24,150]]) {
    const run=make();
    for(let i=0;i<12;i++){
      frames++;
      const left=4+i*step;
      const {packet:p}=run({width:W,height:H,data:square(left),at:i*interval},65);
      if(p.tracks.length!==1 || !p.tracks[0].usable)continue;
      eligible++;
      if(Math.hypot(p.tracks[0].px-(left+8+step*p.horizonMs/interval),p.tracks[0].py-68)<=3)hits++;
    }
  }
  return {frames,eligible,hits};
}
if(!process.argv[2] || !process.argv[3])throw Error('Pass extracted r3 root and raw video path');
const before=controller(process.argv[2]),after=controller(path.resolve(__dirname,'..'));
const rgba=readFileSync(process.argv[3]);
assert.equal(rgba.length,100*size);
const video=compare(before,after,i=>rgba.subarray(i*size,(i+1)*size),10);
const dense=compare(before,after,texture(),60);
const simple=compare(before,after,i=>square(8+Math.floor(285*(.5-.5*Math.cos(i*.045)))),60);
const cadence={before:slow(before),after:slow(after)};
console.log(JSON.stringify({
  scope:'Glint r3 and current motion eye plus coach. Same 320x180 RGBA frames per pair, alternating order. First 100-frame pass for warm-up and exact output comparison, then three repeats for timing. No neural model, file decoding, screen capture, UI or input included. Host load affects timing. Eligible counts forecasted boxes, not verified objects.',
  sources:'Video is 100 frames of OpenCV vtest.avi from 5 s. Dense uses a 167x115 scrolling seeded texture, simple moves a 16x16 square. Cadence scores four twelve-frame clips at 100, 100, 125 and 150 ms intervals. A hit is a valid forecast within 3 px at its deadline, including startup in denominator.',
  cpu:require('node:os').cpus()[0].model,node:process.version,video,dense,simple,cadence
},null,2));
