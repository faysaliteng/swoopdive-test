'use strict';
// Sparse, causal image flow. Pixel coordinates refer to the current capture.
// dx,dy are displacements since the preceding capture, not pixels per second.
// The global fit is apparent motion at the image center plus fractional radial
// expansion in the image plane. It does not estimate metric depth or camera pose.
const blank=()=>({dx:0,dy:0,confidence:0,expansion:0,cells:[]});
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
function buffer(width,height){
  return {gray:new Uint8Array(width*height),
    blur:new Uint16Array((width>>1)*height),half:new Uint8Array((width>>1)*(height>>1))};
}
// A separable binomial kernel before decimation keeps odd camera steps from
// changing the matching pattern. The one-pixel margin is never sampled.
function prepare({width:w,height:h,data},out){
  const {gray,half,blur}=out;
  for(let i=0,k=0;i<gray.length;i++,k+=4){
    gray[i]=data[k+3]?(77*data[k]+150*data[k+1]+29*data[k+2]+128)>>8:0;
  }
  const sw=w>>1;
  for(let y=0;y<h;y++){
    let i=y*w+2;
    for(let x=1;x<sw-1;x++,i+=2)
      blur[y*sw+x]=gray[i-2]+4*(gray[i-1]+gray[i+1])+6*gray[i]+gray[i+2];
  }
  for(let y=1;y<(h>>1)-1;y++){
    let i=2*y*sw+1;
    for(let x=1;x<sw-1;x++,i++){
      half[y*sw+x]=(blur[i-2*sw]+4*(blur[i-sw]+blur[i+sw])+6*blur[i]+blur[i+2*sw]+128)>>8;
    }
  }
}
// det/trace is a cheap lower bound on the small eigenvalue of the gradient
// tensor. A straight edge gives only one direction and cannot anchor 2-D flow.
function corner(p,i,w){
  let a=0,b=0,c=0;
  for(let j=i-w;j<=i+w;j+=w)for(let k=j-1;k<=j+1;k++){
    const u=p[k+1]-p[k-1],v=p[k+w]-p[k-w];
    a+=u*u;b+=u*v;c+=v*v;
  }
  return (a*c-b*b)/(1+a+c);
}
function sad(a,b,i,j,w,r,bound){
  let s=0;
  const end=i+r*w;
  for(i-=r*w,j-=r*w;i<=end;i+=w,j+=w){
    for(let k=-r;k<=r;k++)s+=Math.abs(a[i+k]-b[j+k]);
    if(s>=bound)break;
  }
  return s;
}
// This fixed 7×7 patch accounts for most comparisons.
function coarse(a,b,i,j,w,bound){
  let s=0;
  const end=i+3*w;
  for(i-=3*w,j-=3*w;i<=end;i+=w,j+=w){
    s+=Math.abs(a[i-3]-b[j-3])+Math.abs(a[i-2]-b[j-2])+Math.abs(a[i-1]-b[j-1])+
       Math.abs(a[i]-b[j])+Math.abs(a[i+1]-b[j+1])+Math.abs(a[i+2]-b[j+2])+Math.abs(a[i+3]-b[j+3]);
    if(s>=bound)break;
  }
  return s;
}
function variation(p,i,w,r){
  let sum=0,mad=0;
  for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)sum+=p[i+y*w+x];
  const mean=sum/((2*r+1)**2);
  for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)mad+=Math.abs(p[i+y*w+x]-mean);
  return mad;
}
function subpixel(minus,center,plus){
  const curve=plus+minus-2*center;
  return curve>0?clamp((minus-plus)/(.2+2*curve),-.5,.5):0;
}
// Search both signs without using the previous flow as a prior. Keep the
// next-best *separate* basin to reject repeats. Truncate losing SAD evaluations.
function match(prev,now,w,h,x,y){
  const sw=w>>1,sh=h>>1;
  const l=Math.max(4,x-15),r=Math.min(sw-5,x+15);
  const t=Math.max(4,y-12),b=Math.min(sh-5,y+12);
  const i=y*sw+x;
  let best=Infinity,next=Infinity,bx=x,by=y;
  for(let v=t;v<=b;v++)for(let u=l;u<=r;u++){
    const d=coarse(prev.half,now.half,i,v*sw+u,sw,next);
    if(d<best){
      if(Math.abs(u-bx)>1||Math.abs(v-by)>1)next=best;
      best=d;bx=u;by=v;
    }else if(d<next&&(Math.abs(u-bx)>1||Math.abs(v-by)>1))next=d;
  }
  if(!Number.isFinite(next)||next<best*1.08+20)return null;
  const a=prev.gray,c=now.gray,p=2*(y*w+x);
  const spread=variation(a,p,w,5);
  if(spread<121*4)return null;
  let j=0,cost=spread*.72,ux=0,uy=0;
  for(let v=2*by-2;v<=2*by+2&&v<h-6;v++)for(let u=2*bx-2;u<=2*bx+2&&u<w-6;u++){
    const q=v*w+u,d=sad(a,c,p,q,w,5,cost);
    if(d<cost){cost=d;j=q;ux=u;uy=v;}
  }
  if(!j)return null;
  // The best displacement must remain a local minimum and have a unique
  // inverse in its neighborhood, including when the predicted point vanished.
  const left=sad(a,c,p,j-1,w,5,Infinity),right=sad(a,c,p,j+1,w,5,Infinity);
  const up=sad(a,c,p,j-w,w,5,Infinity),down=sad(a,c,p,j+w,w,5,Infinity);
  if(Math.min(left,right,up,down)<cost||left+right<=2*cost||up+down<=2*cost)return null;
  if(cost>0){
    for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
      if((u||v)&&sad(a,c,p+u+v*w,j,w,5,cost)<cost)return null;
    }
    ux+=subpixel(left,cost,right);uy+=subpixel(up,cost,down);
  }
  const confidence=(1-.8*cost/spread)*Math.min(1,(next-best)/(next*.42));
  if(confidence<.38)return null;
  return {x:ux+.5,y:uy+.5,dx:ux-2*x,dy:uy-2*y,confidence};
}
// Model m_i = translation + expansion * (previous_i - center). Each pair
// offers a hypothesis, then bounded residuals reject independently moving
// objects. A compact foreground cluster is insufficient evidence of a pan.
function fit(cells,w,h){
  const n=cells.length;
  const local={...blank(),cells};
  if(n<4)return local;
  const px=i=>cells[i].x-cells[i].dx-w*.5;
  const py=i=>cells[i].y-cells[i].dy-h*.5;
  let score=0,dx=0,dy=0,expansion=0;
  for(let i=0;i<n;i++)for(let j=i;j<n;j++){
    const x=px(i)-px(j),y=py(i)-py(j),d=x*x+y*y;
    if(i!==j&&d<64)continue;
    const a=cells[i],b=cells[j];
    const e=i===j?0:((a.dx-b.dx)*x+(a.dy-b.dy)*y)/d;
    if(Math.abs(e)>.24)continue;
    const u=.5*(a.dx+b.dx-e*(px(i)+px(j))),v=.5*(a.dy+b.dy-e*(py(i)+py(j)));
    let votes=0;
    for(let k=0;k<n;k++){
      const m=cells[k],du=m.dx-u-e*px(k),dv=m.dy-v-e*py(k);
      votes+=m.confidence*Math.max(0,1-(du*du+dv*dv)/6.25);
    }
    if(votes>score){score=votes;dx=u;dy=v;expansion=e;}
  }
  let count=0,support=0;
  for(let pass=0;pass<2;pass++){
    let sx=0,sy=0,su=0,sv=0,rr=0,ru=0,regions=0;
    count=support=0;
    for(let i=0;i<n;i++){
      const t=cells[i],x=px(i),y=py(i),u=t.dx,v=t.dy;
      const a=u-dx-expansion*x,b=v-dy-expansion*y;
      const weight=t.confidence*(1-(a*a+b*b)/6.25);
      if(weight<=0)continue;
      count++;support+=weight;regions|=1<<((x>0?1:0)+(y>0?2:0));
      sx+=weight*x;sy+=weight*y;su+=weight*u;sv+=weight*v;
      rr+=weight*(x*x+y*y);ru+=weight*(x*u+y*v);
    }
    if(count<Math.max(4,n*.45)||![7,11,13,14,15].includes(regions))return local;
    const variance=rr-(sx*sx+sy*sy)/support;
    if(variance<support*.02*(w*w+h*h))return local;
    expansion=(ru-(sx*su+sy*sv)/support)/variance;
    if(Math.abs(expansion)>.24)return local;
    dx=(su-expansion*sx)/support;dy=(sv-expansion*sy)/support;
  }
  return {dx,dy,confidence:clamp(support/Math.max(n,8),0,1),expansion,cells};
}
function compare(prev,now,w,h){
  const cells=[],sw=w>>1,sh=h>>1;
  let available=0;
  // Work is independent of the number of edges on screen. Six by four
  // regions yield at most 24 anchors even in heavily textured scenes.
  const cols=Math.min(6,(sw-8)>>2),rows=Math.min(4,(sh-8)>>2);
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    const x0=4+Math.floor(c*(sw-8)/cols),x1=4+Math.floor((c+1)*(sw-8)/cols);
    const y0=4+Math.floor(r*(sh-8)/rows),y1=4+Math.floor((r+1)*(sh-8)/rows);
    let max=350,bx=-1,by=0;
    for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){
      const value=corner(prev.half,y*sw+x,sw);
      if(value>max){max=value;bx=x;by=y;}
    }
    if(bx<0)continue;
    available++;
    const cell=match(prev,now,w,h,bx,by);
    if(cell)cells.push(cell);
  }
  // Isolated accidental correspondences on a new scene do not imply motion.
  if(available>=6&&cells.length<available*.2)return blank();
  return fit(cells,w,h);
}
function createGameFlow(){
  let width=0,height=0,at=-Infinity,prev=null,now=null;
  function reset(){
    for(const frame of [prev,now])if(frame)for(const bytes of Object.values(frame))bytes.fill(0);
    width=height=0;prev=now=null;at=-Infinity;
  }
  function update(frame){
    const {width:w,height:h,data,at:time}=frame||{};
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<10||h<10||w>640||h>360||
       !Number.isFinite(time)||!ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||data.length!==w*h*4){
      reset();return blank();
    }
    if(time<=at)return blank();
    if(w!==width||h!==height){
      reset();width=w;height=h;
      prev=buffer(w,h);now=buffer(w,h);
    }
    prepare(frame,now);
    const result=time-at<=160?compare(prev,now,w,h):blank();
    const swap=prev;prev=now;now=swap;at=time;
    return result;
  }
  return {reset,update};
}
module.exports={createGameFlow};
