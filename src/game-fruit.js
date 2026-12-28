'use strict';
// A fitted RGB segmentation table and a shape-normalized gesture regressor.
// No actions are emitted here. A caller decides whether to use each suggestion.
function createFruit(model=require('./game-fruit.json')) {
  const {palette,stroke}=model;
  if(model.version!==1||!Array.isArray(palette)||!Array.isArray(stroke)||stroke.length!==6||
    !stroke.every(Number.isFinite))throw Error('Invalid fruit model');
  const lookup=new Uint8Array(32768);
  for(const [key,value] of palette){
    if(!Number.isInteger(key)||key<0||key>=lookup.length||!Number.isInteger(value)||value<1||value>3)
      throw Error('Invalid fruit palette');
    lookup[key]=value;
  }
  const hold=reason=>({state:'hold',reason});
  let mask,queue,clock=-Infinity;
  return frame=>{
    const {width:w,height:h,data,at}=frame||{};
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<60||h<32||w>640||h>360||
      !ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||data.length!==w*h*4||
      !Number.isFinite(at)||at<=clock)return hold('invalid or stale image');
    clock=at;
    const n=w*h;
    if(!mask||mask.length!==n){mask=new Uint8Array(n);queue=new Int32Array(n);}
    let background=0;
    for(let i=0,k=0;i<n;i++,k+=4){
      const z=data[k+3]===255?lookup[((data[k]>>3)<<10)|((data[k+1]>>3)<<5)|(data[k+2]>>3)]:0;
      mask[i]=z;
      if(z===1)background++;
    }
    if(background<n*.55)return hold('unfamiliar scene');
    const targets=[],hazards=[];
    // Each pixel enters the flood-fill queue at most once.
    for(let i=0;i<n;i++){
      const label=mask[i];if(label!==2&&label!==3)continue;
      let size=1,sx=0,sy=0,left=w,right=0,top=h,bottom=0;
      mask[i]=0;queue[0]=i;
      for(let q=0;q<size;q++){
        const p=queue[q],x=p%w,y=(p/w)|0;
        sx+=x;sy+=y;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        if(x&&mask[p-1]===label){queue[size++]=p-1;mask[p-1]=0;}
        if(x+1<w&&mask[p+1]===label){queue[size++]=p+1;mask[p+1]=0;}
        if(y&&mask[p-w]===label){queue[size++]=p-w;mask[p-w]=0;}
        if(y+1<h&&mask[p+w]===label){queue[size++]=p+w;mask[p+w]=0;}
      }
      const x=sx/size+.5,y=sy/size+.5,r=Math.sqrt(size/Math.PI);
      if(label===3){if(size>n*.0004)hazards.push({x,y,r});continue;}
      const dx=right-left+1,dy=bottom-top+1,fill=size/(dx*dy),aspect=Math.min(dx,dy)/Math.max(dx,dy);
      if(size<n*.002||size>n*.023||fill<.48||aspect<.52||left===0||top===0||bottom===h-1||right===w-1)continue;
      targets.push({x,y,r,value:fill*aspect});
    }
    let best;
    for(const t of targets){
      if(best&&best.value>=t.value)continue;
      const x=t.x+t.r*stroke[0],y=t.y+t.r*stroke[1],x2=t.x+t.r*stroke[2],y2=t.y+t.r*stroke[3];
      if(Math.min(x,y,x2,y2)<=0||Math.max(x,x2)>=w-1||Math.max(y,y2)>=h-1)continue;
      if(hazards.some(z=>Math.hypot(z.x-t.x,z.y-t.y)<z.r+2.5*t.r))continue;
      best={state:'suggest',kind:'drag',keys:[],ms:stroke[4],rest:stroke[5],x,y,x2,y2,value:t.value};
    }
    return best||hold('no isolated fruit');
  };
}
module.exports={createFruit};
