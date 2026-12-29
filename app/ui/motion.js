'use strict';
(() => {
  const el = name => document.getElementById('eye-'+name);
  const page = document.getElementById('motion');
  const view = el('canvas'), ctx = view.getContext('2d');
  const source = document.createElement('canvas'), video = document.createElement('video');
  const width = source.width = 320, height = source.height = 180;
  const pixels = source.getContext('2d',{willReadFrequently:true});
  video.muted = true; video.playsInline = true;
  const focus = GlintFocus.createMotionFocus();
  const eye = SwoopMotion.createMotionEye({horizonMs:80,maxTracks:16});
  let job, epoch = 0, request = 0, stream, sample, sampleAt;
  const delay = () => Number(el('delay').value);
  let choosing=0, choiceId=0;
  const askGoal=(action,text)=>window.swoopdive.call('motionGoal',{action,text});
  const groupMode=()=>['catch-x','catch-y','dodge-x','dodge-y'].includes(el('mode').value);
  const incoming=()=>groupMode()&&el('count').value==='3';
  const canTrack=()=>el('mode').value!=='tap';
  const trackMovement=()=>canTrack()&&el('track').value==='pattern';
  const refreshGroup=()=>{
    el('group').hidden=!groupMode();
    el('live').hidden=!groupMode();
    el('appearance').hidden=!canTrack();
  };
  el('mode').onchange=refreshGroup;
  el('count').onchange=refreshGroup;
  refreshGroup();
  const goalButtons=busy=>{
    for (const id of ['mode','count','track','prompt','choose','run','range','level','rule','identify','read','engine']) el(id).disabled=busy;
  };
  const range=(action,options={})=>window.swoopdive.call('motionRange',{action,...options});
  let confirmedModel='';
  function disclosure(){
    const rule=el('engine').value;
    el('disclosure').textContent=rule==='observe'?
      'Apple Intelligence chooses the controls from motion measurements. The clock keeps running while it decides.':
      (rule==='review'?'Play your selected goal immediately. Codex checks it without steering. ':
        'Keep watching the board while Codex chooses the controls. ')+
      'Start sends one text report of generated movement to '+(confirmedModel||'your selected model')+
      ' through your Codex CLI subscription. No screen images or audio.';
  }
  el('engine').onchange=disclosure;
  const refreshRange=()=>range('state').then(r=>{
    if(r?.ok&&r.supported){confirmedModel=r.codexModel||'';disclosure();el('native').hidden=false;}
  }).catch(()=>{});
  if(window.swoopdive)void refreshRange();
  function cancelChoice(){
    if(!choosing)return;
    choosing=0;
    void askGoal('stop').catch(()=>{});
    el('choice').textContent='Suggestion canceled.';
    el('stop').disabled=true;goalButtons(false);
  }
  if(window.swoopdive)void askGoal('status').then(r=>{
    if(r?.ok&&r.supported)el('planner').hidden=false;
  }).catch(()=>{});
  el('choose').onclick=async()=>{
    const text=el('prompt').value.trim();
    if(!text){el('choice').textContent='Enter a move to practice.';el('prompt').focus();return;}
    if(job||choosing||document.hidden||page.hidden)return;
    const id=choosing=++choiceId;
    goalButtons(true);
    el('stop').disabled=false;
    el('choice').textContent='Choosing a practice goal on this Mac…';
    const reply=await askGoal('choose',text).catch(()=>null);
    if(choosing!==id)return;
    choosing=0;goalButtons(false);el('stop').disabled=true;
    if(document.hidden||page.hidden||text!==el('prompt').value.trim())return;
    if(reply?.ok && [...el('mode').options].some(o=>o.value===reply.mode)){
      el('mode').value=reply.mode;refreshGroup();
      el('choice').textContent='Suggested “'+el('mode').selectedOptions[0].textContent+'” in '+reply.ms+' ms. Review it, then press Run goal.';
    }else{
      el('choice').textContent=reply?.reason==='uncertain'?'I could not choose one move. Pick a goal below.':
        'The local Apple model could not choose a goal. Select one below or check Apple Intelligence in System Settings.';
    }
  };
  const dot = (x,y,r,color,solid=false) => {
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2);
    if (solid) { ctx.fillStyle=color; ctx.fill(); }
    else { ctx.strokeStyle=color; ctx.stroke(); }
  };
  function idle() {
    ctx.setTransform(2,0,0,2,0,0);
    ctx.fillStyle='#071a29'; ctx.fillRect(0,0,width,height);
    ctx.lineWidth=.65;
    for (let i=0;i<22;i++) dot(36+10*i,100-20*Math.sin(i*.27),i*.18+.65,'rgba(94,216,196,'+(.08+i/28)+')',true);
    dot(246,112,10,'#77f5cc'); dot(277,104,3,'#ffc45c',true);
    ctx.fillStyle='#95c7d9'; ctx.font='9px sans-serif'; ctx.fillText('LOCAL   /   320 × 180',13,18);
  }
  let feed=null;
  const tiles=GlintTiles.createTileEye();
  const sceneGuard=GlintTiles.createSceneGuard();
  function invalidatePreview(why){
    if(!job||job.practice)return;
    clearAI(job);resetTarget();job.videoReady=false;
    el('message').textContent='Sharing ended after '+why+'. Select again on a fresh frame.';
  }
  function resetTarget(){
    if(!job)return;
    endFeed('Target changed. Start sharing again to send new observations.');
    tiles.reset();job.decision.reset();job.boxDecision.reset();job.byBox=false;job.pinned=false;
    job.plan=null;job.cursor=null;job.queue=[];sample=null;
    eye.reset();focus.reset();job.coach.reset();
    el('clear').hidden=true;el('send').disabled=true;
    el('json').textContent='No sample';
    el('metric').textContent='Tracks';
    el('tip').textContent='Click a contrasting object inside the preview to follow it locally.';
  }
  el('clear').onclick=resetTarget;
  el('box').onchange=resetTarget;
  view.onclick=e=>{
    if(!job || job.practice || !job.videoReady || performance.now()-job.last>120)return;
    const b=view.getBoundingClientRect();
    const x=Math.floor(width*(e.clientX-b.left)/b.width),y=Math.floor(height*(e.clientY-b.top)/b.height);
    if(!(x>=0&&y>=0&&x<width&&y<height))return;
    resetTarget();
    if(el('box').checked){
      job.byBox=!!job.ai&&job.boxDecision.select(job.ai.boxes,x,y,job.ai.at,performance.now());
      job.pinned=job.byBox;
      el('tip').textContent=job.byBox?'Following one detector track. Turning off recognition clears it.':'Choose one clear blue box. Enable local recognition first.';
      if(job.byBox){el('clear').hidden=false;el('metric').textContent='AI boxes';}
      return;
    }
    const result=tiles.lock({width,height,data:pixels.getImageData(0,0,width,height).data,at:job.last},x,y);
    job.pinned=result.state==='tracking';
    if(job.pinned){
      el('metric').textContent='Active tiles';
      el('clear').hidden=false;
      el('tip').textContent='Following locally. Click again to select another object.';
    } else el('tip').textContent='No distinct target found. Click inside a small, solid object.';
  };
  const closeRemote=id=>{ if(id) void window.swoopdive.call('motionClose',{id}).catch(()=>{}); };
  function endFeed(message='Motion sharing ended.') {
    if (feed) { closeRemote(feed.id); el('message').textContent=message; }
    feed=null;
    el('stream').textContent='Share with live AI for 30 s';
    el('stream').disabled=!job;
  }
  el('stream').onclick=async()=>{
    if(feed) return endFeed();
    if(!job) return;
    const f=feed={id:null,pending:false,sent:0,until:performance.now()+30000,next:0};
    el('stream').textContent='End AI sharing';
    try {
      const result=await window.swoopdive.call('motionLink');
      if(f!==feed){ if(result.ok) closeRemote(result.id); return; }
      if(result.ok) {
        f.id=result.id;
        el('message').textContent=job.pinned ?
          'Sharing target numbers on turns and occasional refreshes. At most 30 events in 30 seconds.' :
          'Sharing numeric predictions with this live job for up to 30 seconds.';
        return;
      }
    } catch (_) {}
    if(f===feed) endFeed('No compatible realtime job accepted sharing.');
  };
  function sendFeed(at) {
    const f=feed;
    if (!f) return;
    if (at>=f.until) return endFeed();
    if (!f.id || f.pending || at<f.next) return;
    const pinned=job.pinned;
    const now=performance.now();
    if(now>=f.until)return endFeed();
    if(!pinned && !(now>=sampleAt && now-sampleAt<=120))return;
    const message=pinned?GlintDecision.eventFor(job.plan,f.last,now):sample;
    if(!message)return;
    if(pinned)f.last=job.plan;
    f.pending=true;
    window.swoopdive.call('motionTick',{id:f.id,sample:message}).then(result=>{
      f.next=performance.now()+(pinned?205:1100);
      if(result.ok&&++f.sent>=30&&feed===f)endFeed('Sharing limit reached. The local preview continues.');
      f.pending=false;
      if (!result.ok && feed===f) endFeed('The live job stopped accepting motion samples.');
    }).catch(()=>{if (feed===f) endFeed('Motion sharing interrupted.');});
  }
  let commandId=0, waitingForVoice=0, voiceTimer;
  function endCommand() {
    clearTimeout(voiceTimer);
    if(waitingForVoice)void window.swoopdive.call('practiceCancel').catch(()=>{});
    waitingForVoice=0; el('voice').disabled=false;
  }
  el('voice').onclick=async()=>{
    if(!job?.practice || waitingForVoice)return;
    const token=waitingForVoice=++commandId;
    el('voice').disabled=true;
    el('hear').textContent='Listening for a game command…';
    voiceTimer=setTimeout(()=>{ endCommand();el('hear').textContent='No command received.'; },12000);
    try {
      const r=await window.swoopdive.call('practiceVoice',{token});
      if(token===waitingForVoice && !r.ok) { endCommand();el('hear').textContent=r.error||'Practice voice unavailable.'; }
    } catch { if(token===waitingForVoice)endCommand(); }
  };
  if(window.swoopdive?.on)window.swoopdive.on(e=>{
    if(e.kind!=='practice_command' || !waitingForVoice || e.token!==waitingForVoice || !job?.practice)return;
    waitingForVoice=0;endCommand();
    if(e.command==='stop')return stop();
    if(e.command==='arena' || e.command==='sharp')return start(true,e.command==='sharp',e.command==='arena');
    if(e.command==='faster'||e.command==='slower'){
      const slider=el('delay');
      slider.value=String(Math.max(0,Math.min(180,delay()+(e.command==='faster'?-25:25))));
      slider.oninput();el('hear').textContent='Action delay is now '+delay()+' ms.';
    }else el('hear').textContent=e.command==='score'?'Current score '+el('score').textContent:'Command unclear. Try “score” or “stop”.';
  });
  function clearAI(j) {
    if (!j || j.practice || !j.ai) return;
    j.ai=null;
    void window.swoopdive.call('stopLocalDetector').catch(()=>{});
  }
  function localLabels(j,rgba,at) {
    if (!el('detect').checked || !window.swoopdive) return;
    const ai=j.ai || (j.ai={busy:false,next:0,boxes:[],at:0});
    if (ai.busy || at<ai.next || ai.disabled) return;
    ai.busy=true; ai.next=at+100;
    ai.sourceW=video.videoWidth;ai.sourceH=video.videoHeight;ai.media=video.currentTime;
    window.swoopdive.call('detectLocal',{frame:rgba}).then(r=>{
      if (job!==j || j.ai!==ai) return;
      if(!r.ok) throw Error('No detector');
      ai.busy=false;
      if(performance.now()-at>120 || !j.videoReady ||
         ai.sourceW!==video.videoWidth || ai.sourceH!==video.videoHeight ||
         video.currentTime<ai.media || document.hidden || page.hidden){
        ai.boxes=[];j.plan=null;
        if(j.byBox)j.boxDecision.update([],at,performance.now(),delay());
        return;
      }
      ai.boxes=r.boxes; ai.at=at;
      if(j.byBox){
        const now=performance.now();
        j.plan=j.boxDecision.update(ai.boxes,at,now,delay());
        sendFeed(now);
      }
    }).catch(()=>{
      if(job!==j || j.ai!==ai)return;
      ai.disabled=true; ai.boxes=[];
      el('detection').textContent='Local recognition unavailable. Pixel tracking is still active.';
    });
  }
  function drawLabels(j,at) {
    const ai=j.ai;
    if (!ai || ai.disabled || at-ai.at>250) return;
    ctx.strokeStyle='#77ceff'; ctx.fillStyle='#b7e7ff'; ctx.font='7px sans-serif';
    for(const box of ai.boxes) {
      if(box.ambiguous)continue;
      const t=Math.min(.12,(at-ai.at)/1000);
      const x=box.x+t*box.vx, y=box.y+t*box.vy;
      ctx.strokeRect(x,y,box.w,box.h);
      ctx.fillText(box.label+' '+box.id,x,Math.max(8,y-2));
    }
  }
  if(!window.swoopdive)el('local').hidden=true;
  el('focus').onchange=()=>focus.reset();
  el('detect').onchange=()=>{
    if(job?.byBox)resetTarget();
    clearAI(job);
    el('detection').textContent=el('detect').checked?'Local recognition enabled.':'Local recognition off.';
  };
  function stop(message='Vision stopped. The preview and track history are cleared.') {
    if(job?.native) {
      clearTimeout(job.poll);
      if(job.token)void range('stop',{token:job.token}).catch(()=>{});
      el('range-info').textContent='Mac practice stopped.';
    }
    cancelChoice();goalButtons(false);
    job?.reflex?.stop();
    job?.challenge?.stop();
    el('report').hidden=true;
    el('rows').replaceChildren();
    el('hard').disabled=el('delay').disabled=false;
    endCommand();el('speech').hidden=true;
    clearAI(job);
    epoch++; job=null; sample=null; endFeed();
    cancelAnimationFrame(request);
    if (stream) for (const track of stream.getTracks()) track.stop();
    stream=null; video.srcObject=null;
    eye.reset(); focus.reset(); tiles.reset(); sceneGuard.reset();
    el('pin').hidden=true;el('clear').hidden=true;el('fast').disabled=false;
    view.classList.remove('pick');
    pixels.clearRect(0,0,width,height); idle();
    el('arena').disabled=el('switch').disabled=el('play').disabled=el('capture').disabled=false;
    el('send').disabled=el('stop').disabled=true;
    el('status').textContent=message;
    for (const n of ['rate','cost','score','lead']) el(n).textContent='–';
    el('json').textContent='No sample';
  }
  const bounce = (z,len) => len - Math.abs(z%(2*len)-len);
  function paintTarget(ms) {
    const t=ms/1000;
    const a=job.sharp?27*Math.sin(t*6.3+Math.sin(3*t)):0;
    const b=job.sharp?17*Math.sin(t*9.6)+16*Math.sin(t*2.7):0;
    const x=10+bounce(22+ms*.225+a,300), y=10+bounce(15+ms*.108+b,160);
    pixels.fillStyle='#071a29'; pixels.fillRect(0,0,width,height);
    pixels.fillStyle='#46dbfa'; pixels.beginPath(); pixels.arc(x,y,10,0,Math.PI*2); pixels.fill();
    return {x,y};
  }
  // The controller sees only the numeric predictions from pixels. Truth is
  // consulted by the renderer and the scorekeeper, never by the policy.
  function follow(j,packet,at) {
    const target = packet.tracks.length===1 ? packet.tracks[0] : null;
    if (!target || target.id!==j.lock) { j.queue=[]; j.cursor=null; j.lock=target && target.id; }
    if (!target) return;
    // A brief drop in forecast quality does not retroactively cancel every
    // scheduled point for the same visible target. Gaps are queued explicitly.
    // An uncertain identity is removed by the coach and clears the entire queue.
    j.queue.push({x:target.px,y:target.py,due:at+delay(),valid:target.usable});
    while (j.queue.length && j.queue[0].due<=at+1e-6) {
      const due=j.queue.shift();
      j.cursor=due.valid && at-due.due<100 ? due : null;
    }
    if(j.cursor && at-j.cursor.due>=100)j.cursor=null;
    if (j.queue.length>32) j.queue.shift();
  }
  function trackOne(j,img,at,truth) {
    const frame={width,height,at,data:img.data};
    let t;
    if(j.byBox){
      t={state:'model',activeTiles:0};
    }else if(j.acquire){
      // Initial selection in the demo comes from visible cyan pixels only.
      let x=0,y=0,n=0;
      for(let i=0;i<img.data.length;i+=4){
        if(img.data[i]<115 && img.data[i+1]>185 && img.data[i+2]>195){
          x+=(i/4)%width;y+=Math.floor(i/4/width);n++;
        }
      }
      if(!n)return;
      t=tiles.lock(frame,Math.round(x/n),Math.round(y/n));
      j.acquire=t.state!=='tracking';
    }else t=tiles.update(frame);
    const dt=at-j.last;
    if(dt>4&&dt<180)j.dt=.8*j.dt+.2*dt;
    // Practice executes on the next display tick after the chosen delay.
    const lead=j.practice?Math.ceil(delay()/j.dt-1e-6)*j.dt:delay();
    if(!j.byBox)j.plan=j.decision.update(t,frame,lead);
    const plan=j.byBox&&(!j.plan||at-j.plan.at>120)?{action:'hold',why:'waiting for a fresh detection'}:j.plan;
    const live=plan.action==='aim';
    const cost=performance.now()-at;
    j.cost+=cost;j.frames++;j.last=at;
    if(j.practice){
      if(t.state!=='tracking'){j.queue=[];j.cursor=null;}
      j.queue.push({due:at+delay(),point:live?{x:plan.px,y:plan.py}:null});
      while(j.queue.length&&j.queue[0].due<=at+1e-6){
        const a=j.queue.shift();j.cursor=at-a.due<100?a.point:null;
      }
      j.total++;
      if(j.cursor && Math.hypot(j.cursor.x-truth.x,j.cursor.y-truth.y)<=12)j.hits++;
    }
    ctx.drawImage(source,0,0);
    if(!j.byBox&&el('grid').checked){
      ctx.strokeStyle='rgba(151,212,238,.27)';ctx.lineWidth=.38;ctx.beginPath();
      for(let i=1;i<10;i++){
        ctx.moveTo(i*width/10,0);ctx.lineTo(i*width/10,height);
        ctx.moveTo(0,i*height/10);ctx.lineTo(width,i*height/10);
      }
      ctx.stroke();
    }
    if(t.state==='tracking'){
      ctx.strokeStyle='#8dffcf';ctx.lineWidth=1;
      ctx.strokeRect(t.x-t.w/2-1,t.y-t.h/2-1,t.w+2,t.h+2);
    }
    if(live){
      ctx.strokeStyle='#ffcf52';ctx.lineWidth=1;ctx.beginPath();
      ctx.moveTo(plan.x,plan.y);ctx.lineTo(plan.px,plan.py);ctx.stroke();
      dot(plan.px,plan.py,3,'#ffcf52',true);
    }
    if(!j.practice)drawLabels(j,at);
    if(j.cursor){ctx.lineWidth=1.5;dot(j.cursor.x,j.cursor.y,12,'white');}
    sample=null;el('send').disabled=true;
    sendFeed(at);
    if(at-j.tick>=250){
      el('rate').textContent=String(Math.round(1000*j.frames/(at-j.tick)));
      el('cost').textContent=(j.cost/j.frames).toFixed(2)+' ms';
      el('lead').textContent=live?plan.horizonMs+' ms':'–';
      if(j.ai&&!j.ai.disabled)el('detection').textContent=at-j.ai.at<=250?
        'NanoDet · '+j.ai.boxes.length+' detections · sample age '+Math.round(at-j.ai.at)+' ms':'Waiting for a fresh local detection.';
      el('score').textContent=j.practice?Math.round(100*j.hits/j.total)+'%':j.byBox?String(j.ai?.boxes.length||0):t.activeTiles+'/100';
      el('status').textContent=live?'Following · '+Math.round(plan.agreement*100)+'% model weight in range · '+(j.byBox?'local detector':t.activeTiles+' active tiles'):
        'Holding · '+plan.why+(j.practice?'':'. Click the object again if it has changed.');
      el('json').textContent=live?JSON.stringify(GlintDecision.eventFor(plan,null,at),null,2):'No reliable prediction';
      j.frames=j.cost=0;j.tick=at;
    }
  }
  function reportChallenge(report) {
    stop('Stress test complete. '+report.hits+' hits in '+report.frames+' display frames. '+report.held+' frames held.');
    el('report').hidden=false;
    for (const row of report.perPhase) {
      const tr=document.createElement('tr');
      for (const val of [row.name,row.hits,row.held,row.misses]) {
        const td=document.createElement('td');
        td.textContent=String(val);tr.append(td);
      }
      el('rows').append(tr);
    }
    el('score').textContent=report.coveragePct===null?'–':report.coveragePct.toFixed(1)+'%';
    const t=report.timingMs;
    el('cost').textContent=t.tracking.p50===null?'–':t.tracking.p50.toFixed(2)+' ms';
    el('rate').textContent=t.renderInterval.p50>0?String(Math.round(1000/t.renderInterval.p50)):'–';
    el('lead').textContent=report.delayMs+' ms';
    el('note').textContent='Generated targets on this display. A hit lands within 12 pixels. Held frames include gaps and uncertain identities. Median tracking time and frame rate are shown above. No desktop input was sent.';
    el('guide').textContent='Run again to repeat the same course. Changing Action delay changes when the white ring lands.';
    el('json').textContent=JSON.stringify(report,null,2);
    el('message').textContent='The stress test runs entirely on this computer.';
  }
  function challengeFrame(j,at) {
    const result=j.challenge.step(at,rgba=>{
      j.surface.data.set(rgba);pixels.putImageData(j.surface,0,0);
      return pixels.getImageData(0,0,width,height).data;
    });
    if(result?.done){reportChallenge(result.report);return;}
    if(result) {
      ctx.drawImage(source,0,0);ctx.lineWidth=1;
      const t=result.observation;
      if(t?.state==='tracking'){
        ctx.strokeStyle='#8dffcf';
        ctx.strokeRect(t.x-t.w/2-2,t.y-t.h/2-2,t.w+4,t.h+4);
      }
      if(result.plan?.action==='aim')dot(result.plan.px,result.plan.py,3,'#ffcf52',true);
      if(result.cursor)dot(result.cursor.x,result.cursor.y,12,'white');
      j.frames++;j.cost+=result.ms;
      if(at-j.tick>=220 || result.phase!==j.phase){
        if(at-j.tick>=220){
          el('rate').textContent=String(Math.round(1000*j.frames/(at-j.tick)));
          el('cost').textContent=(j.cost/j.frames).toFixed(2)+' ms';
          j.frames=j.cost=0;j.tick=at;
        }
        j.phase=result.phase;
        el('score').textContent=Math.round(100*result.hits/result.frames)+'%';
        el('status').textContent=(result.phase+1)+'/6 · '+result.name+' · '+Math.ceil(result.remainingMs/1000)+' s left · '+result.held+' held';
      }
    }
    request=requestAnimationFrame(()=>frame(j));
  }
  function startChallenge() {
    stop('Preparing generated targets…');
    goalButtons(true);
    const at=performance.now();
    const challenge=GlintChallenge.createChallenge({delayMs:delay()});
    job={practice:true,challenge,surface:pixels.createImageData(width,height),frames:0,cost:0,tick:at};
    for(const id of ['arena','switch','play','capture','fast','hard','delay','stream','send'])el(id).disabled=true;
    el('stop').disabled=false;
    el('guide').textContent='Follow the cyan disk. The yellow point predicts movement. The white ring shows the delayed aim. The tracker pauses when it cannot identify the target.';
    el('message').textContent='These targets are generated locally. No sharing, microphone or computer control is used.';
    el('lead').textContent=delay()+' ms';el('metric').textContent='Coverage';
    frame(job);
  }
  async function startRange(rule) {
    if(choosing||job||page.hidden||document.hidden||el('native').hidden)return;
    const scan=rule==='observe'||rule==='codex',review=rule==='review',rank=!!rule&&!scan&&!review;
    const mode=rank?'follow':el('mode').value,level=Number(el('level').value),group=!rank&&incoming(),pattern=!rank&&trackMovement();
    stop('Opening a local practice window…');
    const session=job={native:true,practice:true};
    goalButtons(true);
    for(const id of ['arena','switch','play','capture','fast','hard','delay','stream','send'])el(id).disabled=true;
    el('stop').disabled=false;
    const info=el('range-info');
    info.textContent='Starting local window. Escape stops it.';
    el('guide').textContent=review?'Playing your selected goal. Codex will independently check the controls. Escape stops the test.':scan?'SwoopDive measures seven frames. The model picks a direction of movement. A fresh view must confirm its choice before any controls are sent.':
      rule?'The cyan ring follows the disk chosen by the local model. Escape stops the test.':
      pattern&&group?'Watch the striped disks. SwoopDive tracks their movement to anticipate which reaches the cyan player first. Escape stops the test.':
      pattern?'Watch the striped disk. SwoopDive finds it from motion and texture without a color hint. Escape stops the test.':
      group?'Watch three incoming gold disks. The cyan player moves to catch the next disk or avoid the group. Escape stops the test.':
      'Watch the gold ball and cyan player in the separate Mac window. Escape stops the test.';
    el('message').textContent='SwoopDive reads only its generated board. The test sends no system-wide events.';
    const start=await range('start',{mode,level,incoming:group,pattern,...(rule?{rule}:{}),...((review||rule==='codex')?{confirmedModel}:{})}).catch(()=>null);
    if(job!==session){
      if(start?.token)void range('stop',{token:start.token}).catch(()=>{});
      return;
    }
    const finish=(message,result)=>{
      if(job!==session)return;
      stop(message);info.textContent=message;
      if(!result)return;
      el('metric').textContent='Hits';
      el('score').textContent=result.attempts?result.hits+'/'+result.attempts:'–';
      el('rate').textContent=String(Math.round(1000*result.seen/Math.max(1,result.elapsedMs)));
      const timing=result.pipeline.stages.inference.p50;
      el('cost').textContent=timing==null?'–':timing+' ms';
      el('lead').textContent=result.leadMs+' ms';
      el('json').textContent=JSON.stringify(result,null,2);
    };
    if(!start?.ok||!start.token)return finish(start?.error||'Could not start the Mac practice window.');
    session.token=start.token;
    async function poll(){
      if(job!==session)return;
      const state=await range('state').catch(()=>null);
      if(job!==session)return;
      if(!state?.ok||state.token!==session.token||state.stopped||state.stopping)
        return finish('Practice stopped.');
      if(state.error)return finish(state.error);
      if(state.active){
        const p=state.progress;
        if(p)info.textContent=p.stage==='survey'?
          (p.thinking?'AI choosing controls':'Measuring movement')+' · '+p.seen+' frames · Escape to stop':
          p.stage==='choosing'?'Choosing from the visible disks… Escape to stop':
          p.seen+' frames · '+p.actions+' actions · Escape to stop';
        session.poll=setTimeout(poll,320);
        return;
      }
      const result=state.result;
      if(!result?.ok)return finish(result?.reason||'The window ended without a result.',result);
      const time=result.captureToEventMs.p95;
      const noun=mode==='follow'?'pointer hits':mode==='tap'?'taps':mode==='jump'?'jumps cleared':
        mode.startsWith('catch')?'caught':'avoided';
      const score=result.attempts?result.hits+'/'+result.attempts+' '+noun:'No scored attempts';
      const pick=result.selection;
      const check=result.review;
      const choice=check?'First move '+(result.firstInputMs===null?'unavailable':Math.round(result.firstInputMs)+' ms')+
        '. Codex '+(check.code==='agreed'?'agreed in '+check.modelMs+' ms':check.code==='different'?'disagreed':'unconfirmed')+'. ':
        result.survey?'AI chose '+result.survey.choice+' in '+result.survey.modelMs+' ms. ':
        pick?'AI chose '+pick.color+' in '+pick.ms+' ms. '+(pick.correct?'Correct. ':'Expected '+pick.answer+'. '):'';
      const held=mode==='follow'&&result.held>0?' · '+result.held+' held':'';
      finish(choice+score+' · '+result.seen+' frames'+held+(time==null?'':' · '+time+' ms capture to input at p95'),result);
    }
    void poll();
  }
  function startGoal() {
    if(choosing||job||page.hidden||document.hidden)return;
    const mode=el('mode').value;
    if(mode==='tap' && delay()>80){
      el('status').textContent='Set Action delay to 80 ms or less to practice a single tap.';
      el('delay').focus();
      return;
    }
    stop('Preparing practice board…');
    const reflex=SwoopPractice.createPractice({mode,incoming:incoming(),pattern:trackMovement(),delayMs:delay()});
    goalButtons(true);
    for(const id of ['arena','switch','play','capture','fast','hard','delay','stream','send'])el(id).disabled=true;
    el('stop').disabled=false;el('metric').textContent=mode==='follow'?'On target':'Success';
    el('lead').textContent=delay()+' ms';
    el('guide').textContent=trackMovement()&&incoming()?'Three striped targets approach at different speeds. SwoopDive measures the group from movement alone. Escape stops the test.':
      trackMovement()?'The target has no color label. Wait for the tracker to distinguish it from the background. Escape stops the test.':incoming()?'Three gold targets are moving toward the cyan player. The goal is to catch the next arrival or dodge all three. Escape stops the test.':'Gold marks the moving target. The cyan paddle or white ring shows the result of delayed virtual controls. Press Escape at any time.';
    el('message').textContent='This generated board stays on your computer. The controller reads pixels and has no access to the game state.';
    el('stop').scrollIntoView({block:'start'});
    job={practice:true,reflex,mode,surface:pixels.createImageData(width,height),frames:0,cost:0,tick:performance.now()};
    frame(job);
  }
  function goalFrame(j,at) {
    const result=j.reflex.step(at,rgba=>{
      j.surface.data.set(rgba);pixels.putImageData(j.surface,0,0);
      return pixels.getImageData(0,0,width,height).data;
    });
    if(!result){request=requestAnimationFrame(()=>frame(j));return;}
    const {score,plan}=result;
    const pct=score.tries?Math.round(100*score.points/score.tries)+'%':'–';
    if(result.done){
      const r=result.report;
      const outcome=r.opportunities?r.score+' of '+r.opportunities+(j.mode==='follow'?' frames on target':' successful'):'No confirmed attempt';
      stop('Practice complete. '+outcome+'. '+r.holds+' frames held.');
      el('score').textContent=pct;
      el('rate').textContent=r.frameIntervalMs.p50>0?String(Math.round(1000/r.frameIntervalMs.p50)):'–';
      el('cost').textContent=r.decisionMs.p50===null?'–':r.decisionMs.p50.toFixed(2)+' ms';
      el('lead').textContent=r.delayMs+' ms';
      el('json').textContent=JSON.stringify(r,null,2);
      el('guide').textContent='The score covers this generated board only. Open Latest local observation for readback, decision and simulated input timing.';
      return;
    }
    ctx.drawImage(source,0,0);ctx.lineWidth=1.5;
    if(score.cursor)dot(score.cursor.x,score.cursor.y,10,'#f8fbff');
    if(Number.isFinite(plan.x))dot(plan.x,plan.y,2.5,'#bdeaff',true);
    j.frames++;j.cost+=result.work;
    if(at-j.tick>=220 || result.frames===1){
      if(at-j.tick>=220){
        el('rate').textContent=String(Math.round(1000*j.frames/(at-j.tick)));
        el('cost').textContent=(j.cost/j.frames).toFixed(2)+' ms';
        j.frames=j.cost=0;j.tick=at;
      }
      el('score').textContent=pct;
      const status=plan.state==='hold'?plan.reason:plan.key||plan.kind;
      el('status').textContent=el('mode').selectedOptions[0].textContent+' · '+Math.ceil(result.remaining/1000)+' s · '+score.points+'/'+score.tries+' · '+status;
    }
    request=requestAnimationFrame(()=>frame(j));
  }
  function frame(j) {
    try { readFrame(j); }
    catch (_) { stop('Vision paused after a frame error. Restart to try again.'); }
  }
  function readFrame(j) {
    if (j!==job) return;
    if (page.hidden || document.hidden) return stop();
    const at=performance.now();
    if(j.reflex)return goalFrame(j,at);
    if(j.challenge)return challengeFrame(j,at);
    if (!j.practice && (video.readyState<2 || video.currentTime===j.videoTime)) {
      if (feed && at>=feed.until) endFeed();
      if(j.videoReady && at-j.last>200)invalidatePreview('a stalled source');
      if (at-j.last>300) { sample=null; el('json').textContent='Waiting for a fresh frame'; el('send').disabled=true; }
      request=requestAnimationFrame(()=>frame(j)); return;
    }
    let img;
    if(j.arena) {
      img=j.surface;
      img.data.set(j.arena.render(at));
      pixels.putImageData(img,0,0);
    }
    const truth = j.practice && !j.arena ? paintTarget(at-j.start) : null;
    if (!j.practice) { j.videoTime=video.currentTime; pixels.drawImage(video,0,0,width,height); }
    if (!img) img=pixels.getImageData(0,0,width,height);
    if(!j.practice){
      const reason=sceneGuard.observe({width,height,data:img.data,at},video.videoWidth,video.videoHeight,j.videoTime);
      if(reason)invalidatePreview(reason);
      if(reason==='source unavailable'){request=requestAnimationFrame(()=>frame(j));return;}
      j.videoReady=true;
      localLabels(j,img.data,at);
    }
    if(j.pinned){
      trackOne(j,img,at,truth);
      request=requestAnimationFrame(()=>frame(j));return;
    }
    const scene = eye.update({width,height,data:img.data,at});
    const packet = j.coach.update(scene,{delayMs:delay(),computeMs:performance.now()-at,frameLocked:j.practice});
    const cue=!j.practice && el('focus').checked && focus.update({data:img.data,width,height,at});
    const cost=performance.now()-at;
    if(j.arena) {
      j.result=j.arena.step({at,packet,data:img.data,delayMs:delay()});
      j.cursor=j.result.cursor;
    } else if (j.practice) {
      follow(j,packet,at);
      j.total++;
      if (j.cursor && Math.hypot(j.cursor.x-truth.x,j.cursor.y-truth.y)<=12) j.hits++;
    }
    ctx.drawImage(source,0,0); ctx.lineWidth=.9;
    for (const t of packet.tracks) {
      ctx.strokeStyle='#85ffcf';
      ctx.strokeRect(t.x-t.w/2-2,t.y-t.h/2-2,t.w+4,t.h+4);
      if (t.usable) {
        ctx.beginPath(); ctx.moveTo(t.x,t.y); ctx.lineTo(t.px,t.py); ctx.stroke();
        dot(t.px,t.py,2.3,'#ffca5c',true);
      }
    }
    if (!j.practice) drawLabels(j,at);
    if (cue) { ctx.lineWidth=1.6; dot(cue.x,cue.y,10,'#d68aff'); }
    if (j.cursor) { ctx.lineWidth=1.5; dot(j.cursor.x,j.cursor.y,j.arena?6:12,'#ffffff'); }
    sample=GlintCoach.observation(packet); sampleAt=at;
    sendFeed(at);
    el('send').disabled=!sample || !!feed;
    j.frames++; j.cost+=cost; j.last=at;
    if (at-j.tick>=250) {
      if (j.ai && !j.ai.disabled) el('detection').textContent=at-j.ai.at<=250 ?
        'NanoDet · '+j.ai.boxes.length+' detections · sample age '+Math.round(at-j.ai.at)+' ms' : 'Waiting for a fresh local detection.';
      el('rate').textContent=String(Math.round(1000*j.frames/(at-j.tick)));
      el('cost').textContent=(j.cost/j.frames).toFixed(1)+' ms';
      el('lead').textContent=packet.horizonMs+' ms';
      if (j.arena) el('status').textContent='Arena · '+j.result.catches+' tags · '+j.result.crashes+' collisions'+(j.result.waiting?' · waiting for a safe move':'');
      el('score').textContent=j.arena ? String(j.result.score) : j.practice ? Math.round(100*j.hits/j.total)+'%' : String(packet.tracks.length);
      el('json').textContent=sample ? JSON.stringify(sample,null,2) : 'No reliable prediction';
      j.frames=j.cost=0; j.tick=at;
    }
    request=requestAnimationFrame(()=>frame(j));
  }
  async function start(practice,sharp=false,arena=false,fast=false) {
    stop('Preparing vision…');
    goalButtons(true);
    const key=epoch;
    el('arena').disabled=el('switch').disabled=el('play').disabled=el('capture').disabled=true;
    el('fast').disabled=el('hard').disabled=true;el('stop').disabled=false;
    if (!practice) {
      try {
        const input=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
        if (key!==epoch) { for(const t of input.getTracks()) t.stop(); return; }
        stream=input;
        stream.getVideoTracks()[0].onended=()=>{if(key===epoch) stop();};
        video.srcObject=input;
        await video.play();
        if(key!==epoch) return;
      } catch (_) {
        if(key===epoch) stop('No sharing started. Choose a window and allow screen sharing, or use practice.');
        return;
      }
    }
    const now=performance.now();
    job={practice,sharp,boxDecision:GlintDecision.createBoxDecision(width,height),pinned:fast,acquire:fast,dt:1000/60,decision:GlintDecision.createDecision({reflectEdges:practice}),coach:GlintCoach.createMotionCoach({reflect:practice}),tick:now,start:now,last:now,
      frames:0,cost:0,hits:0,total:0,queue:[]};
    if(arena){
      job.arena=GlintArena.createArena({seed:123});
      job.surface=pixels.createImageData(width,height);
    }
    el('speech').hidden=!practice || !window.swoopdive?.on;
    el('hear').textContent='Try “speed up”, “slow down”, “tell me the score”, “arena”, “sharp turns” or “stop”.';
    el('guide').textContent=arena?'The white ring tags cyan and green targets for 10 points. Red hazards cost 5 points per collision.':'Green boxes mark observations. Gold dots predict positions. A white ring shows the delayed follower.';
    el('pin').hidden=practice&&!fast;
    el('box-mode').hidden=practice||!window.swoopdive;el('box').checked=false;
    if(!practice)view.classList.add('pick');
    el('tip').textContent=fast?'Local demo follows a cyan target through 100 tiles.':'Click a small contrasting object inside the preview to follow it locally.';
    if(fast)el('guide').textContent='The green box follows the target. The yellow point is the chosen aim. The white ring shows where the delayed action landed.';
    el('stream').disabled=false;
    el('metric').textContent=arena?'Score':practice?'Coverage':'Tracks';
    el('status').textContent=practice ? 'Practice running. Coverage counts every frame with the ring within 12 pixels of the target.' :
      'Local preview active. Leaving this page ends sharing. No keyboard or mouse input is sent.';
    frame(job);
  }
  el('run').onclick=startGoal;
  el('range').onclick=()=>startRange();
  el('read').onclick=()=>startRange(el('engine').value);
  el('identify').onclick=()=>startRange(el('rule').value);
  el('play').onclick=()=>start(true);
  el('arena').onclick=()=>start(true,false,true);
  el('switch').onclick=()=>start(true,true);
  el('fast').onclick=()=>start(true,true,false,true);
  el('hard').onclick=startChallenge;
  el('capture').onclick=()=>start(false);
  el('delay').oninput=()=>{el('ms').textContent=delay()+' ms';if(job){job.queue=[];job.cursor=null;job.hits=job.total=0;job.coach.reset();job.decision.reset();job.plan=null;sample=null;}};
  el('stop').onclick=()=>stop();
  el('send').onclick=async()=>{
    if(feed || !sample || performance.now()-sampleAt>120 || !job) return;
    const key=epoch;
    let ok=false;
    try { ok=(await window.swoopdive.call('motionSample',sample)).ok; } catch (_) {}
    if (epoch===key) el('message').textContent=ok ? 'One numeric observation submitted to your active realtime session.' :
      'No compatible realtime job accepted this observation.';
  };
  new MutationObserver(()=>{if(page.hidden) stop();else if(window.swoopdive)void refreshRange();}).observe(page,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',()=>{if(document.hidden) stop();});
  window.addEventListener('blur',()=>{
    cancelChoice();
    if(job?.reflex||job?.native)stop('Practice stopped when focus changed.');
    else invalidatePreview('a focus change');
  });
  window.addEventListener('pagehide',()=>stop());
  document.addEventListener('keydown',e=>{if(!page.hidden && e.key==='Escape') stop();});
  idle();
})();
