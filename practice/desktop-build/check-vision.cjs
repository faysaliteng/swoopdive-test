'use strict';
// Separate OS process from the speech engine. Their ONNX libraries can differ.
const assert=require('node:assert/strict');
const {Worker}=require('node:worker_threads');
const path=require('node:path');
const {createVisionHost}=require('../app/lib/vision-host');
(async()=>{
  const host=createVisionHost(()=>new Worker(path.resolve(__dirname,'../app/lib/vision-worker.js')));
  try {
    const pixels=new Uint8ClampedArray(320*180*4);
    for(let i=3;i<pixels.length;i+=4) pixels[i]=255;
    const start=performance.now();
    const result=await host.detect(pixels);
    assert.equal(result.ok,true,'Vision worker inference failed');
    console.log(JSON.stringify({nanoDetLoaded:true,scope:'One synthetic blank frame. No object accuracy test.',ms:Math.round(performance.now()-start)}));
  } finally {host.stop();}
})().catch(err=>{console.error(err);process.exitCode=1;});
