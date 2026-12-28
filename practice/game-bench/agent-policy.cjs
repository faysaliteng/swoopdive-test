'use strict';
// A reproducible substitute for a model response for integration testing.
// Choose one short program from visible instructions only. Never read a game
// id, internal state, reference solution or score to choose actions.
function policy(goal,frames){
  const lanes=goal.match(/lane: ([A-Z][A-Z ,or]+)\./);
  const keys=/arrow|↑|←|→|↓/i.test(goal),jump=/space/i.test(goal);
  const hold=/hold|drive|roll|fly|walk/i.test(goal);
  const chase=/follows?|mouse to steer|click a spot|click the sky/i.test(goal);
  const drag=/drag|swipe|draw its|hold the (mouse )?button/i.test(goal);
  const timing=/pops up/i.test(goal);
  // These ranges were calibrated by looking at 300x160 screenshots.
  // This emulates a model reading the board. They are resolution/theme specific.
  let actions,regions=[];
  if(lanes){
    const buttons=lanes[1].match(/[A-Z]/g).map(k=>k.toLowerCase());
    // Watch a band above the line. A crossing can occur in several lanes.
    regions=buttons.map((_,j)=>[89+35*j,126,105+35*j,129,25,53,25,255,255,255]);
    actions='let buttons='+JSON.stringify(buttons)+'; release(); for(let j=0;j<buttons.length;j++){if(v.regions[j].count>13 && i-taps[j]>4){hold(buttons[j]);taps[j]=i}}';
  }else if(/flying fruit/i.test(goal)){
    // Use one compact brightly colored region per short swipe. Ignore dark
    // objects and mixed detections that span too much of the board.
    regions=[[1,2,298,147,183,15,0,255,255,123],[1,2,298,147,0,106,20,109,227,126]];
    actions='let fruit=v.regions.find(a=>a.count>13 && a.maxX-a.minX<27 && a.maxY-a.minY<27); if(fruit && i-last>2){let a=Math.max(1,Math.min(298,fruit.x)),b=Math.max(16,Math.min(143,fruit.y));down(a,b+15);move(a,b-15);up(a,b-15);last=i}';
  }else if(/blue bat/.test(goal)){
    regions=[[22,5,283,155,180,117,16,255,218,110]];
    actions='let ball=v.regions[0]; if(ball.count>=4){let dy=ball.y-old;old=ball.y;move(280,Math.max(8,Math.min(152,ball.y+(Math.abs(dy)<15?dy:0)+(ball.y<80?-11:11))))}';
  }else if(/paddle.*serve/.test(goal)){
    regions=[[12,5,287,146,165,205,238,224,255,255]];
    actions='let ball=v.regions[0]; if(i===0 || i-last>15&&v.cue){click(x,149);last=i} if(ball.count>=4 && ball.count<32 && ball.y>60){let dx=ball.x-old;old=ball.x;let aim=ball.x+(Math.abs(dx)<14?dx:0);move(Math.max(1,Math.min(298,aim)),149)}else if(t)move(x,149)';
  }else if(/crates and gaps/i.test(goal)){
    regions=[[75,100,100,127,115,67,25,200,150,92],[80,130,95,131,50,75,15,160,171,80]];
    actions='release(); if(i-last>9 && (v.regions[0].count>12 || v.regions[1].count<8)){hold("space");last=i}';
  }else if(/type a word/i.test(goal)){
    // The test session supplies OCR from the observed picture as a simulated
    // model revision. The underlying game is never asked for its word list.
    actions='release(); if(i%2===0 && word.length){hold(word[0]);word=word.slice(1)}';
  }else if(keys){
    const key=/gas|drive|forward|↑ to start/i.test(goal)?'"up"':
      /hold ←|← or →/i.test(goal)?'side':'(Math.abs(x-150)>Math.abs(y-80)?side:(y>108?"down":"up"))';
    actions='let side=x<148?"left":"right"; let period='+(hold?10:5)+'; if(i%period===0){release();hold('+key+');'+
      (jump?'if(v.cue || i%30===0)hold("space");':'')+'}else if(i%period==='+ (hold?8:2) +') release()';
  }else if(drag){
    actions='if(i%11===0){down(x,y)}else if(i%11<7){move(x,y)}else if(i%11===7){up(x,y)}';
  }else if(timing){
    actions='if(v.onset && i-last>=5){click(v.onset.x,v.onset.y);last=i}';
  }else if(chase){
    actions='if(t)move(x,y);if(i===0||i-last>=16 && v.cue){click(x,y);last=i}';
  }else if(jump){
    actions='release(); if(i-last>=6 && (v.cue||i-last>=15)){hold("space");last=i}';
  }else{
    actions='if(i-last>=6 && (v.cue||i-last>=17)){click(x,y);last=i}';
  }
  return [
    'let last=-100, old=0,taps=[-5,-5,-5,-5,-5,-5], word="", used=0, tile=0, x=150, y=80;',
    'for(let i=0;i<'+frames+';i++){',
    'let v=i===0?gameView(0,0,299,159,[],50,'+JSON.stringify(regions)+'):gameView();',
    'let t=v.targets.find(a=>a.state==="aim");',
    'if(t)tile++;else t=v.motion.find(a=>a.usable) || v.motion.find(a=>Math.abs(a.vx)+Math.abs(a.vy)>10);',
    'if(t){used++;x=t.px===undefined?t.x:t.px;y=t.py===undefined?t.y:t.py}',
    'if(v.onset && '+(!chase)+'){x=v.onset.x;y=v.onset.y}',
    'x=Math.max(0,Math.min(299,x));y=Math.max(0,Math.min(159,y));',
    actions,
    '} return [used,tile]'
  ].join('\n');
}
module.exports={policy};
