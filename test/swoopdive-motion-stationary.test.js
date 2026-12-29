'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMotionEye}=require('../src/motion-eye');
const {createGameVision}=require('../src/game-vision');

// Two overlapping shade ranges produce different flood boxes. Their
// centers have opposite shades. After frame one the entire patch is static.
function bands(at,{first=false,duplicate=false,blink=false,shift=0,shade=0}={}){
  const width=300,height=160,data=new Uint8ClampedArray(width*height*4);
  for(let i=3;i<data.length;i+=4)data[i]=255;
  const red=[80,80,90,90,100,100,90,90,110,110];
  for(let x=0;x<10;x++)for(let y=0;y<8;y++){
    const i=4*((60+y)*width+120+shift+x);
    data.set([first&&x===2?0:red[x]+shade,65,148],i);
    if(duplicate)data.set([red[x]+shade,65,148],i+4*14);
  }
  if(blink)data.set([200,90,140],4*(100*width+250));
  return {at,width,height,data};
}
test('An unchanged gradient maintains the same box and zero velocity with or without distant changes',()=>{
  for(const blink of [true,false]){
    const eye=createMotionEye();
    eye.update(bands(0,{first:true}));
    for(let i=1;i<=24;i++){
      const scene=eye.update(bands(i*100,{blink:blink&&i%2===0}));
      const visible=scene.tracks.filter(t=>t.state==='visible');
      assert.equal(visible.length,1);
      const t=visible[0];
      assert.deepEqual([t.x,t.y,t.w,t.h,t.vx,t.vy],[124,64,8,8,0,0]);
    }
  }
});
test('Unchanged stripes generate neither an aim nor a recurring lock on a static duplicate',()=>{
  for(const duplicate of [true,false]){
    const vision=createGameVision();
    vision.update(bands(0,{duplicate,first:true}),{seeds:[],delayMs:40});
    for(let n=1;n<=16;n++){
      const scene=vision.update(bands(100*n,{duplicate}),{delayMs:40});
      assert.deepEqual(scene.targets,[]);
      assert.equal(scene.motion.some(m=>m.usable),false);
    }
    const stale=vision.update(bands(1600,{duplicate}),{delayMs:40});
    assert.ok(stale.targets.every(t=>t.state==='hold'));
    vision.reset();
  }
});
test('A changing center can still establish a fresh shade and moving object',()=>{
  const eye=createMotionEye();
  eye.update(bands(0,{first:true}));
  eye.update(bands(100));
  const recolored=eye.update(bands(200,{shade:2}));
  assert.equal(recolored.tracks[0].state,'visible');
  assert.equal(recolored.tracks[0].x,126);
  const moved=eye.update(bands(300,{shift:4,shade:2})).tracks.find(t=>t.state==='visible');
  assert.ok(moved.x>=128&&moved.vx>0);
});
