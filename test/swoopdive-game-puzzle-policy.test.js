'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {createGameView}=require('../src/game-view');
const {factoryFor}=require('../src/game-puzzle-policy');
const catalog=require('../practice/game-bench/catalog-r6.json');

// Detector fixtures only. Rectangular swatches, no game engine, controls or capture.
function rect(f,x,y,w,h,rgb){
  for(let j=Math.floor(y);j<Math.floor(y)+h;j++)for(let i=Math.floor(x);i<Math.floor(x)+w;i++){
    const k=4*(j*f.width+i);
    f.data.set(rgb,k);f.data[k+3]=255;
  }
  return f;
}
function patch(f,x,y,r,rgb){return rect(f,x-r,y-r,2*r+1,2*r+1,rgb);}
function frame(c){
  return rect({at:0,width:300,height:160,data:new Uint8ClampedArray(4*300*160)},0,0,300,160,c);
}
function twice(f){
  const g={width:600,height:320,at:f.at,data:new Uint8ClampedArray(4*600*320)};
  for(let y=0;y<320;y++)for(let x=0;x<600;x++){
    const p=4*((y>>1)*300+(x>>1));
    g.data.set(f.data.subarray(p,p+4),4*(y*600+x));
  }
  return g;
}
function held(a){
  assert.equal(a.state,'hold');
  for(const k of ['kind','keys','x','y','x2','y2'])assert.equal(a[k],undefined);
}
function action(a,kind,x,y){
  assert.equal(a.state,'suggest');assert.equal(a.kind,kind);assert.equal(a.tentative,true);
  assert.ok(a.ms>0&&a.rest>0);
  if(kind==='keys'){
    assert.equal(a.keys.length,1);assert.match(a.keys[0],/^(left|right|up|down|space)$/);
    assert.deepEqual([a.x,a.y],[undefined,undefined]);
  }else{
    assert.deepEqual(a.keys,[]);
    if(x!=null)assert.deepEqual([a.x,a.y],[x,y]);
  }
}
function numbers(){
  const f=frame([120,86,56]);
  for(let i=0;i<16;i++){
    const x=93.75+37.5*(i%4),y=23.75+37.5*(i>>2);
    const tile=[225,235,246];
    patch(f,x,y,16,[81,53,32]);
    if(i===1||i===2){
      patch(f,x-10,y-9,2,tile);
      patch(f,x+10,y+10,2,tile.map(v=>.79*v));
    }
  }
  return f;
}
const titles=['Block Drop','Gem Match','Box Pusher','Five in a Row','Free Cell Seven','Pair Link',
  'Car Escape','Number Merge','Tactics'];
test('Only the nine exact practice profiles get board advisers',()=>{
  for(const title of [...catalog.map(t=>t.name),'Four in a Row','__proto__','constructor','number merge','',null]){
    if(titles.includes(title))assert.equal(typeof factoryFor(title),'function');
    else assert.equal(factoryFor(title),null);
  }
  assert.deepEqual(catalog.filter(t=>factoryFor(t.name)).map(t=>t.name),titles);
});
test('Board advisers refuse unrelated, noisy, stale, masked, malformed and unlocked crops',()=>{
  let seed=153;
  const noise=frame([70,120,100]);
  for(let i=0;i<noise.data.length;i++)if(i%4!==3){
    seed=Math.imul(seed,1664525)+1013904223|0;
    noise.data[i]=seed>>>24;
  }
  for(const title of titles){
    const decide=createAdviser(title);
    let at=0;
    for(const f of [noise,frame([201,160,103]),frame([50,119,63]),frame([15,31,76])]){
      for(let j=0;j<3;j++)held(decide({...f,at:at+=90}));
      held(decide({...f,at}));held(decide({...f,at:at-1}));
      held(decide({...f,at:NaN}));held(decide({...f,width:160,height:300}));
      held(decide({...f,data:f.data.slice(1)}));
    }
    const f=numbers();
    held(decide(f,false));held(decide({...f,at:10},1));
    f.data[3]=0;held(decide({...f,at:20}));
  }
});
test('Number Merge waits for a changed layout and reads both tile corners',()=>{
  const decide=createAdviser('Number Merge'),f=numbers();
  const a=decide(f);
  action(a,'keys');assert.notEqual(a.keys[0],'space');
  held(decide({...f,at:75}));
  patch(f,141.25,33.75,2,[225,235,246]);
  held(createAdviser('Number Merge')(f));
  const mask=numbers();mask.data[3]=254;
  held(createAdviser('Number Merge')(mask));
});
function stones(black=[],white=[],grid=true){
  const f=frame([200,155,100]);
  patch(f,40,50,6,[45,50,66]);patch(f,260,50,6,[211,208,203]);
  for(let i=0;i<169;i++){
    const x=79.5+11.75*(i%13),y=9.5+11.75*Math.floor(i/13);
    if(grid)patch(f,x,y+6,0,[102,72,48]);
    if(black.includes(i))patch(f,x,y,4,[40,45,59]);
    if(white.includes(i))patch(f,x,y,4,[225,215,205]);
  }
  return f;
}
test('Five in a Row recognizes an immediate finish and a mandatory block, and refuses the wrong turn',()=>{
  const name='Five in a Row',line=[78,79,80,81],spare=[1,3,5,7];
  action(createAdviser(name)(stones()),'click',150,80);
  for(const f of [stones(line,spare),stones(spare,line)]){
    const decide=createAdviser(name);
    held(decide(f,false));held(decide(f));
    action(decide({...f,at:90}),'click',126.5,80);
    held(decide({...f,at:180}));
  }
  for(const f of [stones([1]),stones([...line,82],[...spare,9]),stones([],[],false),
    patch(stones(),260,50,6,[38,44,55])])held(createAdviser(name)(f));
});
function jewels(){
  const f=frame([22,24,52]),palette=[[249,207,96],[249,163,96],[249,108,128],[189,132,250],[105,169,250],[96,211,157]];
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){
    const id=y===0&&x<3?[1,1,3][x]:y===1&&x===2?1:(x+2*y)%6;
    patch(f,83.5+19*x,13.5+19*y,3,palette[id]);
  }
  return f;
}
function ring(f,x,y){
  for(const u of [-7,7])for(const v of [-7,7])patch(f,x+u,y+v,1,[128,128,102]);
  return f;
}
test('Gem Match requires a stable grid and a confirmed selection before the second click',()=>{
  for(const fault of ['none','wrong','mask','gap','changed']){
    const decide=createAdviser('Gem Match'),f=jewels();
    held(decide(f));
    const a=decide({...f,at:100});
    action(a,'click');held(decide({...f,at:135}));
    if(fault==='mask'){const cut=jewels();cut.data[3]=0;held(decide({...cut,at:160}));}
    ring(f,fault==='wrong'?216.5:a.x,fault==='wrong'?146.5:a.y);
    if(fault==='changed')patch(f,216.5,146.5,3,[105,169,250]);
    const b=decide({...f,at:fault==='gap'?400:200});
    if(fault==='none'){
      action(b,'click');assert.equal(Math.abs(a.x-b.x)+Math.abs(a.y-b.y),19);
      held(decide({...f,at:300}));
    }else held(b);
  }
});
function warehouse(){
  const f=frame([39,50,59]);
  for(let i=0;i<72;i++){
    const wall=i<9||i>=63||i%9===0||i%9===8;
    const c=wall?[77,82,96]:i===19?[112,140,205]:[20,38,47].includes(i)?[159,106,58]:
      [21,39,48].includes(i)?[201,102,84]:[122,120,119];
    patch(f,72+19.5*(i%9),11.75+19.5*Math.floor(i/9),5,c);
  }
  return f;
}
test('Box Pusher requires one worker, a sealed perimeter and complete targets',()=>{
  const name='Box Pusher',decide=createAdviser(name),f=warehouse();
  const a=decide(f);action(a,'keys');assert.deepEqual(a.keys,['right']);
  held(decide({...f,at:80}));
  for(const [x,y] of [[72,11.75],[91.5,50.75],[130.5,50.75]]){
    held(createAdviser(name)(patch(warehouse(),x,y,5,[122,120,119])));
  }
});
function parking(){
  const f=frame([65,70,82]);
  rect(f,73,8,1,68,[224,176,20]);
  for(const x of [241,252,264])patch(f,x,67,2,[240,200,62]);
  patch(f,101,67,2,[221,33,45]);
  return patch(f,101,18,2,[34,169,179]);
}
test('Car Escape verifies the exit and rescales both drag endpoints once',()=>{
  const name='Car Escape';
  for(const scale of [1,2]){
    const decide=createAdviser(name),f=scale===1?parking():twice(parking());
    const a=decide(f);
    action(a,'drag',113.5*scale,67.75*scale);
    assert.deepEqual([a.x2,a.y2],[241*scale,67.75*scale]);
    held(decide({...f,at:125}));
  }
  held(createAdviser(name)(patch(parking(),241,67,2,[65,70,82])));
  held(createAdviser(name)(patch(parking(),89,30,2,[25,150,180])));
});
function falling(){
  const f=frame([7,10,31]);
  for(const x of [92,207])rect(f,x,8,1,148,[74,98,203]);
  patch(f,232,41,3,[230,85,101]);
  return patch(f,144.5,8.5,3,[213,70,90]);
}
test('Block Drop refuses mixed or disconnected shapes and requires a preview',()=>{
  const name='Block Drop',decide=createAdviser(name),f=falling();
  action(decide(f),'keys');held(decide({...f,at:85}));
  held(createAdviser(name)(patch(falling(),232,41,3,[7,10,31])));
  held(createAdviser(name)(patch(falling(),100.5,8.5,3,[213,70,90])));
  held(createAdviser(name)(patch(falling(),155.5,8.5,3,[21,181,125])));
});
function tiles(selected=-1){
  const f=frame([40,128,95]);
  for(let i=0;i<2;i++){
    const x=42.75+19.5*i;
    patch(f,x,21.5,7,selected===i?[240,180,55]:[225,218,206]);
    patch(f,x,21.5,2,[239,60,74]);
  }
  return f;
}
test('Pair Link will not finish a pair after a different highlight, changed symbol or a mask',()=>{
  for(const fault of ['none','wrong','mask','changed']){
    const decide=createAdviser('Pair Link');
    action(decide(tiles()),'click',42.75,21.5);
    held(decide({...tiles(),at:95}));
    if(fault==='mask'){const cut=tiles();cut.data[3]=0;held(decide({...cut,at:145}));}
    const f=tiles(fault==='wrong'?1:0);
    if(fault==='changed')patch(f,42.75,21.5,2,[17,154,168]);
    const a=decide({...f,at:190});
    if(fault==='none')action(a,'click',62.25,21.5);
    else held(a);
  }
  held(createAdviser('Pair Link')(tiles(0)));
  held(createAdviser('Pair Link')(patch(tiles(),62.25,21.5,2,[17,154,168])));
});
function grass(){
  const f=frame([66,120,60]);
  for(const x of [126,173])patch(f,x,150,3,[246,181,47]);
  for(const x of [92,115])patch(f,x,13,4,[67,85,112]);
  patch(f,15,5,2,[50,99,214]);patch(f,268,5,2,[225,42,38]);
  return f;
}
test('Tactics needs a team, enemy, board markings and a confirmed selection',()=>{
  const name='Tactics',decide=createAdviser(name),f=grass();
  action(decide(f),'click',23,13);
  held(decide({...f,at:100}));
  rect(f,15,18,4,4,[233,240,244]);
  held(createAdviser(name)(f));
  patch(f,46,13,4,[60,164,168]);
  action(decide({...f,at:200}),'click',46,13);
  held(createAdviser(name)(patch(grass(),268,5,3,[66,120,60])));
  held(createAdviser(name)(patch(grass(),92,13,4,[66,120,60])));
  held(createAdviser(name)(patch(grass(),126,150,4,[66,120,60])));
});
test('Free Cell Seven never infers a deal from a partial label or a rescaled crop',()=>{
  const name='Free Cell Seven',decide=createAdviser(name),f=frame([18,124,71]);
  rect(f,42,46,24,24,[229,158,45]);rect(f,43,47,22,22,[244,243,235]);
  rect(f,45,48,3,5,[54,60,75]);
  for(let at=0;at<500;at+=100)held(decide({...f,at}));
  held(createAdviser(name)(twice(f)));
});
test('Puzzle advice stays subject to the live view focus, freshness and endpoint checks',async()=>{
  const f=parking(),data=Buffer.alloc(300*160*3);
  for(let i=0,k=0;i<f.data.length;i+=4){
    data[k++]=f.data[i];data[k++]=f.data[i+1];data[k++]=f.data[i+2];
  }
  const rgb=data.toString('base64');
  let at=100,age=0,n=0,active=true;
  const v=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,now:()=>at,active:()=>active,
    capture:async q=>({frame:++n,at:at-age,saw:[{...q.ask[0].part,rgb}]})});
  const select=()=>v.gameView(10,20,309,179,[],40,[],'Car Escape');
  const {advice:a}=await select();
  action(a,'drag',123.5,87.75);assert.deepEqual([a.x2,a.y2],[251,87.75]);
  assert.ok(v.valid(a)&&v.valid({x:a.x2,y:a.y2}));
  assert.equal(v.valid({x:310,y:75}),false);
  at+=121;assert.equal(v.valid(a),false);
  const b=await select();active=false;assert.equal(v.valid(b.advice),false);
  active=true;at+=250;age=121;
  await assert.rejects(select,/Stale game frame/);
  assert.equal(v.valid(),false);
  v.clear();
});
