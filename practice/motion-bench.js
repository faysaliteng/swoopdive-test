'use strict';
// Offline replay only. The eye receives RGBA buffers and presentation timestamps.
// IDs, expected positions, the hidden intervals and future positions are held by
// this scorer. No hidden state or action interface is exposed to the eye.
const os = require('node:os');
const { createMotionEye } = require('../src/motion-eye');
const { distribution } = require('../src/latency');
const width=320, height=180, periodMs=1000/30;
const seeds=[17299,32519,70001,79997,99991,112291,128321,148153];

function scene(seed,kind) {
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const y=36+Math.floor(rand()*96), radius=6+Math.floor(rand()*6), speed=2.1+rand()*1.4;
  const phase=rand()*Math.PI;
  const colors=[[241,228,168],[255,70,88],[25,226,188],[138,157,255]];
  const rgb=colors[Math.floor(rand()*colors.length)];
  const bg=new Uint8Array(width*height);
  for(let k=0;k<bg.length;k++) bg[k]=10+Math.floor(rand()*135);
  const tiles=Array.from({length:32*32},()=>[rand()*255,rand()*255,rand()*255]);
  const position=i=>{
    const x=Math.round(160+(i-36)*speed);
    // Same visible frames as a crossing, but the hidden target reverses.
    return {x:kind==='reverse' && i>36 ? width-x : x,y:Math.round(y+13*Math.sin(i*0.066+phase))};
  };
  function render(i) {
    const data=new Uint8ClampedArray(width*height*4);
    for(let b=0;b<height;b++) for(let a=0;a<width;a++) {
      const j=4*(b*width+a);
      const v=kind==='pan'||kind==='texture'?bg[b*width+(a+width-(kind==='pan'?i:0))%width]:25;
      data[j]=v; data[j+1]=v; data[j+2]=v+10; data[j+3]=255;
    }
    function draw(cx,cy) {
      const r=kind==='texture'?14:radius;
      for(let v=-r;v<=r;v++) for(let u=-r;u<=r;u++) {
        if (kind!=='texture' && u*u+v*v>r*r) continue;
        const pixel=kind==='texture'?tiles[(v+r)*32+u+r]:rgb;
        data.set(pixel,4*((cy+v)*width+cx+u));
      }
    }
    const p=position(i);
    if(kind!=='hidden' || i<29 || i>34) draw(p.x,p.y);
    if((kind==='cross' || kind==='reverse')) draw(width-p.x,p.y);
    return {width,height,data,at:i*periodMs};
  }
  return {position,render};
}
function benchmark(kind) {
  const times=[], errors=[], predicted=[];
  let assessed=0, located=0, recovered=0, unknown=0, identityWarnings=0, extra=0, hiddenCount=0, hiddenClaim=0;
  for(const seed of seeds) {
    const eye=createMotionEye({horizonMs:100});
    const video=scene(seed,kind);
    let firstId, finalId;
    for(let i=0;i<72;i++) {
      const pixels=video.render(i);
      const t0=performance.now(); const frame=eye.update(pixels);
      times.push(performance.now()-t0);
      if(i<4) continue;
      const seen=frame.tracks.filter(t=>t.state==='visible');
      const targets=(kind==='cross' || kind==='reverse')?2:1;
      const p=video.position(i), future=video.position(i+3);
      const dist=t=>Math.hypot(t.x-p.x,t.y-p.y);
      if(kind==='hidden' && i>=29 && i<=34) {
        hiddenCount++;
        if(seen.some(t=>dist(t)<=5))hiddenClaim++;
        continue;
      }
      assessed++;
      extra+=Math.max(0,seen.length-targets);
      if(!seen.length || seen.some(t=>t.ambiguous)) unknown++;
      const hit=seen.sort((a,b)=>dist(a)-dist(b))[0];
      if(!hit || dist(hit)>5) continue;
      if(i===4)firstId=hit.id;
      if(i===71){ finalId=hit.id; if(hit.identityUncertain)identityWarnings++; }
      located++; errors.push(dist(hit));
      if(!hit.ambiguous && hit.confidence>0.55) predicted.push(Math.hypot(hit.predicted.x-future.x,hit.predicted.y-future.y));
    }
    if(firstId && firstId===finalId)recovered++;
    eye.reset();
  }
  return {assessed,located,coverage:+(located/assessed).toFixed(4),unknown,extra,
    endToEndSameId:recovered,identityWarnings,sequences:seeds.length,hiddenCount,hiddenClaim,
    errorPx:distribution(errors),forecast100msPx:distribution(predicted),processingMs:distribution(times)};
}
if(require.main===module) {
  const cases=['smooth','pan','hidden','cross','reverse','texture'];
  console.log(JSON.stringify({
    scope:'Synthetic uncompressed 320 x 180 RGBA, 30 Hz timestamps, no real display, no GPU. Processing excludes frame generation.',
    node:process.version,cpu:os.cpus()[0]?.model,seeds,cases:Object.fromEntries(cases.map(k=>[k,benchmark(k)])),
  },null,2));
}
module.exports={scene,benchmark};
