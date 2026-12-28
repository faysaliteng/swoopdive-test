'use strict';
// NanoDet-Plus m 1.5x, 416x416. Only the desktop utility process loads ONNX.
// No input surfaces, accounts, files from the user, or network are needed.
const fs=require('node:fs'),path=require('node:path');
const sha='4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186';
const classes=('person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,stop sign,parking meter,bench,bird,cat,dog,horse,sheep,cow,elephant,bear,zebra,giraffe,backpack,umbrella,handbag,tie,suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,tennis racket,bottle,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,cake,chair,couch,potted plant,bed,dining table,toilet,TV,laptop,mouse,remote,keyboard,phone,microwave,oven,toaster,sink,refrigerator,book,clock,vase,scissors,teddy bear,hair dryer,toothbrush').split(',');
const side=416, plane=side*side, width=320,height=180, scale=side/width, top=91;
function frameOK(x) { return ArrayBuffer.isView(x) && x.BYTES_PER_ELEMENT===1 && x.length===width*height*4; }
function normalize(rgba,tensor) {
  if(!frameOK(rgba))throw TypeError('Expected a 320 × 180 RGBA frame');
  const mean=[103.53,116.28,123.675],sd=[57.375,57.12,58.395];
  for(let c=0;c<3;c++)tensor.fill(-mean[c]/sd[c],c*plane,(c+1)*plane);
  for(let y=0;y<234;y++){
    const v=Math.max(0,(y+.5)/scale-.5), row=v|0, fy=v-row;
    for(let x=0;x<side;x++){
      const u=Math.max(0,(x+.5)/scale-.5), col=u|0, fx=u-col;
      const a=(row*width+col)*4, b=col<width-1?a+4:a;
      const d=row<height-1?width*4:0;
      for(let c=0;c<3;c++){
        const above=rgba[a+c]*(1-fx)+rgba[b+c]*fx;
        const below=rgba[a+d+c]*(1-fx)+rgba[b+d+c]*fx;
        tensor[c*plane+(top+y)*side+x]=(above*(1-fy)+below*fy-mean[c])/sd[c];
      }
    }
  }
}
function distance(data,i) {
  let max=-Infinity;
  for(let k=0;k<8;k++)max=Math.max(max,data[i+k]);
  let s=0,t=0;
  for(let k=0;k<8;k++){const p=Math.exp(data[i+k]-max); s+=p; t+=p*k;}
  return t/s;
}
const clip=(x,max)=>Math.min(max,Math.max(0,x));
function overlap(a,b){
  const both=Math.max(0,Math.min(a.r,b.r)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.b,b.b)-Math.max(a.y,b.y));
  return both/((a.r-a.x)*(a.b-a.y)+(b.r-b.x)*(b.b-b.y)-both);
}
function decode(outputs,threshold=.35) {
  const boxes=[];
  for(const stride of [8,16,32]){
    const pitch=side/stride, n=pitch*pitch;
    const values=c=>Object.values(outputs).find(o=>o.dims[1]===n&&o.dims[2]===c).data;
    const cls=values(80), offsets=values(32);
    for(let i=0;i<n;i++){
      let score=threshold, category=-1;
      for(let j=0;j<80;j++) if(cls[i*80+j]>score){ score=cls[i*80+j]; category=j; }
      if(category<0) continue;
      const cx=(i%pitch+.5)*stride-.5,cy=((i/pitch|0)+.5)*stride-.5-top;
      const edge=k=>distance(offsets,i*32+k*8)*stride;
      const x=clip((cx-edge(0))/scale,width), y=clip((cy-edge(1))/scale,height);
      const r=clip((cx+edge(2))/scale,width), b=clip((cy+edge(3))/scale,height);
      if(r-x>1 && b-y>1) boxes.push({label:classes[category],score,x,y,r,b});
    }
  }
  const keep=[];
  for(const box of boxes.sort((a,b)=>b.score-a.score)){
    if(keep.some(k=>box.label===k.label && overlap(k,box)>.5))continue;
    keep.push(box);
    if(keep.length===24)break;
  }
  return keep.map(({label,score,x,y,r,b})=>({label,score:Math.round(score*1000)/1000,x:Math.round(x),y:Math.round(y),w:Math.round(r-x),h:Math.round(b-y)}));
}
async function load(){
  const model=fs.readFileSync(path.join(__dirname,'vision-model/nanodet.onnx'));
  if(require('node:crypto').createHash('sha256').update(model).digest('hex')!==sha)throw Error('Vision model integrity check failed');
  const ort=require('onnxruntime-node');
  ort.env.logLevel='error';
  const detector=await ort.InferenceSession.create(model,{executionProviders:['cpu'],intraOpNumThreads:2,interOpNumThreads:1,logSeverityLevel:3});
  const input=new ort.Tensor('float32',new Float32Array(plane*3),[1,3,side,side]);
  let busy=false;
  return {async detect(rgba) {
    if(busy)throw Error('Vision is busy');
    busy=true;
    try {
      normalize(rgba,input.data);
      return decode(await detector.run({[detector.inputNames[0]]:input}));
    } finally {input.data.fill(0);busy=false;}
  },close:()=>detector.release()};
}
module.exports={load,frameOK,decode,normalize,sha,labelFor:i=>classes[i]};
