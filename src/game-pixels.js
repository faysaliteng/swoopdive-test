'use strict';
// Lossless scan lines. A high bit means copy directly from the preceding
// row in THIS image. Every frame is independently decoded, including after
// a scene change, a lost frame, a new window or an aborted observation.
function decodeGameRGB(part,w,h) {
  const invalid=()=>Error('Missing, masked or unsupported game area. Choose a smaller unobstructed area on the current macOS or Windows app.');
  if(!Number.isInteger(w)||w<10||w>320||!Number.isInteger(h)||h<10||h>180||!part)throw invalid();
  const n=w*h;
  if(part.rgbRows===undefined){
    if(typeof part.rgb!=='string'||part.rgb.length!==4*n||!/^[a-zA-Z0-9+/]+$/.test(part.rgb))throw invalid();
    const rgb=Buffer.from(part.rgb,'base64');
    if(rgb.length!==3*n)throw invalid();
    return rgb;
  }
  const s=part.rgbRows;
  if(part.rgb!==undefined||typeof s!=='string'||s.length<4||s.length>=4*n||s.length%4!==0||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(s))throw invalid();
  const packed=Buffer.from(s,'base64');
  const rgb=Buffer.alloc(n*3);
  const stride=3*w;
  let k=0,pos=0;
  try{
    for(let end=stride;end<=rgb.length;end+=stride) {
      while(pos<end) {
        if(k>=packed.length)throw invalid();
        const code=packed[k++],count=3*((code&127)+1);
        if(pos+count>end)throw invalid();
        if(code&128) {
          if(pos<stride)throw invalid();
          rgb.copyWithin(pos,pos-stride,pos-stride+count);
        }else{
          if(k+count>packed.length)throw invalid();
          rgb.set(packed.subarray(k,k+count),pos);
          k+=count;
        }
        pos+=count;
      }
    }
    if(k!==packed.length)throw invalid();
    return rgb;
  }catch(e){rgb.fill(0);throw e;}
  finally{packed.fill(0);}
}
module.exports={decodeGameRGB};
