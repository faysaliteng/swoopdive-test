'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compileIntent,createReflex}=require('../src/game-reflex');
const {gameStepError}=require('../src/game-program');
const {createGameView}=require('../src/game-view');
const w=180,h=140,area=[0,0,w-1,h-1];
const gold=[255,181,54],cyan=[40,209,187];
function picture(i,targets,player=[[120,122]],vertical=false,alpha=255){
  const width=vertical?h:w,height=vertical?w:h;
  const data=new Uint8ClampedArray(width*height*4);
  function paint([u,v,rx,ry],rgb,isPlayer){
    const dx=rx??(isPlayer?10:4),dy=ry??(isPlayer?3:4);
    for(let x=Math.round(u)-dx;x<=Math.round(u)+dx;x++)for(let y=Math.round(v)-dy;y<=Math.round(v)+dy;y++){
      if(x>=0&&x<w&&y>=0&&y<h)data.set([...rgb,alpha],4*(vertical?x*width+y:y*width+x));
    }
  }
  for(const p of player)paint(p,cyan,true);
  for(const o of targets)paint(o,gold,false);
  return {at:100+i*16,data,width,height};
}
function engine(mode='catch-x',byName=true){
  const x=mode.endsWith('x'),width=x?w:h,height=x?h:w;
  const ranges=byName?[]:[gold,cyan].map(color=>[0,0,width-1,height-1,...color,...color]);
  return createReflex('@motion/incoming/'+mode+(byName?'/gold/cyan':''),ranges,width,height);
}
const pair=i=>[[40,10+2*i],[160,48+6*i]];
test('incoming goals are explicit, bounded and restricted to four arrow modes',()=>{
  const base={area,mode:'catch-x',incoming:true,target:'gold',player:'cyan'};
  for(const mode of ['catch-x','catch-y','dodge-x','dodge-y']){
    const e=compileIntent({...base,mode},4000);
    assert.equal(gameStepError({action:'react',when:'program',...e}),'');
    assert.ok(e.program.includes('@motion/incoming/'+mode+'/gold/cyan'));
  }
  for(const mode of ['tap','follow','jump']) {
    assert.throws(()=>compileIntent({...base,mode}),/require catch or dodge/);
    assert.throws(()=>engine(mode),/incoming/);
  }
  for(const incoming of [0,null,'true','tap',{},['catch-x']])
    assert.throws(()=>compileIntent({...base,incoming}));
  assert.throws(()=>compileIntent({...base,player:'yellow'}));
  const one=createReflex('@motion/catch-x/gold/cyan',[],w,h);
  for(let i=0;i<6;i++)assert.equal(one.observe(picture(i,pair(i)),true,5).state,'hold');
});
test('both axes associate same-color objects by motion and choose the first arrival',()=>{
  for(const byName of [true,false])for(const vertical of [true,false]){
    const b=engine(vertical?'catch-y':'catch-x',byName);
    for(let i=0;i<6;i++){
      const frame=picture(i,pair(i),undefined,vertical);
      const before=Buffer.from(frame.data);
      const a=b.observe(frame,true,4);
      assert.ok(before.equals(Buffer.from(frame.data)));
      if(i<2)assert.equal(a.state,'hold');else{
        assert.equal(a.key,vertical?'down':'right');
        const t=b.forecast();
        assert.equal(t.incoming,2);
        assert.equal(vertical?t.y:t.x,160);
        assert.ok(t.arrivalMs>=100&&t.arrivalMs<220);
      }
    }
  }
});
test('approach time outranks proximity, and uncertain simultaneous arrivals do not steer',()=>{
  const b=engine();
  for(let i=0;i<6;i++){
    const a=b.observe(picture(i,[[57,15+8*i],[164,70+i]]),true,5);
    if(i>1)assert.equal(a.key,'left');
  }
  b.reset();
  for(let i=0;i<6;i++){
    const a=b.observe(picture(i,[[57,26+4*i],[164,26+4*i]]),true,5);
    assert.equal(a.state,'hold');
    assert.equal(b.forecast(),null);
  }
});
test('a dodging lane accounts for a neighboring hazard on either axis',()=>{
  for(const vertical of [false,true])for(const side of [-1,1]){
    const b=engine(vertical?'dodge-y':'dodge-x');
    for(let i=0;i<5;i++){
      const a=b.observe(picture(i,[[120,49+5*i],[120+side*22,47+5*i]],undefined,vertical),true,12);
      if(i>=2)assert.equal(a.key,vertical?(side>0?'up':'down'):(side>0?'left':'right'));
    }
  }
});
test('no commands on a missing player, hidden objects, clipped shapes, excess or invalid observations',()=>{
  const extra=Array.from({length:13},(_,j)=>[10+13*j,41]);
  for(const byName of [true,false])for(const [frame,locked,lead] of [
    [picture(5,[]),true,12],[picture(5,pair(5),[]),true,12],[picture(5,pair(5),[[90,122],[160,122]]),true,12],
    [picture(5,pair(5),undefined,false,0),true,12],[picture(5,pair(5)),false,12],
    [picture(5,extra),true,12],[picture(5,[[2,40]]),true,12],[picture(5,[[130,50,82,4]]),true,12],
    [picture(4,pair(4)),true,12],[picture(5,pair(5)),true,221],[picture(14,pair(5)),true,10]
  ]){
    const b=engine('catch-x',byName);
    for(let i=0;i<5;i++)b.observe(picture(i,pair(i)),true,12);
    assert.ok(b.forecast());
    assert.equal(b.observe(frame,locked,lead).state,'hold');
    assert.equal(b.forecast(),null);
    assert.notEqual(b.observe(picture(6,pair(6)),true,10).kind,'direction');
  }
});
test('a merge, disappearance, reversal and reacquisition need independent evidence',()=>{
  const b=engine();
  let i=0;
  const step=targets=>b.observe(picture(i++,targets),true,14);
  for(const t of [0,1,2,3])step([[84+t*8,20+t*4],[156-t*8,20+t*4]]);
  for(const t of [4,5,6])assert.equal(step([[84+t*8,20+t*4],[156-t*8,20+t*4]]).state,'hold');
  assert.equal(step([]).state,'hold');
  for(const t of [0,1])assert.equal(step([[165,70+t*5]]).state,'hold');
  assert.equal(step([[165,80]]).key,'right');
  assert.equal(step([[165,73]]).state,'hold');
  assert.equal(step([[165,66]]).state,'hold');
  assert.equal(step([[165,59]]).state,'hold');
});
test('gameView permits only the fresh direction in an incoming profile',async()=>{
  let t=100,i=0;
  const v=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,active:()=>true,now:()=>t,capture:async q=>{
    const f=picture(i,pair(i)),rgb=Buffer.alloc(w*h*3);
    for(let j=0,k=0;j<f.data.length;j+=4){rgb[k++]=f.data[j];rgb[k++]=f.data[j+1];rgb[k++]=f.data[j+2];}
    t=f.at;
    return {frame:++i,at:t,saw:[{...q.ask[0].part,rgb:rgb.toString('base64')}]};
  }});
  await v.gameView(...area,[],10,[],'@motion/incoming/catch-x/gold/cyan');
  assert.equal(v.valid(),false);
  await v.gameView();
  const seen=await v.gameView();
  assert.equal(seen.advice.key,'right');
  assert.equal(seen.targets[0].incoming,2);
  assert.equal(v.valid({do:'keydown',key:'right'}),true);
  assert.equal(v.valid({do:'keydown',key:'left'}),false);
  assert.equal(v.valid({do:'click',x:10,y:15}),false);
  t+=121;
  assert.equal(v.valid({do:'keydown',key:'right'}),false);
});
