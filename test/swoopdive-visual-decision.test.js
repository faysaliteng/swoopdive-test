'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {cover,createDecision,eventFor,createBoxDecision}=require('../src/visual-decision');
const {focusObservation}=require('../src/live-loop');
test('disk intersection can exceed every single hypothesis and exclude an outlier',()=>{
  const p=cover([{x:10,y:10},{x:17,y:10},{x:13.5,y:16},{x:75,y:8}],[3,3,2,1],4.5);
  assert.equal(p.mass,8);
  assert.ok(Math.hypot(p.x-10,p.y-10)<=4.5001);
});
test('motion resets on ambiguity and age, and does not invent an aim from a stale update',()=>{
  const q=createDecision();
  const plan=(i,state='tracking')=>q.update({state,x:i+54,y:20,w:16,h:16,confidence:.85},{at:i*16,width:320,height:180},80);
  assert.equal(plan(0).action,'hold');
  plan(1);const a=plan(2);
  assert.equal(a.action,'aim');
  assert.ok(Math.abs(a.px-61)<1);
  assert.equal(plan(2).why,'stale frame');
  assert.equal(plan(3,'ambiguous').action,'hold');
  assert.equal(plan(4).action,'hold');plan(5);assert.equal(plan(6).action,'aim');
  assert.equal(plan(25).action,'hold');assert.equal(plan(26).action,'hold');
});
test('send turns and periodic refresh only, with a numeric allowlist and no out-of-date observations',()=>{
  const p={action:'aim',kind:'focus',at:11,width:320,height:180,x:85,y:57,px:90,py:57,vx:50,vy:0,confidence:.9,horizonMs:100,radius:7,tag:'never send'};
  const packet=eventFor(p,null,20);
  assert.ok(focusObservation(packet));
  assert.ok(!Object.hasOwn(packet,'tag'));
  assert.equal(eventFor(p,null,132),null);
  assert.equal(eventFor({...p,x:100,at:311},p,320),null);
  assert.ok(eventFor({...p,x:100,vx:-50,at:311},p,320));
  assert.ok(eventFor({...p,x:155,at:1411},p,1420));
  assert.equal(eventFor({...p,x:123,at:100},p,110),null);
});
test('an AI box can recover after one missed frame but ambiguity forces a new selection',()=>{
  const b=createBoxDecision(320,180),box={id:11,x:10,y:10,w:20,h:20,score:.84};
  assert.equal(b.select([box,box],14,15,0,30),false);
  assert.ok(b.select([box],14,15,0,30));
  const step=(at,boxes=[box],age=35)=>b.update(boxes,at,at+age,65);
  step(100);step(200);
  assert.equal(step(300).action,'aim');
  assert.equal(step(400,[]).action,'hold');
  assert.equal(step(500).action,'hold');
  step(600);assert.equal(step(700).horizonMs,100);
  assert.equal(step(800,[{...box,ambiguous:true}]).why,'target lost');
  assert.equal(step(900).why,'select a new box');
  assert.ok(b.select([box],12,12,1000,1040));
  assert.equal(step(1100,[box],123).why,'detection too late');
  assert.equal(step(1200,[{...box,score:.3}]).why,'weak detection');
  assert.equal(step(1600).why,'select a new box');
});
