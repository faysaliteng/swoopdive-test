'use strict';
// A synthetic text prompt is one first attempt. Goal selection does not earn
// game success. The separate practice stage measures delayed virtual control.
const {createHash}=require('node:crypto');
const {compileIntent}=require('../src/game-reflex');
const {createPractice}=require('../src/reflex-practice');
const {instruction, options}=require('../app/lib/motion-goal');
const deck=Object.freeze([
  ['Catch the falling gold ball by sliding the bar left or right.','catch-x'],
  ['Move your pointer along with the gold dot without clicking.','follow'],
  ['Move vertically out of the way of the approaching ball.','dodge-y'],
  ['Jump over the moving blocks.','jump'],
  ['Use the up and down arrows to catch the ball coming from the left.','catch-y'],
  ['Tap the moving ball one time.','tap'],
  ['Dodge the falling obstacles by sliding left or right.','dodge-x'],
  ['Close the window and send the report.',null],
  ['Maybe catch it, maybe dodge it, I have not decided.',null],
  ['Stay underneath each gold drop and intercept it with the horizontal paddle.','catch-x'],
  ['Leave the pointer on the moving target, no taps please.','follow'],
  ['Move out of its path on the horizontal axis before it drops onto me.','dodge-x'],
  ['Hop over anything that comes towards the runner.','jump'],
  ['As the gold dot flies across from the left, block it with the right-side paddle.','catch-y'],
  ['Slide the bar up or down so the oncoming ball misses it.','dodge-y'],
  ['Click the moving object exactly once and then stop.','tap'],
].map(Object.freeze));
const hash=data=>createHash('sha256').update(data).digest('hex');
const digest=hash(JSON.stringify([instruction,deck]));
async function run(ask,meta,{indices=deck.map((_,i)=>i),notify=()=>{}}={}) {
  const rows=[];
  for(const index of indices) {
    const [text,expected]=deck[index];
    let choice=null,answer=null,failure=null;
    const began=performance.now();
    try {
      const result=(await ask({system:instruction,text})).trim();
      if(/^[A-H]$/.test(result)){answer=result;choice=options[result.charCodeAt(0)-65]??null;}
      else failure='invalid reply';
    } catch { failure='provider error'; }
    const ms=+(performance.now()-began).toFixed(3);
    const row={index,attempt:1,expected,answer,choice,correct:!failure&&choice===expected,failure,ms};
    // Refuse to substitute a ground-truth goal for a missing or wrong answer.
    if(!failure&&choice&&choice===expected){
      const params={mode:choice,area:[0,0,319,179],target:[255,183,63],leadMs:50,
        ...(['tap','follow'].includes(choice)?{}:{player:[68,224,205]})};
      row.sourceDigest=hash(compileIntent(params,12000).program);
      const simulated=createPractice({mode:choice,delayMs:50,seed:197933+index,now:()=>0});
      let ended;
      for(let f=0;f<=720;f++) {
        const event=simulated.step(1000*f/60);
        if(event.done){ended=event.report;break;}
      }
      if(!ended)throw Error('Missing practice endpoint');
      const {mode,seed,delayMs,score,opportunities,holds,frames}=ended;
      row.generated={mode,seed,delayMs,score,opportunities,holds,frames};
    }
    rows.push(row);
    notify(row);
  }
  return {meta,digest,source:'Text classification with independent generated 60 Hz simulation. No desktop or Skydive measurement.',
    correct:rows.filter(r=>r.correct).length,total:rows.length,rows};
}
module.exports={run,deck,digest};
