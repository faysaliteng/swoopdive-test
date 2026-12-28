'use strict';
// node practice/box-decisions.js path/to/vtest.avi > practice/evidence/box-decisions-r4.json
// Paced, offline test. No clicks leave the process. No frame data is saved.
const {execFileSync}=require('node:child_process');
const {Worker}=require('node:worker_threads');
const {setTimeout:wait}=require('node:timers/promises');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {distribution}=require('../src/latency');
const {createVisionHost}=require('../app/lib/vision-host');
const {createBoxDecision,eventFor}=require('../src/visual-decision');
const {focusObservation}=require('../src/live-loop');
const width=320,height=180,size=width*height*4,count=100,period=100;
const sha='45cddc9490be69345cbdab64ca583be65987e864ca408038e648db99e10516cf';
const round=x=>Math.round(x*1000)/1000;

async function replay(file) {
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),sha,'Expected OpenCV samples/data/vtest.avi');
  const frames=execFileSync('ffmpeg',['-nostdin','-v','error','-ss','5','-i',file,'-an','-frames:v','100','-vf','scale=320:180','-f','rawvideo','-pix_fmt','rgba','pipe:1'],{maxBuffer:25e6});
  assert.equal(frames.length,size*count);
  const worker=createVisionHost(()=>new Worker(require.resolve('../app/lib/vision-worker')));
  const lane=createBoxDecision(width,height),rows=[],events=[];
  let id=null,prior=null,busy=null,selected=false;
  const start=performance.now();
  try {
    assert.ok((await worker.detect(new Uint8ClampedArray(size))).ok,'Worker warmup failed');
    const origin=performance.now();
    for(let i=0;i<count;i++){
      const due=origin+i*period;
      await wait(Math.max(0,due-performance.now()));
      const at=performance.now();
      const row={i,offsetMs:round(at-origin),paceErrorMs:round(at-due)};
      rows.push(row);
      if(busy){row.hold='worker busy';continue;}
      const pixels=new Uint8ClampedArray(frames.buffer,frames.byteOffset+i*size,size);
      busy=worker.detect(pixels).then(({ok,boxes})=>{
        const now=performance.now(),age=now-at;
        row.ageMs=round(age);
        if(!ok){row.hold='inference failed';return;}
        if(i===0) {
          selected=lane.select(boxes,288,98,at,now);
          // Keep a separate copy of the ID for AFTER-run scoring only.
          if(selected)id=boxes.find(b=>!b.ambiguous&&b.score>=.6&&288>=b.x&&288<=b.x+b.w&&98>=b.y&&98<=b.y+b.h).id;
          row.hold=selected?'selection':'selection rejected';
        } else {
          // Forecast the next video frame. No future detector outputs are available here.
          const plan=lane.update(boxes,at,now,Math.max(1,period-age));
          if(plan.action==='aim'){
            row.aim=[round(plan.px),round(plan.py)];
            row.radius=round(plan.radius);
            row.horizonMs=plan.horizonMs;
            const ready=performance.now();
            row.readyMs=round(ready-at);
            const packet=eventFor(plan,prior,ready);
            if(!packet)row.event='suppressed';
            else if(!focusObservation(packet))row.event='invalid';
            else if(events.length>=30||ready-(events.at(-1)??-Infinity)<150)row.event='limited';
            else {
              prior=plan;
              events.push(ready);
              row.event='local sink';
            }
          }else row.hold=plan.why;
        }
        const ref=boxes.find(b=>b.id===id&&!b.ambiguous);
        if(ref)row.center=[ref.x+ref.w/2,ref.y+ref.h/2];
      }).finally(()=>{busy=null;});
    }
    if(busy)await busy;
    return {selected,id,coldMs:round(origin-start),wallMs:round(performance.now()-origin),rows};
  } finally {worker.stop();}
}

function score({rows,...timing}){
  // The nine approximate manual centers in practice/video-model.js AFTER the
  // original selection. Never select another track or look up a nearest match.
  const labels=[[264,89],[252,81],[243,74],[243,67],[252,61],[263,56],[276,53],[289,49],[298,46]];
  function check(row,ref,tolerance){
    if(!row.aim)return {outcome:'no aim'};
    if(row.readyMs>=period||row.horizonMs!==period)return {outcome:'late'};
    if(!ref)return {outcome:'missing reference'};
    const d=Math.hypot(row.aim[0]-ref[0],row.aim[1]-ref[1]);
    return {outcome:d<=tolerance?'hit':'miss',distancePx:round(d)};
  }
  const countBy=(items,key)=>items.reduce((a,r)=>{const name=r[key];a[name]=(a[name]||0)+1;return a;},{});
  const manual=labels.map((xy,k)=>{
    const i=10*(k+1);
    return {i,xy,...check(rows[i-1],xy,8)};
  });
  const aims=rows.filter(r=>r.aim),holds=rows.filter(r=>r.hold);
  for(const r of aims)r.next=check(r,rows[r.i+1]?.center,r.radius);
  const submitted=aims.filter(r=>r.event==='local sink');
  const finished=rows.filter(r=>r.ageMs!=null),skipped=rows.length-finished.length;
  assert.equal(holds.length+aims.length,rows.length);
  assert.equal(aims.filter(r=>r.event==='invalid').length,0);
  const outcomes=items=>({hit:0,miss:0,late:0,'missing reference':0,...countBy(items,'outcome')});
  const boxes=outcomes(aims.map(r=>r.next));
  return {
    source:'OpenCV vtest.avi seconds 5 to 15 at 320x180 RGBA. SHA-256 checked before decoding in memory.',
    clipSha256:sha,model:'NanoDet-Plus m 1.5x 416',modelSha256:require('../app/lib/local-vision').sha,
    platform:process.platform,node:process.version,
    scope:'Paced 10 Hz prerecorded frames through the Node CPU worker and tracker. A single simulated preview selection at (288,98) on frame 0. No reselection, provider, device, input injection, capture or display. Age includes worker IPC and inference, excludes video decoding. Blank warmup measured separately.',
    scoring:'Target deadline is the next source frame (+100 ms), subtracting inference age before planning. Future boxes are the same detector ID and may be wrong. Hit requires center error within the plan radius. No aim, late and missing references get no credit. The last frame has no future box. Manual centers are approximate, sampled every second after selection, with an 8 px threshold. Scoring runs after replay.',
    sharing:'eventFor, focusObservation validation and simulated 150 ms / 30 event budget. Sent means accepted by an in-memory sink only.',
    ...timing,frames:rows.length,completed:finished.length,skipped,ageMs:distribution(finished.map(r=>r.ageMs)),
    eligible:aims.length,holds:holds.length,holdReasons:countBy(holds,'hold'),events:{'local sink':0,suppressed:0,limited:0,invalid:0,...countBy(aims,'event')},sent:submitted.length,
    readyMs:distribution(aims.map(r=>r.readyMs)),sameIdFrames:rows.filter(r=>r.center).length,
    futureBoxes:{...boxes,noAim:holds.length,allFrames:rows.length,uncredited:rows.length-boxes.hit,
      sentOutcomes:outcomes(submitted.map(r=>r.next))},
    manual:{outcomes:{'no aim':0,...outcomes(manual)},total:labels.length,checks:manual},rows
  };
}
module.exports={replay,score};
if(require.main===module)replay(process.argv[2]).then(data=>console.log(JSON.stringify(score(data),null,2))).catch(err=>{console.error(err);process.exitCode=1;});
