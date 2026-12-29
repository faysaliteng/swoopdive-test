'use strict';

// The native owner verifies authorization, focus and the absolute frame
// deadline. This module returns only a tentative sign for that same frame.
const {createReflex}=require('../../src/game-reflex');
const W=320, H=180, TOP=24, BOTTOM=174, ROW=4*W;
const CHARS=ROW*H/3*4, START=ROW*TOP/3*4, END=ROW*BOTTOM/3*4;
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const sextet=new Uint8Array(128);
for(let i=0;i<64;i++)sextet[alphabet.charCodeAt(i)]=i;

// All three bands contain a multiple of three bytes. Decode the playfield
// directly into reusable storage, excluding the scoreboard and bottom ruler.
// The wire length is exact and no padding or whitespace is legal.
function decode(text,bytes){
  for(let i=START,j=0;i<END;i+=4){
    const bits=(sextet[text.charCodeAt(i)]<<18)|(sextet[text.charCodeAt(i+1)]<<12)|
      (sextet[text.charCodeAt(i+2)]<<6)|sextet[text.charCodeAt(i+3)];
    bytes[j++]=bits>>16;
    bytes[j++]=bits>>8;
    bytes[j++]=bits;
  }
}
function createPaddle(){
  const data=new Uint8Array(ROW*(BOTTOM-TOP));
  const eye=createReflex('@motion/catch-x/gold/cyan',[],W,BOTTOM-TOP);
  let seq=0,at=-Infinity;
  function frame(p){
    if (!p || typeof p!=='object' || Array.isArray(p) || Object.keys(p).length!==3 ||
        !Number.isSafeInteger(p.seq) || p.seq<=seq || !Number.isFinite(p.t) || p.t<0 || p.t<=at ||
        typeof p.rgba!=='string' || p.rgba.length!==CHARS || /[^A-Za-z0-9+/]/.test(p.rgba)){
      eye.reset();
      throw Error('Invalid Raincatch frame');
    }
    seq=p.seq;
    at=p.t;
    try{
      decode(p.rgba,data);
      // The visible player must still be in the paddle lane. The reflex
      // independently rejects a missing, ambiguous or discontinuous target.
      let player=0;
      for(let i=ROW*(162-TOP);i<data.length;i+=4){
        if(data[i]<120 && data[i+1]>156 && data[i+2]>204 && data[i+3]>=250)player++;
      }
      if(player<29){eye.reset();return 0;}
      const plan=eye.observe({width:W,height:BOTTOM-TOP,data,at},true,24);
      if(plan.state!=='ready' || plan.kind!=='direction')return 0;
      return plan.key==='left' ? -1 : plan.key==='right' ? 1 : 0;
    }finally{
      data.fill(0);
    }
  }
  return {frame};
}
module.exports={createPaddle};
