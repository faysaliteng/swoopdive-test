'use strict';
// Experimental pixel-only controller for the benchmark's white rink.
// A fixed color detector supplies features, and the fitted policy chooses
// absolute coordinates. No access to the renderer, score, or desktop input.
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
function locate(data,w,h){
  let n=0,xsum=0,ysum=0,x2=0,y2=0,white=0,blue=0,red=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    if(data[i+3]<200)continue;
    const r=data[i],g=data[i+1],b=data[i+2];
    if(r>195&&g>195&&b>195)white++;
    if(b>160&&r<140&&g>78&&b-g>35)blue++;
    if(r>190&&r-g>70&&r-b>40)red++;
    if(r>=165&&g>92&&g-b>50&&r-b>63&&g<=r+17){
      n++;xsum+=x;ysum+=y;x2+=x*x;y2+=y*y;
    }
  }
  if(n<w*h*.00018||n>w*h*.0045||white<w*h*.08||blue<5||red<5)return null;
  const x=xsum/n,y=ysum/n;
  if(x2/n-x*x+y2/n-y*y>h*h*.0016)return null;
  return {x:(x+.5)/w-.5,y:(y+.5)/h-.5};
}
function createHockey(model=require('./game-hockey.json')){
  if(!model||!Array.isArray(model.weights)||model.weights.length!==6||
    !model.weights.every(Number.isFinite)||!Number.isFinite(model.ms)||model.ms<1||model.ms>250||
    !Number.isFinite(model.value))throw Error('Invalid hockey model');
  const {weights:w,ms}=model;
  let prev=null;
  return function suggest(frame){
    const {width,height,data,at}=frame||{};
    if(!Number.isFinite(at)||!Number.isInteger(width)||!Number.isInteger(height)||
      width<100||height<60||width>640||height>360||!ArrayBuffer.isView(data)||
      data.BYTES_PER_ELEMENT!==1||data.length!==width*height*4){
      prev=null;return {state:'hold',reason:'invalid frame'};
    }
    if(prev&&at<=prev.at)return {state:'hold',reason:'stale frame'};
    const p=locate(data,width,height);
    if(!p){prev=null;return {state:'hold',reason:'puck unavailable'};}
    const dt=prev&&at-prev.at<250&&prev.width===width&&prev.height===height?(at-prev.at)/1000:0;
    const vx=dt?clamp((p.x-prev.x)/dt,-1,1):0,vy=dt?clamp((p.y-prev.y)/dt,-1,1):0;
    prev={...p,width,height,at};
    // Two independent affine heads; the offsets, spatial gains and velocity
    // gains all come from population search. Value is mean validation progress.
    const x=width*(.5+w[0]*p.x+w[1]*vx+w[2]),y=height*(.5+w[3]*p.y+w[4]*vy+w[5]);
    return {state:'suggest',kind:'move',keys:[],ms,rest:0,x:clamp(x,0,width-1),y:clamp(y,0,height-1),value:model.value};
  };
}
module.exports={createHockey};
