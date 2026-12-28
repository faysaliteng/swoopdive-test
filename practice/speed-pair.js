'use strict';
// Use a trusted previous source folder. ABBA alternation shares each actual
// rendered frame between versions. Includes both perception and prediction.
const {distribution}=require('../src/latency');
const path=require('node:path');
const width=320,height=180;
function loop(base){
  const from=name=>require(path.resolve(base,'src/'+name));
  const eye=from('motion-eye').createMotionEye({horizonMs:80});
  const coach=from('motion-coach').createMotionCoach({reflect:true});
  const times=[];
  return {times, run(frame,record){
    const begin=performance.now();
    const s=eye.update(frame);
    const p=coach.update(s,{delayMs:70});
    const cost=performance.now()-begin;
    if(record)times.push(cost);
    return p.tracks.length;
  }};
}
async function run(){
  if(!process.argv[2])throw Error('Give a trusted previous source directory');
  const old=loop(process.argv[2]),revised=loop(path.resolve(__dirname,'..'));
  const pixels=new Uint8ClampedArray(width*height*4);
  const reflect=(v,d)=>d-Math.abs(v%(d*2)-d);
  for(let i=0;i<2160;i++){
    const t=i/60;
    const x=12+Math.round(reflect(30+t*223+15*Math.sin(7.5*t),296));
    const y=12+Math.round(reflect(30+t*128+18*Math.sin(5.7*t),156));
    pixels.fill(0);
    for(let dy=-10;dy<=10;dy++)for(let dx=-10;dx<=10;dx++)if(dx*dx+dy*dy<=100){
      const idx=((y+dy)*width+x+dx)*4;
      pixels[idx]=70;pixels[idx+1]=229;pixels[idx+2]=244;pixels[idx+3]=255;
    }
    const frame={data:pixels,width,height,at:t*1000};
    for(const controller of i%4===0||i%4===3?[old,revised]:[revised,old])controller.run(frame,i>=160);
  }
  console.log(JSON.stringify({scope:'Alternating 2,000 paired local vision + forecast updates at 320x180, one moving disk. 160 warmup frames excluded. Simulated timestamps, no display, video capture, neural detector or input dispatch.',cpu:require('node:os').cpus()[0].model,node:process.version,beforeMs:distribution(old.times),afterMs:distribution(revised.times)},null,2));
}
run().catch(e=>{console.error(e);process.exitCode=1;});
