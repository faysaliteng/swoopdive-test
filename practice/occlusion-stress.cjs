'use strict';
// Synthetic, noisy and randomly oriented. Never forwards coordinates to an input device.
const {crossing,paths,rng}=require('./scenes'), {createTracks}=require('../src/plays');
function compare(count,seed0,amplitude){
 const stats={};
 for(const kind of ['cross','turn','bounce','indistinguishable']){
  let passes=0,switches=0,wrong=0,trustedWrong=0,trustedTotal=0;
  for(let i=0;i<count;i++){
   const seed=( seed0+i*2654435761)>>>0;
   const rand=rng(seed),angle=rand()*Math.PI,c=Math.cos(angle),s=Math.sin(angle);
   const noise=()=>kind==='indistinguishable'?0:amplitude*(rand()-.5);
   const frames=paths(seed,kind==='indistinguishable'?'turn':kind).map(f=>({...f,items:f.items.map(p=>{
     const y=kind==='indistinguishable'?20:p.y;
     return {...p,x:p.x*c-y*s+noise(),y:p.x*s+y*c+noise()};
   })}));
   const score=crossing(frames,'global');
   passes+=+score.pass;switches+=score.switches;wrong+=score.wrong;
   const tracker=createTracks(); let initial;
   for(const frame of frames){
    const seen=tracker(frame.items,frame.time);
    if(!seen.length)continue;
    const obj=seen[frame.oracle];initial??=obj.id;
    if(frame.time>=1020 && tracker.trusted(obj,seen,100)){
      trustedTotal++;if(obj.id!==initial)trustedWrong++;
    }
   }
  }
  stats[kind]={count,passes,switches,wrong,trustedWrong,trustedTotal};
 }
 return stats;
}
module.exports={compare};
if(require.main===module)console.log(JSON.stringify({seed:58050491,noise:2.5,results:compare(512,58050491,2.5)},null,2));
