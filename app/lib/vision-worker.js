'use strict';
// Electron starts this module in its own utility process. The offline harness
// uses the identical code via worker_threads. No renderer or model API access.
const {load}=require('./local-vision');
const update=require('./object-tracks').tracker();
const parent=process.parentPort || require('node:worker_threads').parentPort;
let model;
parent.on('message',async event=>{
  const {frame,at}=process.parentPort ? event.data : event;
  try {
    model ||= load();
    const boxes=await (await model).detect(frame);
    parent.postMessage({ok:true,boxes:update(boxes,at)});
  } catch (_) {
    parent.postMessage({ok:false});
  } finally { if(frame && frame.fill)frame.fill(0); }
});
