'use strict';
// Model selection for a generated practice view. Only a single visible
// color can be selected. A reply is never a click or an executable action.
const {describeObjects}=require('../../src/game-reflex');
const {decodeGameRGB}=require('../../src/game-pixels');
const rules=Object.freeze(['smallest','middle','largest']);
const colors=Object.freeze(['red','green','gold','pink','blue']);
const instruction='Choose one disk on this practice board. Reply with exactly its color in lowercase. Use one name from the list. No explanation.';
const message=rule=>rule==='middle'?'Which color is the medium-sized disk? Use the second by diameter, ignoring left-to-right position.':
  'Which disk is the '+rule+' in size?';
const clock=()=>Number(process.hrtime.bigint())/1e6;
const failed=()=>Object.assign(Error('No verified target. No movements sent.'),{code:'target_unavailable'});
function inventory(rgb) {
  const items=describeObjects(rgb,320,180,colors);
  if(items.length!==3||items.some(x=>x.width<8||Math.abs(x.width-x.height)>2||
      x.pixels<.63*x.width*x.height||x.pixels>.94*x.width*x.height))throw failed();
  // Independent measurements of area and bounding diameter must agree.
  // Never rely on the order of the disks from left to right.
  const sorted=[...items].sort((a,b)=>a.pixels-b.pixels);
  for(let i=1;i<sorted.length;i++){
    const a=sorted[i-1],b=sorted[i];
    if(b.pixels<a.pixels*1.1||Math.min(b.width,b.height)-Math.max(a.width,a.height)<3)throw failed();
  }
  return items;
}
function question(rule,items){
  if(!rules.includes(rule))throw failed();
  const names=items.map(x=>x.color).join(', ');
  // Give a text-only model the same three measured objects, sorted by
  // diameter. The order and captions do not depend on the requested goal.
  const list=[...items].sort((a,b)=>a.width-b.width)
    .map((x,i)=>rules[i]+' disk | '+x.color+' = '+x.width+' pixels').join('\n');
  return {system:instruction+' The possible colors are '+names+'.',
    text:'Measured disks sorted by diameter\n'+list+'\nReturn the color of the '+rule+' disk.',pictureText:message(rule)};
}
async function apple({system,text,signal}){
  const client=require('../../providers/apple').createApple();
  try{
    const reply=await client.ask({system,text,signal,timeoutMs:10000});
    return {text:reply.text,provider:'apple-on-device',input:'measured objects'};
  }finally{await client.close();}
}
async function pickTarget({send,rule,signal,choose=apple,progress=()=>{}}) {
  const open=()=>{if(signal?.aborted)throw failed();};
  if(!rules.includes(rule))throw failed();
  async function preview(id){
    open();
    const frame=await send('preview');
    open();
    if(frame.preview!==id||frame.answer!==undefined)throw failed();
    return decodeGameRGB(frame,320,180);
  }
  const rgb=await preview(1);
  try{
    const first=inventory(rgb);
    progress({stage:'choosing'});
    const at=clock();
    open();
    const copy=Buffer.from(rgb);
    let reply;
    try { reply=await choose({...question(rule,first),rgb:copy,signal}); }
    finally { copy.fill(0); }
    const ms=clock()-at;
    open();
    const color=typeof reply?.text==='string'?reply.text.trim().toLowerCase():'';
    if(ms>14000||!first.some(x=>x.color===color))throw failed();
    const fresh=await preview(2);
    try{
      if(!rgb.equals(fresh)||JSON.stringify(first)!==JSON.stringify(inventory(fresh)))throw failed();
    }finally{fresh.fill(0);}
    open();
    const chosen=first.find(o=>o.color===color);
    const expected=[...first].sort((a,b)=>a.pixels-b.pixels)[rules.indexOf(rule)];
    const offset=3*(chosen.y*320+chosen.x);
    const sample=[rgb[offset],rgb[offset+1],rgb[offset+2]];
    return {rule,color,sample,verified:chosen===expected,ms:Math.round(ms),objects:first,
      provider:reply.provider,input:reply.input};
  }finally{rgb.fill(0);}
}
module.exports={pickTarget,question,rules,colors,inventory};
