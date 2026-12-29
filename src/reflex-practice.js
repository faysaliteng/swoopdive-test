'use strict';
// A generated, local practice window. The controller receives only rendered
// pixels, the selected goal and capture times. Physics, outcomes and input
// delays are isolated here. There are no system input or provider APIs.
(function(root) {
  const {createReflex}=typeof module==='object'?require('./game-reflex'):root.SwoopReflex;
  const w=320,h=180,limit=12000,period=1000/120;
  const gold=[255,183,63],mint=[68,224,205];
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
  const round=x=>Math.round(x*1000)/1000;
  function stats(list) {
    const rows=list.slice().sort((x,y)=>x-y);
    const q=n=>rows.length?round(rows[Math.ceil(rows.length*n)-1]):null;
    return {n:rows.length,p50:q(.50),p95:q(.95),p99:q(.99)};
  }
  function game(mode,seed,incoming,pattern) {
    const data=new Uint8ClampedArray(w*h*4);
    const rgba=new Uint32Array(data.buffer);
    const color=(r,g,b)=>(0xff000000|(b<<16)|(g<<8)|r)>>>0;
    const bg=color(7,22,44),line=color(13,40,67),mark=color(28,66,104),accent=color(58,94,153);
    const goldInk=color(...gold),mintInk=color(...mint);
    let s=seed>>>0;
    const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
    const pointer=mode==='follow'||mode==='tap',jump=mode==='jump',dodge=mode.startsWith('dodge');
    const horizontal=mode.endsWith('-x');
    const side=horizontal?w:h,end=horizontal?h:w,bar=end-21;
    let x,y,vx,vy,pos=side*.5,axis=0,lift=0,vel=0,clock=0,turn=0;
    let points=0,tries=0,cursor=null,ended=false,tail=[];
    function spawn() {
      tail=[];
      if(pointer){
        x=44;y=58;vx=195+rnd()*108;vy=119+rnd()*63;
      } else if(jump){
        x=306;y=145;vx=-(215+rnd()*145);vy=0;
      } else {
        const a=dodge?clamp(pos+(rnd()-.5)*95,20,side-20):25+rnd()*(side-50);
        const speed=(bar-12)*(.95+.62*rnd());
        const drift=(rnd()-.5)*(dodge?135:225);
        x=horizontal?a:12;y=horizontal?12:a;
        vx=horizontal?drift:speed;vy=horizontal?speed:drift;
      }
    }
    const group=[];
    function resetBall(a,phase=0) {
      a.u=dodge?clamp(pos+(rnd()-.5)*95,17,side-17):23+rnd()*(side-46);
      a.v=12+phase*(bar-17);
      a.speed=(bar-17)*(.69+(.08*rnd()));
      a.drift=(rnd()-.5)*(dodge?135:190);
      a.turn=clock+24+Math.floor(43*rnd());
    }
    function clear() {axis=0;cursor=null;}
    function act(command) {
      if(ended)return;
      if(command.kind==='direction'){
        axis=['right','down'].includes(command.key)?1:-1;
      }else if(command.kind==='move'||command.kind==='click'){
        cursor={x:command.x,y:command.y};
        if(command.kind==='click'){
          tries++;if(Math.hypot(x-cursor.x,y-cursor.y)<=9)points++;
          ended=true;
        }
      }else if(command.kind==='jump'){
        if(!lift && !vel)vel=445;
      }else clear();
    }
    function tick() {
      if(ended)return;
      clock++;
      if(clock%4===0){
        tail.push({x,y});if(tail.length>8)tail.shift();
      }
      pos=clamp(pos+axis*(horizontal?348:255)/120,18,side-18);
      if(incoming){
        for(const a of group){
          a.u+=a.drift/120;a.v+=a.speed/120;
          if(a.u<9||a.u>side-9){a.u=clamp(a.u,9,side-9);a.drift*=-1;}
          if(clock>=a.turn){
            a.turn=clock+24+Math.floor(47*rnd());
            if(rnd()<.42)a.drift*=-1;
          }
          if(a.v>=bar-5){
            tries++;
            if((Math.abs(a.u-pos)<=22)!==dodge)points++;
            resetBall(a);
          }
        }
        return;
      }
      const oldX=x;
      if(pointer && ++turn>=52) {
        turn=0;
        if(rnd()<.42)vx=-Math.sign(vx)*(160+rnd()*200);
        if(rnd()<.32)vy=-Math.sign(vy)*(90+rnd()*150);
      }
      x+=vx/120;y+=vy/120;
      if(!jump && (horizontal||pointer)){
        if(x<10||x>w-10){x=clamp(x,10,w-10);vx=-vx;}
      }
      if(!jump && (!horizontal||pointer)){
        if(y<10||y>h-10){y=clamp(y,10,h-10);vy=-vy;}
      }
      if(jump){
        lift+=vel/120;vel-=1740/120;
        if(lift<=0){lift=vel=0;}
        if(oldX>61 && x<=61){tries++;if(lift>17)points++;}
        if(x<12)spawn();
      }else if(!pointer && (horizontal?y:x)>=bar-5){
        tries++;
        const near=Math.abs((horizontal?x:y)-pos)<=22;
        if(near!==dodge)points++;
        spawn();
      }
    }
    function box(x,y,a,b,c) {
      const first=clamp(Math.round(x),0,w),last=clamp(Math.round(x+a),first,w);
      for(let j=clamp(Math.round(y),0,h),end=clamp(Math.round(y+b),0,h);j<end;j++)
        rgba.fill(c,j*w+first,j*w+last);
    }
    function disk(x,y,r,c) {
      for(let j=-r;j<=r;j++){
        const d=Math.floor(Math.sqrt(r*r-j*j));box(x-d,y+j,2*d+1,1,c);
      }
    }
    function draw() {
      rgba.fill(bg);
      for(let i=8;i<w;i+=24)box(i,0,1,h,line);
      for(let j=8;j<h;j+=24)box(0,j,w,1,line);
      for(let i=0;i<5;i++){
        const a=(i*89+clock*(.33+i*.16))%w,b=(i*61+clock*(.16+i*.07))%h;
        box(a-3,b,7,1,accent);box(a,b-3,1,7,accent);
      }
      if(jump){
        box(0,155,w,2,mark);
        box(53,136-lift,17,18,mintInk);
      }else if(!pointer){
        for(let i=0;i<side;i+=8){
          if(horizontal)box(i,bar,5,1,mark);else box(bar,i,1,5,mark);
        }
        if(horizontal)box(pos-16,bar-4,33,9,mintInk);
        else box(bar-4,pos-16,9,33,mintInk);
      }
      if(incoming){
        for(const a of group) {
          const u=horizontal?a.u:a.v,v=horizontal?a.v:a.u;
          if(pattern){
            const shade=219+Math.floor(25*Math.cos(clock*.074));
            disk(u,v,6,color(shade,shade,shade));
            for(let i=-1;i<=1;i++)box(u+i*3-1,v-4,2,8,color(148,148,148));
          }else disk(u,v,6,goldInk);
        }
        return data;
      }
      for(let i=0;i<tail.length;i++)disk(tail[i].x,tail[i].y,1+Math.floor(i*.48),color(58+11*i,60+7*i,72));
      if(pattern){
        const shade=219+Math.floor(25*Math.cos(clock*.074));
        disk(x,y,9,color(shade,shade,shade));
        for(let i=-1;i<=1;i++)box(x+i*4-1,y-6,2,12,color(148,148,148));
      }else{
        disk(x,y,10,color(138,87,40));disk(x,y,8,goldInk);
      }
      return data;
    }
    function score() {
      if(mode==='follow'&&clock>18){tries++;if(cursor&&Math.hypot(x-cursor.x,y-cursor.y)<=10)points++;}
      return {points,tries,cursor:cursor&&{...cursor},ended};
    }
    if(incoming){
      for(const phase of [0,.333,.666]){
        const a={};resetBall(a,phase);group.push(a);
      }
    }else spawn();
    // Score the chosen object after the decision. No coordinates or ground
    // truth leave this function, and the controller never receives this result.
    let rankChecks=0,rankErrors=0,ties=0;
    function evaluate(choice){
      if(!incoming)return;
      const order=group.map(a=>({a,t:(bar-5-a.v)/a.speed})).sort((a,b)=>a.t-b.t);
      if(order[1].t-order[0].t<=period/1000){ties++;return;}
      const {u,v}=order[0].a;
      rankChecks++;
      if(!choice||Math.hypot(choice.x-(horizontal?u:v),choice.y-(horizontal?v:u))>1)rankErrors++;
    }
    const ranking=()=>incoming?{rankChecks,rankErrors,ties}:{};
    return {tick,draw,act,score,clear,evaluate,ranking};
  }

  function createPractice({mode='catch-x',seed=7919,incoming=false,pattern=false,delayMs=45,now=()=>performance.now()}={}) {
    if(!Number.isSafeInteger(seed)||!Number.isFinite(delayMs)||delayMs<0||delayMs>180)throw Error('Invalid practice options');
    const pointer=mode==='follow'||mode==='tap';
    const ranges=(pointer?[gold]:[gold,mint]).map(c=>[0,0,w-1,h-1,...c,...c]);
    if(typeof incoming!=='boolean'||incoming&&!['catch-x','catch-y','dodge-x','dodge-y'].includes(mode))
      throw Error('Multiple objects require catch or dodge');
    if(typeof pattern!=='boolean'||pattern&&mode==='tap')throw Error('Use motion only without clicks');
    const brain=pattern?createReflex('@motion/'+(incoming?'incoming/':'')+mode+'/motion'+(mode==='follow'?'':'/cyan'),[],w,h):
      createReflex('@motion/'+(incoming?'incoming/':'')+mode,ranges,w,h);
    const world=game(mode,seed,incoming,pattern),due=[];
    let began,last,ticks=0,frames=0,holds=0,gaps=0,commands=0,stopped=false,pendingTap=false;
    const capture=[],decision=[],dispatch=[],interval=[];
    let score={points:0,tries:0,cursor:null};
    const summary=()=>({mode,seed,incoming,pattern,delayMs,frames,holds,commands,gaps,score:score.points,opportunities:score.tries,
      captureMs:stats(capture),decisionMs:stats(decision),inputDelayMs:stats(dispatch),frameIntervalMs:stats(interval),
      ...world.ranking(),source:'Generated board with delayed virtual controls'});
    function clear(){due.length=0;pendingTap=false;world.clear();}
    function stop(){clear();brain.reset();stopped=true;}
    function step(at,read=rgba=>rgba){
      if(stopped||!Number.isFinite(at)||at<=last)return null;
      if(began===undefined)began=at;
      const elapsed=Math.min(limit,at-began);
      if(last!==undefined){
        interval.push(at-last);
        if(at-last>120){clear();brain.reset();gaps++;}
      }
      last=at;
      while(ticks<Math.floor(elapsed/period)){
        ticks++;
        const t=ticks*period;
        while(due.length && due[0].due<=t){
          const a=due.shift();world.act(a.command);dispatch.push(t-a.at);commands++;
        }
        world.tick();
      }
      score=world.score();
      if(score.ended || elapsed>=limit) {
        stop();
        return {done:true,score,report:summary()};
      }
      const image=world.draw();
      const t0=now(),data=read(image),t1=now();
      const after=Math.max(0,t1-t0);
      const plan=brain.observe({width:w,height:h,data,at},true,delayMs+after);
      const t2=now();
      frames++;
      capture.push(after);decision.push(t2-t1);
      if(plan.state==='hold'||t2-t0>120){
        holds++;
        clear();
      }else if(!pendingTap){
        if(due.length>=24){gaps++;clear();}
        else {
          if(incoming&&plan.kind==='direction')world.evaluate(brain.forecast());
          if(plan.kind==='click')pendingTap=true;
          due.push({command:plan,due:elapsed+delayMs,at:elapsed});
        }
      }
      return {score,plan,frames,remaining:limit-elapsed,work:t2-t0};
    }
    return {stop,step,summary};
  }
  const api=Object.freeze({createPractice});
  if(typeof module==='object')module.exports=api;
  else root.SwoopPractice=api;
})(globalThis);
