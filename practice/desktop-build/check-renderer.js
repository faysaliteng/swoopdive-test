'use strict';
window.addEventListener('error',()=>{document.title='Glint practice failed';});
window.addEventListener('unhandledrejection',()=>{document.title='Glint practice failed';});
window.addEventListener('load',()=>{
  const el=id=>document.getElementById('eye-'+id);
  // Never invoke capture, connect an AI, or use OS input.
  el('play').click();
  const started=performance.now();
  let frames=0;
  function measure(){
    frames++;
    if(performance.now()-started<3200) return requestAnimationFrame(measure);
    const rate=parseInt(el('rate').textContent,10), coverage=parseInt(el('score').textContent,10);
    const running=frames>4 && rate>0 && coverage>0 && !el('stop').disabled;
    el('stop').click();
    document.title=running && el('stop').disabled ? 'Glint practice passed' : 'Glint practice failed';
  }
  requestAnimationFrame(measure);
});
