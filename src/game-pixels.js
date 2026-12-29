'use strict';
// A high bit means copy directly from the preceding row in THIS image.
// A row never refers to bytes retained from an older capture.
function decode(part,w,h,rgba) {
  const invalid=()=>Error('Missing, masked or unsupported game area. Choose a smaller unobstructed area on the current macOS or Windows app.');
  if(!Number.isInteger(w)||w<10||w>320||!Number.isInteger(h)||h<10||h>180||!part)throw invalid();
  const n=w*h;
  if(rgba&&rgba.length!==4*n)throw invalid();
  const rows=part.rgbRows!==undefined;
  const s=rows?part.rgbRows:part.rgb;
  if(typeof s!=='string'||(rows?
      part.rgb!==undefined||s.length<4||s.length>=4*n||s.length%4!==0||!/^[a-zA-Z0-9+/]+={0,2}$/.test(s):
      s.length!==4*n||!/^[a-zA-Z0-9+/]+$/.test(s)))throw invalid();
  const packed=Buffer.from(s,'base64');
  if(!rows&&!rgba&&packed.length===3*n)return packed;
  const out=rgba||Buffer.alloc(3*n);
  const bytes=rgba?4:3,stride=w*bytes;
  let k=0,pos=0;
  try{
    if(!rows){
      if(!rgba||packed.length!==3*n)throw invalid();
      while(k<packed.length){
        out[pos++]=packed[k++];out[pos++]=packed[k++];out[pos++]=packed[k++];out[pos++]=255;
      }
    }else{
      // Expand only literal pixels. Matching runs are already in the
      // destination format and include their validated opaque alpha.
      for(let end=stride;end<=out.length;end+=stride) {
        while(pos<end) {
          if(k>=packed.length)throw invalid();
          const code=packed[k++],pixels=(code&127)+1,stop=pos+pixels*bytes;
          if(stop>end)throw invalid();
          if(code&128) {
            if(pos<stride)throw invalid();
            out.copyWithin(pos,pos-stride,stop-stride);
            pos=stop;
          }else{
            if(k+3*pixels>packed.length)throw invalid();
            if(rgba){
              while(pos<stop){
                out[pos++]=packed[k++];out[pos++]=packed[k++];out[pos++]=packed[k++];out[pos++]=255;
              }
            }else{
              while(pos<stop)out[pos++]=packed[k++];
            }
          }
        }
      }
    }
    if(k!==packed.length)throw invalid();
    return out;
  }catch(e){out.fill(0);throw e;}
  finally{packed.fill(0);}
}
function decodeGameRGB(part,w,h){return decode(part,w,h,null);}
function decodeGameRGBA(part,w,h,output){
  if(!(output instanceof Uint8ClampedArray))throw Error('Missing game pixel storage');
  try{return decode(part,w,h,output);}
  catch(e){output.fill(0);throw e;}
}
module.exports={decodeGameRGB,decodeGameRGBA};
