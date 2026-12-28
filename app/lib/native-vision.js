'use strict';
const {EventEmitter}=require('node:events');
const {randomBytes}=require('node:crypto');
const {frameOK,labelFor}=require('./local-vision');
const {tracker}=require('./object-tracks');

function decodeRows(rows) {
  if(!Array.isArray(rows)||rows.length>24)throw Error('Invalid detector response');
  return rows.map(row=>{
    if(!Array.isArray(row)||row.length!==6)throw Error('Invalid detector row');
    const [k,score,x,y,w,h]=row;
    if(!Number.isSafeInteger(k)||!labelFor(k)||!Number.isFinite(score)||score<.35||score>1||
        ![x,y,w,h].every(Number.isSafeInteger)||x<0||y<0||w<1||h<1||x>=320||y>=180||
        x+w>321||y+h>181)throw Error('Invalid detector geometry');
    return {label:labelFor(k),score,x,y,w:Math.min(w,320-x),h:Math.min(h,180-y)};
  });
}

function createNativeVision(channel) {
  const id=randomBytes(16).toString('hex'),update=tracker(),worker=new EventEmitter();
  let live=true,busy=false;
  const begun=channel('begin',id);
  worker.postMessage=({frame,at})=>{
    if(!live||busy||!frameOK(frame)||!Number.isFinite(at))throw Error('Invalid detector request');
    busy=true;
    (async()=>{
      try {
        if(!await begun)throw Error('Cannot begin local detection');
        if(!live)return;
        const rows=await channel('detect',id,frame);
        if(live)worker.emit('message',{ok:true,boxes:update(decodeRows(rows),at)});
      }catch(_){
        if(live)worker.emit('message',{ok:false});
      }finally{frame.fill(0);busy=false;}
    })();
  };
  worker.kill=()=>{
    if(!live)return false;
    live=false;
    Promise.resolve(begun).then(()=>channel('stop',id)).catch(()=>{});
    return true;
  };
  return worker;
}
module.exports={createNativeVision,decodeRows};
