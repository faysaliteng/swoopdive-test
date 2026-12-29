'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {factoryFor}=require('../src/game-forklift-policy');

// Generated geometry only, with no imported game assets or device input.
function paint(f,x,y,w,h,r,g,b){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
    const k=4*(300*j+i);
    f.data[k]=r;f.data[k+1]=g;f.data[k+2]=b;f.data[k+3]=255;
  }
  return f;
}
function frame(){return paint({at:0,width:300,height:160,data:new Uint8ClampedArray(300*160*4)},0,0,300,160,20,24,44);}
function held(a){
  assert.equal(a.state,'hold');assert.equal(a.kind,undefined);assert.equal(a.keys,undefined);
}
function command(a,kind,names=[]){
  assert.equal(a.state,'suggest');assert.equal(a.tentative,true);
  assert.equal(a.kind,kind);assert.ok(a.ms>=25&&a.ms+a.rest<=200);
  assert.deepEqual(a.keys,names);
  assert.equal(a.x,undefined);assert.equal(a.y,undefined);
}

function resize(f,at){
  const width=600,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(Math.floor(y/2)*300+Math.floor(x/2));
    data.set(f.data.subarray(i,i+4),4*(width*y+x));
  }
  return {at,width,height,data};
}

const colours=[[215,66,43],[52,180,99],[58,120,212],[232,195,58]];
const pads=[[253,118,91],[113,234,171],[114,169,241],[241,221,122]];
function outline(f,x,y,c){
  paint(f,x-9,y-9,19,2,...pads[c]);paint(f,x-9,y+8,19,2,...pads[c]);
  paint(f,x-9,y-7,2,15,...pads[c]);paint(f,x+8,y-7,2,15,...pads[c]);
}
// A synthetic neutral texture, four rectangles, a dark cab and two bands of gold.
// The laboratory inset translates over the same texture through the approach.
function warehouse(at=0,z=0,mode='clear',offset=0,heading=0){
  const f=paint(frame(),0,0,300,160,151,168,181);
  f.at=at;
  for(let y=95;y<=155;y++)for(let x=4;x<=64;x++){
    const c=Math.cos(heading),s=Math.sin(heading);
    const u=offset+c*(x-34)+s*(136-y),v=z+c*(136-y)-s*(x-34);
    const value=mode==='flat'?193:Math.round(192+5*Math.sin(.71*u+.13*v)+5*Math.cos(.49*v-.21*u)+3*Math.sin(.37*u-.62*v));
    paint(f,x,y,1,1,value,value+1,value+3);
  }
  paint(f,30,129,9,14,24,28,40);paint(f,30,131,9,2,234,178,42);
  paint(f,135,72,30,55,26,29,39);paint(f,135,107,30,8,232,174,56);
  paint(f,104,57,14,14,...colours[0]);paint(f,181,57,15,14,...colours[1]);
  paint(f,86,27,12,12,...colours[2]);paint(f,202,27,12,12,...colours[3]);
  if(z<=-26&&mode!=='approach'){
    const y=136+31+z;
    outline(f,15,y,0);
    outline(f,53,y,mode==='same'?0:1);
    if(mode!=='crop')paint(f,287,100,6,12,...pads[2]);
    if(mode==='conflict')paint(f,280,100,6,12,...pads[3]);
  }
  return f;
}
function pair(first,next=first){
  const decide=createAdviser('Forklift');
  held(decide(first));return decide({...next,at:100});
}
function survey(mode='clear',decide=createAdviser('Forklift')){
  held(decide(warehouse()));command(decide(warehouse(100)),'keys',['down']);
  for(let i=1;i<=18;i++){
    const a=decide(warehouse(100+125*i,-2*i,mode));
    if(a.state==='suggest')command(a,'keys',['down']);else held(a);
  }
  const end=[];
  for(let i=1;i<=7;i++){
    const a=decide(warehouse(2350+100*i,-36,mode));
    if(a.state==='suggest')end.push(a);else held(a);
  }
  return end;
}

test('Forklift dispatch uses the selected profile and identifies its actual helper',()=>{
  const {specialist}=require('../src/game-visual-policy');
  assert.equal(typeof factoryFor('Forklift'),'function');
  assert.equal(specialist('Forklift').source,'game-forklift-policy.js');
  for(const name of ['Race Track','Parking','Forklift ','unknown',null])assert.equal(factoryFor(name),null);
});
test('Two consistent warehouse crops allow a bounded reverse suggestion',()=>{
  const f=warehouse(),copy=f.data.slice();
  command(pair(f),'keys',['down']);
  assert.deepEqual(f.data,copy);
});
test('Four distinct visible cargo colours are required at startup',()=>{
  held(pair(paint(warehouse(),86,27,12,12,...colours[1])));
  held(pair(paint(warehouse(),202,27,12,12,149,162,183)));
  held(pair(warehouse(),paint(paint(warehouse(),86,27,12,12,...colours[3]),202,27,12,12,...colours[2])));
});
test('Cab, visible floor texture and optical motion confidence are required',()=>{
  held(pair(paint(warehouse(),30,129,9,14,193,194,196)));
  held(pair(paint(warehouse(),133,71,35,60,145,167,182)));
  held(pair(warehouse(0,0,'flat')));
  held(pair(paint(warehouse(),4,95,61,46,1,25,48)));
  held(pair(frame()));
});
test('Masked crops, malformed images and lost locks cannot trigger travel',()=>{
  const masked=warehouse();masked.data[3]=254;
  held(pair(warehouse(),masked));
  const decide=createAdviser('Forklift');
  held(decide(null));held(decide(warehouse()));held(decide(warehouse(110),false));
  held(decide(warehouse(220),'true'));held(decide({...warehouse(310),width:656}));
  held(decide({...warehouse(420),data:new Uint8Array(20)}));
});
test('Stale timestamps never grant the next command and gaps require fresh evidence',()=>{
  const decide=createAdviser('Forklift');
  held(decide(warehouse()));held(decide(warehouse()));
  command(decide(warehouse(100)),'keys',['down']);
  held(decide(warehouse(100)));held(decide(warehouse(95)));held(decide(warehouse(315)));
  command(decide(warehouse(415)),'keys',['down']);
});
test('A viewport change discards the currently estimated route',()=>{
  const decide=createAdviser('Forklift');
  held(decide(warehouse()));command(decide(warehouse(100)),'keys',['down']);
  held(decide(resize(warehouse(),225)));
  command(decide(resize(warehouse(),325)),'keys',['down']);
});
test('Another adviser instance begins without a current job or stored capture',()=>{
  const a=createAdviser('Forklift'),b=createAdviser('Forklift');
  held(a(warehouse()));command(a(warehouse(100)),'keys',['down']);
  held(b(warehouse(200)));command(b(warehouse(300)),'keys',['down']);
  const old=warehouse(225,-2);command(a(old),'keys',['down']);
  old.data.fill(0);command(a(warehouse(350,-4)),'keys',['down']);
});
test('No travel response stops further invitations to reverse',()=>{
  const decide=createAdviser('Forklift');
  held(decide(warehouse()));command(decide(warehouse(100)),'keys',['down']);
  for(let i=1;i<=9;i++){
    const a=decide(warehouse(100+125*i));
    if(i>3)held(a);
  }
});
test('The survey needs matching central squares and exactly one visible outer colour',()=>{
  for(const mode of ['same','crop','conflict'])assert.deepEqual(survey(mode),[]);
});
test('Observed floor translation and a complete bay survey allow a left approach',()=>{
  const commands=survey();
  assert.ok(commands.length>0);
  command(commands[0],'keys',['up','left']);
});
test('An abrupt change in floor texture stops a running approach',()=>{
  const decide=createAdviser('Forklift');
  held(decide(warehouse()));command(decide(warehouse(100)),'keys',['down']);
  held(decide(warehouse(225,0,'flat')));held(decide(warehouse(350,-2)));
});
test('A mismatched warehouse layout cannot turn into a live job by waiting',()=>{
  const decide=createAdviser('Forklift');
  held(decide(frame()));held(decide(warehouse(100)));held(decide(warehouse(200)));
});
// Exercise the pickup state machine with a prescribed geometric path. These
// are generated visual observations, independent of any renderer or scoring.
function approach(showCargo=true,raised=false,unlock=false,decide=createAdviser('Forklift'),end=53){
  const choices=[];
  assert.ok(survey('clear',decide).length);
  for(let i=1;i<=end;i++){
    const u=Math.min(1,i/40),v=Math.min(1,1.3*u);
    const x=-21*(3*v*v-2*v*v*v),z=-36+68.5*u;
    const a=Math.atan(-21*1.3*6*v*(1-v)/68.5);
    const f=warehouse(3050+i*125,z,'approach',x,a);
    if(showCargo&&z>=16){
      const y=Math.round(136-(45.5-z-1.69)/.87);
      if(y>=101)paint(f,29,y-5,11,11,...colours[0]);
    }
    if(raised&&i>=48)paint(f,138,60,24,11,...colours[0]);
    const q=decide(f,!(unlock&&i>=41));
    if(q.state==='suggest'){
      assert.ok(q.keys.every(k=>['up','down','right','left','w','s'].includes(k)));
      assert.ok(q.ms<=125&&q.ms>=25&&q.rest===0&&q.tentative);
    }else held(q);
    if(i>=41)choices.push(q);
  }
  return choices;
}
test('An absent or unlocked floor package cannot trigger the forks',()=>{
  for(const sample of [approach(false),approach(true,false,true)]){
    for(const choice of sample)assert.ok(!choice.keys?.includes('w'));
  }
});
test('A bounded lift must stop if no raised package appears',()=>{
  const results=approach();
  const lifts=results.filter(a=>a.keys?.includes('w'));
  assert.ok(lifts.length>=1&&lifts.length<=6);
  assert.ok(!results.some(a=>a.keys?.includes('down')));
  held(results.at(-1));
});
test('A matching load in both views allows a bounded withdrawal',()=>{
  const results=approach(true,true);
  assert.ok(results.some(a=>a.keys?.includes('w')));
  const reverse=results.find(a=>a.keys?.includes('down'));
  assert.ok(reverse);command(reverse,'keys',['down','right']);
});

// The two arcs and the straight line below are a synthetic measurement
// sequence. They do not predict the response of the practice renderer.
function arrive(mode,continuation){
  const decide=createAdviser('Forklift'),out=[];
  const path=approach(true,true,false,decide,51);
  assert.ok(path.some(a=>a.keys?.includes('down')));
  let at=3050+51*125,stationary=0;
  function observe(x,z,a,last=false,released=false){
    const f=warehouse(at+=125,z,'approach',x,a),s=Math.sin(a),c=Math.cos(a);
    for(let j=95;j<=155;j++)for(let i=4;i<=64;i++){
      const u=x+c*(i-34)+s*(136-j),v=z+c*(136-j)-s*(i-34);
      const edge=Math.max(Math.abs(u+19),Math.abs(v+31));
      if(edge>9.6||edge<7.6||(i>=30&&i<=38&&j>=129&&j<=142))continue;
      if(mode==='missing' || (mode==='partial'&&u<-19))continue;
      paint(f,i,j,1,1,...pads[mode==='wrong'?2:0]);
    }
    if(!released&&(!last||mode!=='lost')){
      paint(f,29,118,11,11,...colours[0]);
      paint(f,138,60,24,11,...colours[0]);
    }
    if(last)stationary++;
    if(stationary===7&&mode==='brief'||stationary>=7&&mode==='obscured')
      paint(f,30,131,9,2,24,28,40);
    const a1=decide(f,!(last&&mode==='unlocked'));
    if(mode==='brief'&&[7,8].includes(stationary)||mode==='obscured'&&stationary>=7)held(a1);
    if(a1.state==='suggest')out.push(a1);
    else held(a1);
  }
  for(let i=1;i<=16;i++){
    const a=i*Math.PI/32;
    observe(-21+17.5*(1-Math.cos(a)),32.5-17.5*Math.sin(a),-a);
  }
  for(let i=0;i<5;i++)observe(-3.5,15,-Math.PI/2);
  for(let i=1;i<=16;i++){
    const a=Math.PI/2+i*Math.PI/32;
    observe(-3.5+17.5*Math.cos(a),15+17.5*(Math.sin(a)-1),-a);
  }
  for(let i=1;i<=10;i++)observe(-21,-2.5-1.55*i,-Math.PI);
  for(let i=0;i<16;i++)observe(-21,-18,-Math.PI,true,!!continuation&&i>=9);
  return continuation?continuation(decide,at):out;
}
test('An aligned package and visible matching square permit bounded lowering',()=>{
  const results=arrive('clear'),lowers=results.filter(a=>a.keys?.includes('s'));
  assert.ok(lowers.length>=1&&lowers.length<=7);
  for(const key of lowers)command(key,'keys',['s']);
});
test('No remembered location can substitute for the current matching square',()=>{
  for(const mode of ['missing','partial','wrong']){
    const results=arrive(mode);
    assert.ok(results.some(a=>a.keys?.includes('up')));
    assert.ok(!results.some(a=>a.keys?.includes('s')));
  }
});
test('Losing a package or lock at the square withholds the lowering operation',()=>{
  for(const mode of ['lost','unlocked'])assert.ok(!arrive(mode).some(a=>a.keys?.includes('s')));
});

// Continue the generated path through an opposite-color floor load. The
// selected shelf then needs visible uprights, a package and an intact top
// footprint. All distances below describe a synthetic fixture in inset pixels.
function shelfPath(mode='clear'){
  return arrive('clear',(decide,at)=>{
    const history=[];
    let reversing=false;
    function observe(x,z,a,scene='empty',color=1){
      const f=warehouse(at+=125,z,'approach',x,a),s=Math.sin(a),c=Math.cos(a);
      paint(f,72,25,156,56,151,168,181);
      if(scene==='pad'||scene==='release'){
        for(let j=95;j<=155;j++)for(let i=4;i<=64;i++){
          const u=x+c*(i-34)+s*(136-j),v=z+c*(136-j)-s*(i-34);
          const edge=Math.max(Math.abs(u-19),Math.abs(v+31));
          if(edge>9.6||edge<7.6||(i>=30&&i<=38&&j>=129&&j<=142))continue;
          paint(f,i,j,1,1,...pads[color]);
        }
      }
      if(scene==='floor'){
        const y=Math.round(136-(45.5-z-1.69)/.87);
        if(y>=101)paint(f,29,y-5,11,11,...colours[color]);
      }
      if(scene==='carry'||scene==='pad'){
        paint(f,29,118,11,11,...colours[color]);
        paint(f,138,60,24,11,...colours[color]);
      }
      if(scene==='shelf'){
        paint(f,139,36,22,17,...colours[mode==='wrong'?2:3]);
        paint(f,119,20,3,53,205,100,42);
        if(mode!=='open')paint(f,178,20,3,53,205,100,42);
        const y=Math.round(136-(83.5-z-4)/.60);
        if(mode!=='hidden'&&y>=102)paint(f,18,y-6,33,12,216,169,97);
      }
      if(reversing&&mode==='occupied')paint(f,34,122,1,1,...colours[3]);
      if(reversing&&mode==='vanished')paint(f,139,36,22,17,151,168,181);
      const result=decide(f);
      if(result.state==='suggest')history.push([scene,result]);
      else held(result);
    }
    function returnToRow(from,to){
      for(let i=1;i<=5;i++)observe(from,-18+i*1.6,Math.PI);
      for(let i=1;i<=16;i++){
        const a=i*Math.PI/32;
        observe(from-12*(1-Math.cos(a)),-10+12*Math.sin(a),Math.PI-a);
      }
      const left=from-12,right=to-18,n=Math.ceil((right-left)/1.5);
      for(let i=1;i<=n;i++)observe(left+(right-left)*i/n,2,Math.PI/2);
      for(let i=1;i<=16;i++){
        const a=i*Math.PI/32;
        observe(right+18*Math.sin(a),2+18*(1-Math.cos(a)),Math.PI/2-a);
      }
    }
    returnToRow(-21,21);
    for(let i=1;i<=8;i++)observe(21,20+i*12.5/8,0,'floor');
    for(let i=0;i<11;i++)observe(21,32.5,0,i<7?'floor':'carry');
    for(let i=1;i<=16;i++){
      const a=i*Math.PI/32;
      observe(21-17.5*(1-Math.cos(a)),32.5-17.5*Math.sin(a),a,'carry');
    }
    for(let i=0;i<5;i++)observe(3.5,15,Math.PI/2,'carry');
    for(let i=1;i<=16;i++){
      const a=Math.PI/2+i*Math.PI/32;
      observe(3.5-17.5*Math.cos(a),15+17.5*(Math.sin(a)-1),a,'carry');
    }
    for(let i=1;i<=10;i++)observe(21,-2.5-i*1.55,Math.PI,'pad');
    for(let i=0;i<16;i++)observe(21,-18,Math.PI,i<9?'pad':'release');
    returnToRow(21,42.6);
    for(let i=1;i<=20;i++)observe(42.6,20+i*31.5/20,0,'shelf');
    for(let i=0;i<15;i++)observe(42.6,51.5,0,'shelf');
    for(let i=1;i<=11;i++)observe(42.6,51.5+19*i/11,0,'shelf');
    for(let i=0;i<14;i++){
      observe(42.6,70.5,0,'shelf');
      const [tag,a]=history.at(-1);
      if(tag==='shelf'&&a.keys.includes('down')){reversing=true;break;}
    }
    if(['empty','occupied','vanished'].includes(mode)){
      assert.ok(reversing);
      for(let i=1;i<=13;i++)observe(42.6,70.5-i*1.65,0,'shelf');
      for(let i=0;i<26;i++)observe(42.6,49.05,0,'shelf');
    }
    return history;
  });
}
function shelfLifts(mode){
  const events=shelfPath(mode);
  assert.ok(events.some(([kind,a])=>kind==='pad'&&a.keys.includes('s')));
  const lifts=events.filter(([kind,a])=>kind==='shelf'&&a.keys.includes('w'));
  for(const [,a] of lifts)command(a,'keys',['w']);
  return lifts.length;
}
test('An elevated pickup needs the correct package between two uprights',()=>{
  assert.equal(shelfLifts('wrong'),0);
  assert.equal(shelfLifts('open'),0);
});
test('Occluded shelf geometry blocks the second lift',()=>{
  const visible=shelfLifts('clear'),hidden=shelfLifts('hidden');
  assert.ok(hidden>0&&hidden<visible&&visible<=15);
});

test('The stationary vehicle must regain its inset stripe before continuing release',()=>{
  const counts=mode=>arrive(mode).filter(a=>a.keys.includes('s')).length;
  const restored=counts('brief'),blocked=counts('obscured');
  assert.ok(blocked>0&&blocked<restored&&restored<=7);
});
test('Only a fully empty tray and a visible shelf load allow a reset after withdrawal',()=>{
  const resets=mode=>shelfPath(mode).filter(([scene,a])=>scene==='shelf'&&a.keys.includes('s')).length;
  const empty=resets('empty');
  assert.ok(empty>0&&empty<=16);
  assert.equal(resets('occupied'),0);
  assert.equal(resets('vanished'),0);
});

test('The enlarged wall view needs an aligned hood, roof and rear wheels',()=>{
  const large=()=>{
    const f=paint(warehouse(),130,71,40,62,151,168,181);
    paint(f,141,74,40,17,29,30,41);
    paint(f,147,118,25,17,231,201,138);
    return paint(f,142,136,35,15,28,30,40);
  };
  command(pair(large()),'keys',['down']);
  held(pair(paint(large(),142,136,35,15,151,168,181)));
  held(pair(paint(large(),147,118,25,17,151,168,181)));
  held(pair(paint(large(),141,74,40,17,151,168,181)));
});
