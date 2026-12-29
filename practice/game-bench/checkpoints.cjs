'use strict';
// A checkpoint is a real additional observation of the offline renderer.
// It cannot send input or extend an action. Reproduce the original press
// and release first, and subdivide only the remaining rest or idle period.
function checkpoints(interval,observe) {
  if(!Number.isInteger(interval)||interval<2||interval>12||typeof observe!=='function')
    throw Error('Invalid practice checkpoint interval');
  return {interval,observe};
}

async function playObserved(plan,game,check){
  let at=0,held=false,count=0;
  const advance=to=>{
    if(!Number.isSafeInteger(to)||to<at||to>plan.ticks)throw Error('Unordered practice actions');
    if(to>at)game.tick(to-at);
    at=to;
  };
  for(const event of plan.events) {
    advance(event.tick);
    count+=game.apply(event.action);
    held=!!event.action.down||!!event.action.keys?.length;
  }
  if(held)throw Error('Missing practice key or pointer release');
  const {interval,observe}=check;
  for(let next=Math.max(at,interval);next<=plan.ticks-2;next+=interval){
    advance(next);
    if(game.done)break;
    await observe();
  }
  advance(plan.ticks);
  return count;
}
module.exports={checkpoints,playObserved};
