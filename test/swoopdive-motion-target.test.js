'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createReflex,compileIntent}=require('../src/game-reflex');
const {createMotionTarget}=require('../src/motion-target');
const {gameStepError}=require('../src/game-program');
const w=224,h=124;
function image(index,{hidden=false,twin=false,mask=false,pan=0,stopped=false,cy=42}={}){
  const data=new Uint8ClampedArray(w*h*4);
  for(let i=0,k=0;i<w*h;i++,k+=4){
    const c=pan?12+((i%w-index*pan+2000)*43+((i/w)|0)*19)%72:19;
    data[k]=c; data[k+1]=c; data[k+2]=c; data[k+3]=255;
  }
  function subject(x,y){
    for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
      const n=4*((j+y)*w+i+x),bright=(i+j+24)%5<3;
      data[n]=bright?243:154;data[n+1]=bright?215:189;data[n+2]=bright?234:172;
      if(mask)data[n+3]=0;
    }
  }
  const x=stopped?92:20+5*index;
  if(!hidden)subject(x,cy);
  if(twin)subject(w-1-x,88);
  return {at:index*16,width:w,height:h,data};
}
function engine(){return createReflex('@motion/follow/motion',[],w,h);}
function withPlayer(f,x=168,y=110){
  for(let i=0;i<22;i++)for(let j=0;j<7;j++)
    f.data.set([28,190,242,255],4*((j+y)*w+i+x));
  return f;
}
const intent={mode:'follow',area:[0,0,w-1,h-1],target:'motion',leadMs:8};
test('one visible player can steer on fresh texture without knowing the object color',()=>{
  for(const mode of ['catch-x','catch-y','dodge-x','dodge-y','jump']){
    const compiled=compileIntent({...intent,mode,player:'cyan'});
    assert.equal(gameStepError({action:'react',when:'program',...compiled}),'');
    assert.ok(compiled.program.includes('@motion/'+mode+'/motion/cyan'));
    const eye=createReflex('@motion/'+mode+'/motion/cyan',[],w,h);
    let turns=0;
    for(let i=0;i<19;i++){
      const a=eye.observe(withPlayer(image(i)),true,4);
      if(a.state==='hold')continue;
      if(mode.startsWith('catch')){
        assert.equal(a.kind,'direction');
        assert.equal(a.key,mode==='catch-x'?'left':'up');
        turns++;
      }
    }
    if(mode.startsWith('catch'))assert.ok(turns>=10,String(turns));
    for(const f of [image(19),withPlayer(withPlayer(image(20)),20,9),withPlayer(image(21)),withPlayer(image(22))]){
      assert.equal(eye.observe(f,true,4).state,'hold');
      assert.equal(eye.forecast(),null);
    }
  }
});
test('a moving player alone cannot act as the object, including during loss or takeover',()=>{
  const eye=createReflex('@motion/catch-x/motion/cyan',[],w,h);
  for(let i=0;i<33;i++){
    const a=withPlayer(image(i,{hidden:true}),10+i*5);
    assert.equal(eye.observe(a,true,4).state,'hold');
    assert.equal(eye.forecast(),null);
  }
  eye.reset();
  const later=i=>({...withPlayer(image(i)),at:16*(33+i)});
  for(let i=0;i<15;i++)eye.observe(later(i),true,4);
  assert.ok(eye.forecast());
  for(let i=15;i<18;i++){
    assert.equal(eye.observe(later(i),i!==15,4).state,'hold');
    assert.equal(eye.forecast(),null);
  }
});
test('a catch needs two new matching observations after a gap, with the player in both',()=>{
  for(const kind of ['clear','hidden','masked','duplicate','no player','two players','leaving','delayed','takeover','crossing']){
    const eye=createReflex('@motion/catch-x/motion/cyan',[],w,h);
    for(let i=0;i<15;i++)eye.observe(withPlayer(image(i,{cy:20+i*3})),true,4);
    assert.ok(eye.forecast());
    for(let i=15;i<=17;i++){
      assert.equal(eye.observe(withPlayer(image(i,{hidden:true})),true,4).state,'hold');
      assert.equal(eye.forecast(),null);
    }
    const first=withPlayer(image(18,{cy:74}),kind==='crossing'?98:168);
    assert.equal(eye.observe(first,true,4).state,'hold');
    assert.equal(eye.forecast(),null);
    const next=image(19,{cy:kind==='leaving'?71:77,hidden:kind==='hidden',mask:kind==='masked',twin:kind==='duplicate'});
    if(kind!=='no player')withPlayer(next,kind==='crossing'?98:168);
    if(kind==='two players')withPlayer(next,19,4);
    const a=eye.observe(next,kind!=='takeover',kind==='delayed'?41:4);
    if(kind==='clear'){
      assert.equal(a.kind,'direction');
      assert.equal(a.key,'left');
      const forecast=eye.forecast();
      assert.equal(forecast.x,forecast.px);
      assert.equal(forecast.y,forecast.py);
    }else{
      assert.equal(a.state,'hold',kind);
      assert.equal(eye.forecast(),null);
    }
  }
});
test('a moving subject cannot cause clicks or control an unidentified player',()=>{
  const a=compileIntent(intent);
  assert.equal(gameStepError({action:'react',when:'program',...a}),'');
  assert.match(a.program,/@motion\/follow\/motion/);
  for(const field of [{mode:'tap'},{mode:'jump',player:'motion'},{mode:'catch-x',player:[1,2,3]},
    {mode:'catch-x',incoming:true,player:'green'},{mode:'jump'},{mode:'dodge-y',player:'blue/red'},
    {incoming:true},{tolerance:2},{player:'cyan'},{area:[0,0,22,44]},{target:'motion/blue'}])
    assert.throws(()=>compileIntent({...intent,...field}));
  for(const value of ['tap/motion','incoming/follow/motion','follow/motion/gold','jump/motion','incoming/catch-x/motion/cyan','dodge-y/motion/motion'])
    assert.throws(()=>createReflex('@motion/'+value,[],w,h));
  assert.throws(()=>createMotionTarget(1,1));
});
test('striped gray target is tracked only after motion, without editing the preview',()=>{
  const eye=engine();
  let moves=0;
  for(let n=0;n<34;n++){
    const f=image(n),copy=f.data.slice();
    const a=eye.observe(f,true,9);
    assert.deepEqual(f.data,copy);
    if(a.state==='hold'){assert.equal(eye.forecast(),null);continue;}
    moves++;
    assert.ok(n>=3);
    assert.equal(a.kind,'move');
    assert.ok(Math.hypot(a.x-(20+n*5+5*9/16),a.y-42)<3);
  }
  assert.ok(moves>=22,String(moves));
  eye.reset();assert.equal(eye.forecast(),null);
});
test('absent, static, transparent and duplicate objects never grant a move',()=>{
  for(const option of [{hidden:true},{twin:true},{mask:true},{stopped:true},{hidden:true,pan:2}]){
    const eye=engine();
    for(let i=0;i<34;i++){
      assert.equal(eye.observe(image(i,option),true,11).state,'hold',JSON.stringify({option,i}));
      assert.equal(eye.forecast(),null);
    }
  }
});
test('concealment, stale time, long gap, lost focus and a competing duplicate cancel a forecast',()=>{
  for(const problem of ['hidden','twin','same','gap','focus','mask']){
    const eye=engine();
    for(let i=0;i<19;i++)eye.observe(image(i),true,12);
    assert.ok(eye.forecast());
    for(let i=19;i<24;i++){
      const f=image(i,{[problem]:true});
      if(problem==='gap')f.at+=310;
      if(problem==='same')f.at=18*16;
      assert.equal(eye.observe(f,problem!=='focus',12).state,'hold',problem+' '+i);
      assert.equal(eye.forecast(),null);
    }
  }
});
test('the pointer can split a textured subject without becoming a target after it vanishes',()=>{
  const eye=engine();
  let pointer=null,hits=0;
  for(let i=0;i<34;i++){
    const hidden=i>=28;
    const frame=image(i,{hidden});
    if(pointer){
      const x=Math.round(pointer.x)-.5,y=Math.round(pointer.y)-.5;
      for(let j=0;j<h;j++)for(let k=0;k<w;k++){
        const d=(j-y)**2+(k-x)**2;
        if(d>=25&&d<49)frame.data.set([22,187,248,255],4*(j*w+k));
      }
    }
    const a=eye.observe(frame,true,4);
    if(hidden){
      assert.equal(a.state,'hold');assert.equal(eye.forecast(),null);
    }else if(a.kind==='move'){
      assert.ok(Math.hypot(a.x-21.25-5*i,a.y-42)<3.5);
      hits++;pointer=a;
    }
  }
  assert.ok(hits>=16,'tracked '+hits+' frames');
});

test('motion-only selection stops when a lookalike is stationary next to the moving subject',()=>{
  const eye=engine();
  for(let i=0;i<14;i++)eye.observe(image(i),true,4);
  assert.ok(eye.forecast());
  for(let i=14;i<28;i++){
    const a=image(i),copy=image(0,{twin:true});
    a.data.set(copy.data.subarray(4*w*66),4*w*66);
    assert.equal(eye.observe(a,true,4).state,'hold');
    assert.equal(eye.forecast(),null);
  }
});
test('two nearly overlapping copies can form one component but cannot inherit its authority',()=>{
  const eye=engine();
  for(let i=0;i<15;i++)eye.observe(image(i),true,4);
  assert.ok(eye.forecast());
  for(let i=15;i<20;i++){
    const a=image(i),x=20+5*i;
    const shifted=a.data.slice();
    for(let y=36;y<=48;y++){
      const left=4*(y*w+x-6);
      a.data.set(shifted.subarray(left,left+13*4),left+(2+2*w)*4);
    }
    assert.equal(eye.observe(a,true,4).state,'hold',String(i));
    assert.equal(eye.forecast(),null);
  }
  for(let i=20;i<28;i++)eye.observe(image(i),true,4);
  assert.ok(eye.forecast());
});
