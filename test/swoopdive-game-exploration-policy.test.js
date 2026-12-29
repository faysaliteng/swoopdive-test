'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {createGameView}=require('../src/game-view');
const {factoryFor}=require('../src/game-exploration-policy');
const catalog=require('../practice/game-bench/catalog-r6.json');

// Detector swatches only. These unit tests contain no game engine, artwork,
// network connection, desktop access or input dispatch.
const names=['Dark Maze','Dungeon Crawl','Trade Route','100-Piece Jigsaw'];
function rect(f,x,y,w,h,rgb){
  for(let j=Math.floor(y);j<Math.floor(y)+h;j++)for(let i=Math.floor(x);i<Math.floor(x)+w;i++){
    const k=4*(j*f.width+i);
    f.data.set(rgb,k);f.data[k+3]=255;
  }
  return f;
}
function patch(f,x,y,r,c){return rect(f,x-r,y-r,2*r+1,2*r+1,c);}
function image(c){return rect({at:0,width:300,height:160,data:new Uint8ClampedArray(4*300*160)},0,0,300,160,c);}
function wait(a){
  assert.equal(a.state,'hold');
  for(const name of ['kind','x','y','x2','y2','keys'])assert.equal(a[name],undefined);
}
function action(a,kind){
  assert.equal(a.state,'suggest');assert.equal(a.kind,kind);assert.equal(a.tentative,true);
  assert.ok(a.ms>0&&a.rest>0);
  if(kind==='keys'){
    assert.equal(a.keys.length,1);assert.match(a.keys[0],/^(left|right|up|down)$/);
  }else{
    assert.deepEqual(a.keys,[]);
    const check=(x,y)=>assert.ok(x>=0&&x<300&&y>=0&&y<160);
    check(a.x,a.y);
    if(kind==='drag')check(a.x2,a.y2);
  }
  return a;
}
test('Only the four named local exploration advisers are registered',()=>{
  assert.deepEqual(catalog.filter(t=>factoryFor(t.name)).map(t=>t.name),names);
  for(const name of ['dark maze','Dungeon','Jigsaw','__proto__','constructor',null])assert.equal(factoryFor(name),null);
});
test('Exploration advisers reject unrelated, malformed, masked or unlocked observations',()=>{
  const noise=image([55,61,73]);
  let seed=23;
  for(let i=0;i<noise.data.length;i++)if(i%4!==3){
    seed=Math.imul(seed,1664525)+1013904223|0;noise.data[i]=seed>>>24;
  }
  for(const name of names){
    const select=createAdviser(name);
    let at=0;
    for(const f of [noise,image([5,6,14]),image([25,89,75]),image([110,112,118]),image([180,165,146])]){
      for(let j=0;j<3;j++)wait(select({...f,at:at+=90}));
      wait(select({...f,at}));wait(select({...f,at:at-1}));
      wait(select({...f,width:160,height:300}));wait(select({...f,at:Infinity}));
      wait(select({...f,data:f.data.slice(1)}));
    }
    const f=sample(name);
    wait(select({...f,at:10},false));wait(select({...f,at:20},1));
    f.data[3]=0;wait(select({...f,at:30}));
  }
});
function torch(f,col,row){
  const x=7.5+14.25*col,y=8.75+14.25*row;
  patch(f,x,y+1,1,[46,97,190]);patch(f,x+5,y-4,1,[210,159,61]);
  return f;
}
function maze(col=5){
  const f=image([7,6,13]),x=7.5+14.25*col,y=65.75;
  for(const [u,v] of [[x-14.25,y],[x+14.25,y],[x,y-14.25],[x,y+14.25]])patch(f,u,v,6,[66,65,69]);
  patch(f,x+14.25,y,6,[120,110,96]);
  patch(f,x+14.25,y,2,col===5?[95,173,186]:[75,157,86]);
  if(col!==5)patch(f,x-14.25,y,6,[121,109,91]);
  return torch(f,col,4);
}
test('Dark Maze requires the torch and every neighbor, and confirms one visible step before continuing',()=>{
  const decide=createAdviser(names[0]);
  const a=action(decide(maze()),'keys');
  assert.deepEqual(a.keys,['right']);
  wait(decide({...maze(),at:85}));
  assert.deepEqual(action(decide({...maze(6),at:170}),'keys').keys,['right']);
  wait(decide({...maze(4),at:250}));
  wait(createAdviser(names[0])(torch(maze(),12,6)));
  wait(createAdviser(names[0])(patch(maze(),93,65,6,[7,6,13])));
  wait(createAdviser(names[0])(patch(maze(),84,61,2,[7,6,13])));
  wait(createAdviser(names[0])(maze(19)));
});
function room({sword=false,enemy=false,locked=false}={}){
  const f=image([121,119,116]),point=(x,y)=>[10.5+15.5*x,10.25+15.5*y];
  for(let i=0;i<190;i++){
    const x=i%19,y=Math.floor(i/19);
    if(x===0||x===18||y===0||y===9||y===1&&x<12){
      const [u,v]=point(x,y);
      patch(f,u,v,5,[68,73,92]);patch(f,u,v+6,1,[19,22,32]);
    }
  }
  const [x,y]=point(8,5);
  patch(f,x,y,6,[63,72,86]);patch(f,x-3,y-5,0,[124,143,168]);patch(f,x-3,y+5,0,[25,31,56]);
  if(locked)patch(f,x+3,y+4,1,[187,151,38]);
  else patch(f,...point(6,5),3,[222,179,73]);
  patch(f,...point(4,5),3,[53,102,211]);
  if(sword)patch(f,...point(4,3),3,[148,169,187]);
  if(enemy)patch(f,...point(3,5),3,[95,193,101]);
  return f;
}
test('Dungeon Crawl prefers equipment, attacks adjacent enemies and respects a closed staircase',()=>{
  for(const [options,dir] of [[{},'right'],[{sword:true},'up'],[{sword:true,enemy:true},'left']]){
    const decide=createAdviser(names[1]),f=room(options);
    assert.deepEqual(action(decide(f),'keys').keys,[dir]);
    wait(decide(f));wait(decide({...f,at:85},false));
    if(!options.enemy)wait(decide({...f,at:170}));
  }
  wait(createAdviser(names[1])(room({locked:true})));
  wait(createAdviser(names[1])(patch(room(),10.5,10.25,6,[121,119,116])));
  wait(createAdviser(names[1])(patch(room(),134.5,87.75,7,[121,119,116])));
  wait(createAdviser(names[1])(patch(room(),103.5,56.75,3,[53,102,211])));
});
function market(city=0,cargo=-1){
  const f=image([207,195,187]);
  rect(f,0,0,300,19,[93,55,37]);patch(f,11,57,3,[75,133,81]);patch(f,11,126,3,[162,81,49]);
  for(let i=0;i<5;i++){
    const x=56+28*i;
    patch(f,x-11,27,2,i===city?[221,91,72]:[244,244,246]);
    const ink=[82,64,58];
    for(const k of i===0?[-3,2]:i===city?[-6,0,5]:[-5,0,4])rect(f,x+k,122,2,7,ink);
  }
  for(let j=0;j<4;j++){
    patch(f,233,61+23*j,2,[28,134,74]);
    if(j===cargo)patch(f,280,61+23*j,2,[32,81,182]);
  }
  return f;
}
test('Trade Route requires a confirmed purchase, matching destination and sale controls',()=>{
  const decide=createAdviser(names[2]);
  const buy=action(decide(market()),'click');
  assert.deepEqual([buy.x,buy.y],[233,126]);
  wait(decide({...market(),at:80}));
  const trip=action(decide({...market(0,3),at:160}),'click');
  assert.deepEqual([trip.x,trip.y],[84.5,33.5]);
  wait(decide({...market(2,3),at:240}));
  const sell=action(decide({...market(1,3),at:320}),'click');
  assert.deepEqual([sell.x,sell.y],[280,126]);
  wait(decide({...market(1,3),at:400}));
  const back=action(decide({...market(1),at:480}),'click');
  assert.equal(back.x,56.5);
});
test('Trade Route refuses pre-existing cargo, another purchase, conflicting city badges and malformed prices',()=>{
  for(const f of [market(0,3),market(0,1),patch(market(),73,27,2,[221,91,72]),
    patch(market(),56,125,8,[207,195,187]),patch(market(),233,130,2,[205,192,185])]){
    wait(createAdviser(names[2])(f));
  }
  const interrupted=createAdviser(names[2]);
  action(interrupted(market()),'click');
  wait(interrupted({...market(1,3),at:90}));
  const cut=market(0,3);cut.data[3]=0;wait(interrupted({...cut,at:180}));
  wait(interrupted({...market(0,3),at:270}));
});
const felt=[23,93,76];
function tray(total=100,uniform=false){
  const f=image(felt);
  for(const x of [90,209])rect(f,x-1,24,3,111,[162,119,72]);
  const spots=[];
  for(let y=12.5;y<150;y+=15)for(let x=15;x<=285;x+=15){
    if(x<=75||x>=225||y<13||y>147)spots.push([x,y]);
  }
  for(let i=0;i<100;i++){
    const base=uniform?0:i;
    const c=[48+42*(base%5),43+42*(Math.floor(base/5)%5),50+52*Math.floor(base/25)];
    if(i<total)patch(f,...spots[i],5,c);
    const target=[98.25+11.5*(i%10),28.25+11.5*Math.floor(i/10)];
    patch(f,...target,5,c.map((u,k)=>Math.round(u*.4+(k===2?146:153))));
  }
  return f;
}
function sample(name){return [maze,room,market,tray][names.indexOf(name)]();}
test('Jigsaw uses a complete, distinct set of visible pieces and waits for a verified change',()=>{
  const decide=createAdviser(names[3]),f=tray();
  const a=action(decide(f),'drag');
  assert.ok(a.x<=75||a.x>=225||a.y<13||a.y>147);
  assert.ok(a.x2>92&&a.x2<208&&a.y2>22&&a.y2<138);
  wait(decide({...f,at:120}));
  patch(f,a.x,a.y,5,felt);
  wait(decide({...f,at:240}));
  f.data[3]=0;wait(decide({...f,at:360}));
  f.data[3]=255;wait(decide({...f,at:480}));
  for(const bad of [tray(99),tray(100,true),rect(tray(),88,24,4,112,felt)])wait(createAdviser(names[3])(bad));
});
test('Jigsaw holds on a changed attempted fit and does not drag another piece into an occupied space',()=>{
  const select=createAdviser(names[3]),f=tray();
  const a=action(select(f),'drag');
  patch(f,a.x,a.y,5,felt);
  patch(f,a.x2,a.y2,5,[246,56,48]);
  const back=action(select({...f,at:120}),'drag');
  assert.deepEqual([back.x2,back.y2],[a.x,a.y]);
  patch(f,a.x2,a.y2,4,[56,189,49]);
  wait(select({...f,at:240}));
});
test('The game view still refuses stale frames, canceled permission and invalid endpoints',async()=>{
  const f=market(),packed=Buffer.alloc(f.width*f.height*3);
  for(let i=0,k=0;i<f.data.length;i+=4){
    packed[k++]=f.data[i];packed[k++]=f.data[i+1];packed[k++]=f.data[i+2];
  }
  let at=100,age=0,n=0,active=true;
  const rgb=packed.toString('base64');
  const view=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,now:()=>at,active:()=>active,
    capture:async q=>({frame:++n,at:at-age,saw:[{...q.ask[0].part,rgb}]})});
  const select=()=>view.gameView(10,20,309,179,[],40,[],names[2]);
  const a=action((await select()).advice,'click');
  assert.deepEqual([a.x,a.y],[243,146]);
  assert.ok(view.valid(a));assert.equal(view.valid({x:310,y:146}),false);
  at+=121;assert.equal(view.valid(a),false);
  const b=await select();active=false;assert.equal(view.valid(b.advice),false);
  active=true;at+=250;age=121;
  await assert.rejects(select,/Stale game frame/);
  assert.equal(view.valid(),false);view.clear();
});
function encounter({player=3,token=6,enemy=7,change=false,stairs=true}={}){
  const f=room({locked:true});
  const tile=(x,y,r,c)=>patch(f,10.5+15.5*x,10.25+15.5*y,r,c);
  tile(4,5,4,[121,119,116]);
  if(!stairs)tile(8,5,7,[121,119,116]);
  if(change)tile(12,5,5,[61,72,86]);
  if(token>=0)tile(token,5,3,[222,179,73]);
  if(enemy>=0)tile(enemy,5,3,[95,193,101]);
  tile(player,5,3,[53,102,211]);
  return f;
}
test('Dungeon Crawl can approach a visible foe that just covered the key',()=>{
  const select=createAdviser(names[1]);
  assert.deepEqual(action(select(encounter()),'keys').keys,['right']);
  const hidden=encounter({player:4,enemy:6});
  wait(createAdviser(names[1])(hidden));
  assert.deepEqual(action(select({...hidden,at:83}),'keys').keys,['right']);
  wait(select({...hidden,at:166}));
});
test('Dungeon Crawl refuses to infer hidden keys from stale, masked or unrelated observations',()=>{
  const hidden=encounter({player:4,enemy:6});
  for(const [prior,current,age] of [
    [encounter(),hidden,150],
    [encounter({enemy:11}),hidden,85],
    [encounter(),encounter({player:4,token:-1,enemy:7}),85],
    [encounter(),encounter({player:4,enemy:6,change:true}),85],
    [encounter(),encounter({player:2,enemy:6}),85]
  ]){
    const select=createAdviser(names[1]);
    action(select(prior),'keys');wait(select({...current,at:age}));
  }
  for(const masked of [true,false]){
    const select=createAdviser(names[1]);
    action(select(encounter()),'keys');
    const f=encounter();if(masked)f.data[3]=0;
    wait(select({...f,at:40},masked));wait(select({...hidden,at:83}));
  }
});
test('Dungeon Crawl needs the same player step and a visible monster before inferring a covered stair',()=>{
  const select=createAdviser(names[1]);
  const prior=encounter({player:3,enemy:9}),after=encounter({player:4,enemy:8,stairs:false});
  wait(createAdviser(names[1])(after));
  action(select(prior),'keys');
  assert.deepEqual(action(select({...after,at:83}),'keys').keys,['right']);
  wait(select({...after,at:166}));
  for(const f of [encounter({player:4,stairs:false,enemy:10}),encounter({player:4,stairs:false,enemy:8,change:true})]){
    const pick=createAdviser(names[1]);
    action(pick(prior),'keys');wait(pick({...f,at:83}));
  }
});
test('A continued stair occlusion permits only combat with the directly visible blocker',()=>{
  const select=createAdviser(names[1]);
  const prior=encounter({player:5,enemy:9,token:7});
  action(select(prior),'keys');
  const first=encounter({player:6,enemy:8,token:7,stairs:false});
  assert.deepEqual(action(select({...first,at:83}),'keys').keys,['right']);
  const close=encounter({player:7,enemy:8,token:-1,stairs:false});
  assert.deepEqual(action(select({...close,at:166}),'keys').keys,['right']);
  wait(select({...close,at:300}));
});
test('A sword needs a visible blade and hilt in low-contrast frames',()=>{
  const f=room();
  const x=10.5+15.5*4,y=10.25+15.5*3;
  patch(f,x,y,2,[165,171,166]);patch(f,x+3,y-3,1,[155,172,191]);
  assert.deepEqual(action(createAdviser(names[1])(f),'keys').keys,['right']);
  patch(f,x-3,y+3,1,[154,107,48]);
  assert.deepEqual(action(createAdviser(names[1])(f),'keys').keys,['up']);
});
test('An unreachable sword cannot suppress a visible key or open locked stairs',()=>{
  for(const token of [6,-1]){
    const f=encounter({player:4,token,enemy:-1});
    patch(f,10.5+15.5*4,10.25+15.5*3,3,[148,169,187]);
    for(const [x,y] of [[4,2],[4,4],[3,3],[5,3]])patch(f,10.5+15.5*x,10.25+15.5*y,5,[61,72,86]);
    const q=createAdviser(names[1])(f);
    if(token>=0)assert.deepEqual(action(q,'keys').keys,['right']);
    else wait(q);
  }
});
test('Even a changing foe bar cannot extend a hidden stair observation indefinitely',()=>{
  const pick=createAdviser(names[1]);
  action(pick(encounter({player:5,enemy:9,token:7})),'keys');
  action(pick({...encounter({player:6,enemy:8,token:7,stairs:false}),at:100}),'keys');
  for(const at of [200,300,400,500]){
    const f=encounter({player:7,enemy:8,token:-1,stairs:false});
    rect(f,130,80,at/100,1,[209,90,58]);
    const q=pick({...f,at});
    if(at<=480)action(q,'keys');
    else wait(q);
  }
});
function crossing(col,{change=false}={}){
  const f=room();
  const tile=(x,y,r,c)=>patch(f,10.5+15.5*x,10.25+15.5*y,r,c);
  for(const x of [4,6])tile(x,5,4,[121,119,116]);
  for(const y of [2,3])tile(8,y,5,[61,72,86]);
  if(change)tile(14,6,5,[61,72,86]);
  tile(col,2,3,[53,102,211]);
  tile(col,4,3,[95,193,101]);
  return f;
}
test('Dungeon Crawl leaves a repeated two-square route when a foe mirrors the runner',()=>{
  const pick=createAdviser(names[1]);
  const moves=[7,6,7,6].map((x,i)=>action(pick({...crossing(x),at:i*83}),'keys').keys[0]);
  assert.deepEqual(moves,['left','right','left','down']);
});
test('Dungeon Crawl forgets a reversal when the visible route or authorization changes',()=>{
  for(const condition of ['stale','room','mask','unlock']){
    const pick=createAdviser(names[1]);
    for(const [i,x] of [7,6,7].entries())action(pick({...crossing(x),at:i*83}),'keys');
    if(condition==='mask'||condition==='unlock'){
      const f=crossing(6);if(condition==='mask')f.data[3]=0;
      wait(pick({...f,at:205},condition==='mask'));
    }
    const f=crossing(6,{change:condition==='room'});
    assert.deepEqual(action(pick({...f,at:condition==='stale'?310:249}),'keys').keys,['right']);
  }
});
function retreat({player=3,foe=-1,extra=true,change=false}={}){
  const f=encounter({player,token:5,enemy:foe,change});
  patch(f,10.5+15.5*3,10.25+15.5*4,3,[192,84,103]);
  if(extra)patch(f,10.5+15.5*12,10.25+15.5*6,3,[95,193,101]);
  return f;
}
test('After a visible room reset and another fight, a closer potion can precede the key',()=>{
  const pick=createAdviser(names[1]);
  assert.deepEqual(action(pick(retreat({player:7,foe:6,extra:false})),'keys').keys,['left']);
  assert.deepEqual(action(pick({...retreat({foe:4}),at:83}),'keys').keys,['right']);
  assert.deepEqual(action(pick({...retreat(),at:166}),'keys').keys,['up']);
});
test('A potion detour requires recent combat, repopulation and a matching visible room',()=>{
  for(const condition of ['stale','no attack','no return','room','unlock']){
    const pick=createAdviser(names[1]);
    const f=retreat({player:7,foe:condition==='no attack'?-1:6,
      extra:condition==='no return',change:condition==='room'});
    action(pick(f),'keys');
    if(condition==='unlock')wait(pick({...f,at:42},false));
    const at=condition==='stale'?150:83;
    action(pick({...retreat({foe:4}),at}),'keys');
    assert.deepEqual(action(pick({...retreat(),at:at+83}),'keys').keys,['right']);
  }
});
test('A visible potion pickup restores ordinary key routing, even with another nearby potion',()=>{
  const pick=createAdviser(names[1]);
  action(pick(retreat({player:7,foe:6,extra:false})),'keys');
  action(pick({...retreat({foe:4}),at:83}),'keys');
  action(pick({...retreat(),at:166}),'keys');
  const f=retreat();
  patch(f,10.5+15.5*3,10.25+15.5*5,4,[121,119,116]);
  patch(f,10.5+15.5*3,10.25+15.5*4,3,[53,102,211]);
  patch(f,10.5+15.5*3,10.25+15.5*3,3,[192,84,103]);
  const next=action(pick({...f,at:249}),'keys');
  assert.ok(['right','down'].includes(next.keys[0]));
});
