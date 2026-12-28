'use strict';
// Generated pixels only. The model sees no ground truth. Run with --stress for eight alternate crossings.
const {tracker}=require('../app/lib/object-tracks');
const W=320,H=180,frame=new Uint8ClampedArray(W*H*4);
const set=(x,y,c)=>{if(x<0||x>=W||y<0||y>=H)return;let i=(y*W+x)*4;frame[i]=frame[i+1]=frame[i+2]=c;frame[i+3]=255;};
function disc(cx,cy,r,c){for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)if(x*x+y*y<=r*r)set(x+cx,y+cy,c);}
function line(cx,cy,a,start,end,r,c){for(let i=start;i<=end;i++)disc(Math.round(cx+i*Math.cos(a)),Math.round(cy+i*Math.sin(a)),r,c);}
function clock(x,y,r){
 disc(x+3,y+4,r+2,120);disc(x,y,r,22);disc(x,y,r-3,83);disc(x,y,r-4,243);
 for(let i=0;i<60;i++)line(x,y,2*Math.PI*i/60,r-(i%5?8:12),r-7,i%5?0:1,22);
 line(x,y,-2.52,0,r-20,2,25);line(x,y,-1.11,0,r-9,1,25);
 line(x,y,1.63,-4,r-7,0,85);disc(x,y,3,28);
}
function scene(i) {
 const mode=Math.floor(i/50),j=i%50;
 if(mode===0){for(let k=0;k<frame.length;k+=4){frame[k]=frame[k+1]=frame[k+2]=0;frame[k+3]=255;}return [];}
 const tick=mode===4?j+Math.floor(j/7)*2:j, t=tick%50, pan=mode===5?Math.round(78*Math.sin(j/8)):0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++) set(x,y,188+Math.floor((x-pan+y)/40)+(mode===5&&((x-pan+400)%52<3)?-33:0));
 const x=mode===5?160+pan:55+Math.min(t,50-t)*8,y=mode===5?90:88+Math.round(8*Math.sin(t/5));
 const items=[[x,y,42]];
 if(mode===2 && j>=20&&j<25)items.length=0;
 if(mode===3)items.push([W-x,162-y,36]);
 for(const t of items)clock(...t);
 return items;
}
function stress(i) {
 const m=Math.floor(i/50),j=i%50;
 const r=31+3*(m%4),s=31+3*((m*7)%4);
 const phase=2*Math.PI*(j+6*m)/50, pan=Math.round(8*Math.sin(phase));
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)set(x,y,176+(x>160?12:0)+Math.floor((x+y)/35));
 let dx=Math.round(102*Math.cos(phase)),dy=Math.round(10*Math.sin(phase));
 const items=[[160+pan+dx,90+dy,r],[160+pan-dx,90-dy+(m%3)*13,s]];
 for(const t of items)clock(...t);
 return items;
}
function iou([x,y,r],b){
 const a=Math.max(0,Math.min(x+r,b.x+b.w)-Math.max(x-r,b.x))*Math.max(0,Math.min(y+r,b.y+b.h)-Math.max(y-r,b.y));
 return a/(4*r*r+b.w*b.h-a);
}
function pairs(g,b){
 if(!g.length)return [];
 const opts=[pairs(g.slice(1),b)];
 for(const box of b)if(box.label==='clock'&&iou(g[0],box)>=.5)
   opts.push([[g[0],box],...pairs(g.slice(1),b.filter(x=>x!==box))]);
 const rank=a=>100*a.length+a.reduce((v,[t,d])=>v+iou(t,d),0);
 return opts.sort((a,b)=>rank(b)-rank(a))[0];
}
const pct=v=>[.5,.95,.99].map(q=>v.sort((a,b)=>a-b)[Math.ceil(q*v.length)-1]??null);
async function replay(detect,extra=false){
 const draw=extra?stress:scene,now=()=>performance.now(),rows=[],elapsed=[],assoc=[];
 let state,prior,ids,errors,step;
 for(let i=-8;i<(extra?400:300);i++){
   if(i===-8||i%50===0){
     step=tracker();prior=new Map();ids=[];errors=[];
     state={clip:i/50,targets:0,sure:0,match:0,held:0,changes:0,transfers:0};
   }
   const g=draw(i<0?i+58:i),t=now(),boxes=await detect(frame),mid=now();
   const found=step(boxes,(i+(i>=200&&i<250?Math.floor((i-200)/7)*2:0))*1000/30),end=now();
   if(i<0)continue;
   elapsed.push(mid-t);assoc.push(end-mid);
   const sure=found.filter(b=>!b.ambiguous),match=pairs(g,sure);
   state.targets+=g.length;state.sure+=sure.length;state.held+=found.length-sure.length;state.match+=match.length;
   for(const [a,b] of match){
     const k=g.indexOf(a);
     if(ids[k]&&ids[k]!==b.id)state.changes++;
     if(prior.has(b.id)&&prior.get(b.id)!==k)state.transfers++;
     ids[k]=b.id;prior.set(b.id,k);
     errors.push(Math.hypot(a[0]-b.x-b.w/2,a[1]-b.y-b.h/2));
     if(!extra&&i>75&&i<100&&b.vx<0)state.reverseFrames??=i-75;
   }
   if(i%50===49)rows.push({...state,errorPx:pct(errors)});
 }
 return {rows,n:elapsed.length,detectorMs:pct(elapsed),associationMs:pct(assoc)};
}
module.exports={replay};
if(require.main===module)(async()=>{
 const net=await require('../app/lib/local-vision').load();
 try{console.log(JSON.stringify(await replay(f=>net.detect(f),process.argv.includes('--stress'))));}
 finally{await net.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
