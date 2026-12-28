'use strict';
const {frameOK}=require('./local-vision');
// One in flight, zero waiting. The host clock provides capture intervals.
// No file paths, model names or device handles are accepted from the renderer.
function createVisionHost(spawn) {
  let worker,pending,deadline;
  function finish(result) {
    clearTimeout(deadline);
    if(pending)pending(result);
    pending=null;
  }
  function stop() {
    const w=worker;
    worker=null;
    if(w)try{w.kill?w.kill():w.terminate();}catch{}
    finish({ok:false});
  }
  async function detect(frame){
    if(pending || !frameOK(frame))return {ok:false};
    if(!worker) {
      let w;
      try { w=worker=spawn(); }
      catch {return {ok:false};}
      w.on('message',m=>{
        if(w!==worker || !pending)return;
        if(!m || !m.ok || !Array.isArray(m.boxes))return stop();
        finish(m);
        deadline=setTimeout(stop,5000);
        deadline.unref?.();
      });
      for(const e of ['error','exit'])w.on(e,()=>{if(w===worker)stop();});
    }
    clearTimeout(deadline);
    return new Promise(resolve=>{
      pending=resolve;
      deadline=setTimeout(stop,4500);
      try {worker.postMessage({frame,at:performance.now()});}catch{stop();}
    });
  }
  return {detect,stop};
}
module.exports={createVisionHost};
