// Interactive figure in the report. No desktop, network or camera access.
(()=>{
  const get=id=>document.getElementById('lab-'+id);
  const ctx=get('image').getContext('2d');
  if(!ctx)return;
  const src=document.createElement('canvas'),w=src.width=320,h=src.height=180;
  const paint=src.getContext('2d',{willReadFrequently:true});
  const sensor=GlintTiles.createTileEye(),planner=GlintDecision.createDecision({reflectEdges:true});
  let t=0,count=0,hits=0,follow=null,q=[],locked=false,playing=false,request=0;
  let costs=[],next=0;
  const wave=(x,n)=>n-Math.abs(((x%(2*n)+2*n)%(2*n))-n);
  function reset(){
    q=[];t=count=hits=0;costs=[];follow=null;locked=false;next=0;planner.reset();sensor.reset();
    frame();
  }
  function frame(){
    const s=t/60,dt=1000/60,at=t*dt,steps=Math.ceil(+get('delay').value/dt);
    const turning=get('turns').checked;
    const x=10+wave(22+225*s+(turning?27*Math.sin(s*6.3+Math.sin(s*3)):0),300);
    const y=10+wave(15+108*s+(turning?17*Math.sin(s*9.6)+16*Math.sin(s*2.7):0),160);
    paint.fillStyle='#092331';paint.fillRect(0,0,w,h);
    paint.beginPath();paint.arc(x,y,10,0,2*Math.PI);paint.fillStyle='#53efcc';paint.fill();
    const f={width:w,height:h,at,data:paint.getImageData(0,0,w,h).data};
    // The opening click is fixed. The controller never sees the trajectory.
    const start=performance.now();
    const d=locked?sensor.update(f):sensor.lock(f,32,25);locked=true;
    const a=planner.update(d,f,Math.round(steps*dt));
    const elapsed=performance.now()-start;
    if(t>0)costs.push(elapsed);
    if(costs.length>90)costs.shift();
    q.push({tick:t+steps,aim:a.action==='aim'?a:null});
    while(q.length&&q[0].tick<=t)follow=q.shift().aim;
    if(follow&&Math.hypot(follow.px-x,follow.py-y)<=12)hits++;
    count++;
    ctx.setTransform(3,0,0,3,0,0);ctx.drawImage(src,0,0);
    if(get('grid').checked){
      ctx.strokeStyle='#25505e';ctx.lineWidth=.34;ctx.beginPath();
      for(let i=1;i<10;i++){
        ctx.moveTo(32*i,0);ctx.lineTo(32*i,180);
        ctx.moveTo(0,18*i);ctx.lineTo(320,18*i);
      }
      ctx.stroke();
    }
    if(a.action==='aim'){
      ctx.strokeStyle='#ffcc57';ctx.lineWidth=.7;ctx.beginPath();
      ctx.moveTo(a.x,a.y);ctx.lineTo(a.px,a.py);ctx.stroke();
      ctx.beginPath();ctx.fillStyle='#ffcc57';ctx.arc(a.px,a.py,3,0,2*Math.PI);ctx.fill();
    }
    if(follow){
      ctx.strokeStyle='#fff';ctx.lineWidth=1.4;ctx.beginPath();
      ctx.arc(follow.px,follow.py,12,0,Math.PI*2);ctx.stroke();
    }
    if(!playing||t%10===0){
      get('score').textContent=Math.round(100*hits/count)+'%';
      get('active').textContent=d.activeTiles+'/100';
      const ms=costs.length?costs.reduce((a,b)=>a+b,0)/costs.length:null;
      get('time').textContent=ms==null?'—':ms<.01?'<0.01 ms':ms.toFixed(2)+' ms';
      get('ms').textContent=get('delay').value+' ms';
    }
    t++;
  }
  function clock(at){
    if(!playing)return;
    if(at>=next){frame();next=next&&at-next<20?next+1000/60:at+1000/60;}
    request=requestAnimationFrame(clock);
  }
  get('play').onclick=()=>{
    playing=!playing;get('play').textContent=playing?'Pause':'Run lab';
    if(playing)request=requestAnimationFrame(clock);else cancelAnimationFrame(request);
  };
  get('delay').oninput=reset;get('turns').onchange=reset;get('grid').onchange=reset;
  get('reset').onclick=reset;reset();
})();
