'use strict';
// Diagnostic input policy. Only receives English task text, the preview and
// local motion estimates. No names, game state, progress, score or input to the OS.
const {createMotionEye}=require('../../src/motion-eye');
const {createMotionCoach}=require('../../src/motion-coach');
const {createMotionFocus}=require('../../src/motion-focus');
// Only for an explicit typing task. tesseract sees this same 300x160
// foreground, upsampled in memory. Nothing is entered outside the harness.
function readWord({data,width,height}){
  const {spawnSync}=require('node:child_process');
  const {createCanvas,ImageData}=require('@napi-rs/canvas');
  const src=createCanvas(width,height),big=createCanvas(width*4,height*4);
  src.getContext('2d').putImageData(new ImageData(data,width,height),0,0);
  big.getContext('2d').drawImage(src,0,0,big.width,big.height);
  const r=spawnSync('tesseract',['stdin','stdout','-l','eng','--psm','11'],
    {input:big.toBuffer('image/png'),encoding:'utf8',timeout:2000,env:{...process.env,OMP_THREAD_LIMIT:'1'}});
  if(r.status!==0)throw Error('OCR needs Tesseract with English');
  return r.stdout.trim().toLowerCase().split(/\s+/).reverse().find(v=>/^[a-z]{3,15}$/.test(v))||'';
}
function makeProbe(goal){
  const eye=createMotionEye({maxTracks:16}),coach=createMotionCoach(),focus=createMotionFocus();
  const drag=/drag|swipe|draw its|hold the (mouse )?button/i.test(goal);
  const keys=/arrow|↑|←|→|↓/i.test(goal);
  const follow=/follows?|mouse to steer|swipe|click a spot|click the sky/i.test(goal);
  const hold=/hold|roll|drive|walk|continuous/i.test(goal);
  const timed=/space/i.test(goal);
  const typing=/type a word/i.test(goal),lanes=goal.match(/lane: ([A-Z][A-Z ,or]+)\./);
  const buttons=lanes?lanes[1].match(/[A-Z]/g):null;
  let word='',readAt=0;
  let prevAction=-Infinity,start=null,prev,lock,release=0;
  function step(frame){
    const {at,width:w,height:h}=frame;
    const scene=eye.update(frame),packet=coach.update(scene,{delayMs:50,frameLocked:true});
    const cue=focus.update(frame);
    const tracks=packet.tracks;
    const moving=tracks.filter(t=>Math.hypot(t.vx,t.vy)>8);
    moving.sort((a,b)=>Number(b.id===lock)-Number(a.id===lock)||Number(b.usable)-Number(a.usable)||b.confidence-a.confidence);
    const target=moving[0];
    lock=target?.id;
    const point=follow&&target ? {x:target.usable?target.px:target.x,y:target.usable?target.py:target.y} : cue || target;
    const a={x:Math.min(w-1,Math.max(0,point?.x??prev?.x??w/2)),
      y:Math.min(h-1,Math.max(0,point?.y??prev?.y??h/2)),down:false,keys:[]};
    const ready=at>=release;
    if(typing){
      if(!word&&at>=readAt){word=readWord(frame);readAt=at+550;}
      if(word&&at-prevAction>=100){
        a.keys.push(word[0]);word=word.slice(1);prevAction=at;
      }
    }else if(buttons){
      const falling=tracks.filter(t=>t.vy>10).sort((a,b)=>b.y-a.y)[0];
      if(falling&&falling.y>h*.72&&at-prevAction>=200){
        const lane=Math.min(buttons.length-1,Math.max(0,Math.floor(falling.x*buttons.length/w)));
        a.keys.push(buttons[lane].toLowerCase());prevAction=at;
      }
    }else if(keys){
      const horizontal=a.x<w*.47?'ArrowLeft':'ArrowRight';
      const vertical=a.y>h*.65?'ArrowDown':'ArrowUp';
      if(!ready)a.keys=prev.keys;
      else if(at-prevAction> (hold?500:240)){
        a.keys.push(/gas|drive|forward|↑ to start/i.test(goal)?'ArrowUp':
          /hold ←|← or →/.test(goal)?horizontal:
          Math.abs(a.x-w/2)>Math.abs(a.y-h/2)?horizontal:vertical);
        if(timed&&cue&&cue.fresh)a.keys.push(' ');
        prevAction=at;release=at+(hold?400:65);
      }
    }else if(drag){
      if(ready&&at-prevAction>=550){
        start={x:a.x,y:a.y};prevAction=at;release=at+350;
      }
      if(start){
        const u=Math.min(1,(at-prevAction)/350);
        a.down=u<1;
        if(!/swipe/i.test(goal)){
          a.x=start.x*(1-u)+w*.5*u;a.y=start.y*(1-u)+h*.16*u;
        }
        if(!a.down)start=null;
      }
    }else if((cue?.fresh&&at-prevAction>=260)||(at-prevAction>=850&&!/pops up/i.test(goal))){
      if(timed)a.keys.push(' ');else a.down=true;
      prevAction=at;
    }
    prev=a;
    return {action:a,seen:scene.tracks.some(t=>t.state==='visible'),eligible:tracks.some(t=>t.usable),cue:!!cue};
  }
  return step;
}
module.exports={makeProbe,readWord};
