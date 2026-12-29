'use strict';
// A small text view of an RGB game sample. It has no access to the board,
// controller, process or input. It measures shape, color and position only.
// There is no velocity estimate or claim of identity from a single image.
const {toneIndex}=require('./game-reflex');

function playfield(rgb,width,height) {
  return measured(rgb,width,height,3);
}
// Game views own the RGBA buffer and erase it after the observation.
function inspectRGBA(rgba,width,height) {
  return measured(rgba,width,height,4);
}
function measured(rgb,width,height,channels) {
  if(!(rgb instanceof (channels===4?Uint8ClampedArray:Uint8Array))||!Number.isInteger(width)||!Number.isInteger(height)||
     width<10||height<10||width>320||height>180||rgb.length!==channels*width*height)
    throw Error('A bounded RGB observation is required');
  const area=width*height,mask=new Uint8Array(area),queue=new Int32Array(area);
  const tones=toneIndex(),objects=[];
  let components=0;
  try {
    for(let i=0,k=0;i<area;i++,k+=channels){
      const r=rgb[k],g=rgb[k+1],b=rgb[k+2];
      const label=tones.classify(r,g,b);
      if(label)mask[i]=label;
      else if(Math.min(r,g,b)>110 && Math.max(r,g,b)-Math.min(r,g,b)<19)mask[i]=255;
    }
    for(let at=0;at<area;at++) {
      const color=mask[at];
      if(!color)continue;
      queue[0]=at;mask[at]=0;
      let n=1,left=width,top=height,right=0,bottom=0,min=255,max=0;
      for(let j=0;j<n;j++){
        const pos=queue[j],x=pos%width,y=(pos/width)|0;
        left=Math.min(x,left);right=Math.max(x,right);top=Math.min(top,y);bottom=Math.max(bottom,y);
        const value=Math.max(rgb[channels*pos],rgb[channels*pos+1],rgb[channels*pos+2]);
        min=Math.min(min,value);max=Math.max(max,value);
        for(let v=Math.max(0,y-1);v<=Math.min(height-1,y+1);v++){
          for(let u=Math.max(0,x-1);u<=Math.min(width-1,x+1);u++){
            const t=v*width+u;
            if(mask[t]===color){queue[n++]=t;mask[t]=0;}
          }
        }
      }
      const w=right-left+1,h=bottom-top+1;
      if(n<14||w<3||h<3||n>area*.19||n<.12*w*h||left===0||top===0||right===width-1||bottom===height-1)continue;
      components++;
      if(components>18)return {width,height,crowded:true,objects:[]};
      const shape=w>h*1.65?'horizontal bar':h>w*1.65?'vertical bar':n<w*h*.4?'ring':'compact';
      objects.push({color:color===255?'neutral':tones.names[color-1],shape,
        x:Math.round((left+right)/2),y:Math.round((top+bottom)/2),width:w,height:h,pixels:n,
        contrast:max-min});
    }
    objects.sort((a,b)=>a.x-b.x||a.y-b.y);
    return {width,height,crowded:false,objects};
  }finally{
    mask.fill(0);queue.fill(0);
  }
}

function describeField(rgb,width,height) {
  const view=playfield(rgb,width,height);
  if(view.crowded)return 'Too many objects to describe reliably.';
  const group=new Map();
  for(const obj of view.objects){
    const kind=obj.color+' '+obj.shape;
    if(!group.has(kind))group.set(kind,[]);
    const more=obj.color==='neutral'&&obj.contrast>50?' textured':'';
    group.get(kind).push(obj.width+'x'+obj.height+' at '+obj.x+','+obj.y+more);
  }
  return [...group].map(([key,parts])=>parts.length+' '+key+' | '+parts.join(' | ')).join('\n')||'No distinct components.';
}
module.exports={playfield,describeField,inspectRGBA};
