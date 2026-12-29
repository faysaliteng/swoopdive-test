'use strict';
(() => {
  const panel=$('motion-activity'),stop=$('motion-stop'),close=$('motion-close');
  const progress=$('motion-progress'),plan=$('motion-plan'),details=$('motion-evidence');
  const stages={permissions:'Checking permissions',opening:'Opening Brave',private:'Checking the new window',
    address:'Typing the site address',typed:'Checking the site address',website:'Waiting for the game',
    menu:'Finding the visible board',confirming:'Waiting for movement',playing:'Playing in Brave'};
  const call=action=>api.call('arcade',{action});
  function reveal(visible){
    $('motion-toggle').setAttribute('aria-expanded',String(visible));
    $('motion-receipt').hidden=!visible;
  }
  $('motion-toggle').onclick=()=>reveal($('motion-receipt').hidden);
  function update(s) {
    if(!s?.model)return;
    const finished=!s.running && s.result;
    stop.hidden=!s.running;stop.disabled=!!s.stopping;close.hidden=s.running;
    const stage=stages[s.brave];
    let label=s.planning?'Planning with '+s.model:s.stopping?'Stopping…':finished ?
      s.result==='round complete'?'Round complete':s.result==='target reached'?'Target reached':'Stopped · '+s.result+(stage?' · '+stage:''):stage||'Starting';
    if(s.food!=null && (s.moves||s.brave==='playing')) label+=' · '+s.food+' of '+s.goal+' food · '+s.moves+' moves';
    if(s.rain && (s.frames || s.attempts))label+=' · '+s.hits+' of '+s.attempts+' caught · '+s.directions+' arrow presses';
    if(s.turns)label+=' · '+s.confirmed+' of '+s.turns+' turns verified';
    progress.textContent=label;
    plan.textContent=(s.command ? s.model+' selected '+s.command+' in '+s.modelMs+' ms. ' : '')+
      (s.running?'Only your instruction goes to the model. Press Esc or move the mouse to stop.':
        Number.isFinite(s.p95)?s.p95.toFixed(1)+' ms from capture to key at p95.':'');
    details.hidden=!finished;
    if(!finished)reveal(false);
    $('motion-receipt').textContent=finished?JSON.stringify(s,null,2):'';
    const wasHidden=panel.hidden;panel.hidden=false;
    if(wasHidden)panel.scrollIntoView({block:'nearest'});
  }
  stop.onclick=()=>call('stop');
  close.onclick=()=>{panel.hidden=true;reveal(false);};
  window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden&&!stop.hidden)call('stop');});
  window.motionActivity={update};
  window.addEventListener('DOMContentLoaded',()=>call('state').then(update).catch(()=>{}));
})();
