'use strict';
(() => {
  const panel=$('snake-card'), speed=$('snake-speed'), goal=$('snake-goal');
  const job=$('job-snake'), eye=$('eye-snake'), start=$('snake-start'), stop=$('snake-stop');
  const close=$('snake-dismiss'), progress=$('snake-progress');
  const call=(action,more={})=>api.call('arcade',{action,...more});
  let supported=false;
  function show() {
    page('job');
    panel.hidden=false;
    job.setAttribute('aria-expanded','true');
    if (!speed.disabled) speed.focus();
    panel.scrollIntoView({block:'nearest'});
  }
  function update(s, open=false) {
    if (!s?.supported) return;
    supported=true;
    eye.hidden=job.hidden=false;
    start.disabled=close.disabled=speed.disabled=goal.disabled=s.running;
    stop.disabled=!s.running || s.stopping;
    if (s.running) {speed.value=String(s.level);goal.value=String(s.goal);}
    if (open) show();
    if (s.food==null) return;
    const stage=({permissions:'Checking Mac permissions',opening:'Opening a private Brave window',private:'Checking the new window',address:'Typing playsnake.org',typed:'Checking the address',website:'Waiting for the game',menu:'Finding the visible board',playing:'Playing in Brave'})[s.brave];
    const message = s.stopping ? 'Stopping…' : s.result ? (s.result==='target reached' ? 'Food target reached' : 'Stopped — '+s.result) : stage || (s.moves ? 'Playing' : 'Opening the game…');
    const extra = s.turns ? ' · '+s.confirmed+' of '+s.turns+' turns verified' : '';
    const timing = Number.isFinite(s.p95) ? ' · '+s.p95.toFixed(1)+' ms from capture to key at p95' : '';
    $('snake-evidence').hidden=!s.result;
    $('snake-receipt').textContent=s.result ? JSON.stringify(s,null,2) : '';
    progress.textContent=message+' · '+s.food+' of '+s.goal+' food · '+s.moves+' observed moves'+extra+timing;
  }
  eye.onclick=()=>{ if (!$('eye-stop').disabled) $('eye-stop').click(); show(); };
  job.onclick=show;
  close.onclick=()=>{panel.hidden=true;job.setAttribute('aria-expanded','false');job.focus();};
  start.onclick=async event=>{
    if (!event.isTrusted || start.disabled) return;
    start.disabled=true;
    try {
      const current=await call('start',{confirmed:true,level:Number(speed.value),goal:Number(goal.value)});
      if (!current?.ok) throw Error(current?.error || 'The game could not start.');
      update(current);
    } catch (e) {
      progress.textContent=e.message;
      start.disabled=false;
    }
  };
  stop.onclick=()=>call('stop');
  window.addEventListener('keydown',e=>{ if(e.key==='Escape' && !stop.disabled) call('stop'); });
  window.snakePanel={ update, possible:t=>supported && typeof t==='string' && /\bsnake\b|playsnake\.org/i.test(t) };
  window.addEventListener('DOMContentLoaded',()=>call('state').then(s=>update(s)).catch(()=>{}));
})();
