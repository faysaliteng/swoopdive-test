'use strict';
// Source clip is external. Never save frames or ship the clip. Test annotations
// are approximate centers of one rightmost walker sampled before inference.
const {execFileSync}=require('node:child_process');
const {Worker}=require('node:worker_threads');
const fs=require('node:fs'),path=require('node:path');
const {setTimeout:wait}=require('node:timers/promises');
const {distribution}=require('../src/latency');
const {createMotionEye}=require('../src/motion-eye');
const {createMotionCoach}=require('../src/motion-coach');
const root=process.argv[3]?path.resolve(process.argv[3]):path.resolve(__dirname,'..');
const local=rel=>require(path.join(root,'app/lib',rel));
const clip=process.argv[2];
const hash='45cddc9490be69345cbdab64ca583be65987e864ca408038e648db99e10516cf';
const labels=[[288,98],[264,89],[252,81],[243,74],[243,67],[252,61],[263,56],[276,53],[289,49],[298,46]];
async function run(){
  if(!clip || require('node:crypto').createHash('sha256').update(fs.readFileSync(clip)).digest('hex')!==hash)throw Error('Provide OpenCV samples/data/vtest.avi matching the recorded hash');
  const frames=execFileSync('ffmpeg',['-nostdin','-v','error','-ss','5','-i',clip,'-an','-frames:v','100','-vf','scale=320:180','-f','rawvideo','-pix_fmt','rgba','pipe:1'],{maxBuffer:25e6});
  const size=320*180*4;
  if(frames.length!==size*100)throw Error('Unexpected clip length');
  const worker=local('vision-host').createVisionHost(()=>new Worker(path.join(root,'app/lib/vision-worker.js')));
  const eye=createMotionEye(),coach=createMotionCoach();
  const frame=i=>new Uint8ClampedArray(frames.buffer,frames.byteOffset+i*size,size);
  let start=performance.now(), completed=0, busy=null, skipped=0, recognized=0;
  const duration=[],motion=[],annotated=[],records=[];
  try {
    // Use a blank frame for cold start and keep its time separate.
    const warm=await worker.detect(new Uint8ClampedArray(size));
    if(!warm.ok)throw Error('Vision model did not initialize');
    const coldMs=Math.round(performance.now()-start);
    start=performance.now();
    for(let i=0;i<100;i++){
      await wait(Math.max(0,start+100*i-performance.now()));
      const at=performance.now(), data=frame(i);
      const scene=eye.update({width:320,height:180,at,data});
      coach.update(scene);
      motion.push(performance.now()-at);
      if(busy){skipped++; continue;}
      busy=worker.detect(data).then(r=>{
        if(!r.ok)throw Error('Detector failed');
        duration.push(performance.now()-at);
        completed++;
        const people=r.boxes.filter(b=>b.label==='person');
        if(people.length)recognized++;
        if(i%10===0){
          const [x,y]=labels[i/10];
          const scored=people.map(b=>({id:b.id,distance:Math.round(10*Math.hypot(x-b.x-b.w/2,y-b.y-b.h/2))/10})).sort((a,b)=>a.distance-b.distance);
          annotated.push({i,x,y,nearest:scored[0]||null});
        }
        records.push({i,count:people.length}); busy=null;
      });
    }
    if(busy)await busy;
    const match=annotated.filter(a=>a.nearest && a.nearest.distance<=8);
    const first=annotated.find(a=>a.i===0)?.nearest;
    console.log(JSON.stringify({model:'NanoDet-Plus m 1.5x 416',modelSha256:local('local-vision').sha,clipSha256:hash,
      source:'OpenCV vtest.avi, seconds 5 to 15, resized to 320x180, 10 fps',
      scope:'Paced prerecorded pixels through the local Node worker and motion engine on Linux. Time from starting motion analysis to the neural result includes worker IPC. Excludes video decode and display.',
      coldMs,wallMs:Math.round(performance.now()-start),completed,skipped,recognized,latencyMs:distribution(duration),
      motionMs:distribution(motion),manualCheck:{sampled:10,within8px:match.length,within8pxWithFirstId:match.filter(a=>a.nearest.id===first?.id).length,annotated},records},null,2));
  } finally { worker.stop(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
