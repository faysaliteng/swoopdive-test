'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const tile=require('../src/tile-eye');
const blue=[49,217,242,255], green=[22,239,102,255];
function frame(at,boxes=[],background=[7,26,41,255],w=320,h=180) {
  const data=new Uint8ClampedArray(w*h*4);
  const row=new Uint8ClampedArray(w*4);
  for(let x=0;x<w;x++)row.set(background,x*4);
  for(let y=0;y<h;y++)data.set(row,y*w*4);
  for(const [cx,cy,rgba=blue,r=8] of boxes){
    for(let dy=-r;dy<r;dy++)for(let dx=-r;dx<r;dx++){
      const x=cx+dx,y=cy+dy;
      if(x<0||x>=w||y<0||y>=h||(dx+.5)**2+(dy+.5)**2>r*r)continue;
      data.set(rgba,(y*w+x)*4);
    }
  }
  return {at,data,width:w,height:h};
}
function missing(result,state){
  assert.equal(result.state,state);
  assert.equal(result.confidence,0);
  for(const k of ['x','y','w','h'])assert.equal(k in result,false);
}
test('tile seams merge in both dimensions, fixed model follows sharp direction changes',()=>{
  const e=tile.createTileEye(), input=frame(0,[[32,36]]);
  missing(e.update(input),'idle');
  const start=e.lock(input,34,34);
  assert.equal(start.activeTiles,4);
  assert.equal(start.w,16);assert.equal(start.h,16);
  input.data.fill(0);
  for(const [t,x,y] of [[17,57,38],[34,82,36],[51,106,36],[68,82,36],[85,53,29],[102,30,17]]){
    const p=e.update(frame(t,[[x,y,[59,220,239,255]],[180,131,green]]));
    assert.equal(p.state,'tracking');assert.equal(p.x,x);assert.equal(p.y,y);
    assert.ok(p.confidence>=.5&&p.confidence<=1);
  }
  e.reset();missing(e.update(input),'idle');
});
test('small color shifts are accepted but nearby background never becomes foreground',()=>{
  const e=tile.createTileEye(),neighbor=[49,217,217,255];
  assert.equal(e.lock(frame(0,[[90,60]],neighbor),90,60).state,'tracking');
  missing(e.update(frame(16,[],neighbor)),'lost');
  const p=e.update(frame(40,[[96,60]],neighbor));
  assert.equal(p.state,'tracking');assert.equal(p.x,96);
});
test('hidden data, false locks, giant backgrounds and tiny marks abstain',()=>{
  const e=tile.createTileEye();
  const image=frame(0,[[45,40,[49,217,242,0]],[120,100,blue,1]]);
  missing(e.lock(image,45,40),'lost');
  missing(e.lock(image,120,100),'lost');
  missing(e.lock(image,220,130),'lost');
  missing(e.lock(image,-1,40),'lost');
  assert.throws(()=>e.lock({...image,width:319},45,40),/RGBA/);
});
test('a competing lookalike in the same reachable region requires a new click',()=>{
  const e=tile.createTileEye();
  e.lock(frame(0,[[80,90]]),80,90);
  missing(e.update(frame(20,[[55,90],[105,90]])),'ambiguous');
  missing(e.update(frame(40,[[58,90]])),'ambiguous');
  assert.equal(e.lock(frame(55,[[58,90]]),58,90).state,'tracking');
});
test('reordered updates do not rewind the lock, changed scenes cannot revive it',()=>{
  const e=tile.createTileEye(),a=frame(45,[[90,60]]);
  e.lock(a,90,60);
  missing(e.update(frame(40,[[95,60]])),'lost');
  assert.equal(e.update(frame(55,[[85,60]])).state,'tracking');
  missing(e.update(frame(75,[[85,60]],[201,164,162,255])),'lost');
  missing(e.update(frame(90,[[88,60]])),'lost');
  e.lock(a,90,60);
  missing(e.update(frame(500,[[93,60]])),'lost');
  missing(e.update(frame(550,[[93,60]])),'lost');
});
test('odd-sized preview cells and non-clicked colors behave the same in the browser',()=>{
  const context={};
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../src/tile-eye'),'utf8'),context);
  const w=317,h=183, bg=[7,26,41,255];
  for(const lib of [tile,context.GlintTiles]){
    const e=lib.createTileEye();
    const a=frame(0,[[100,100,green],[124,100,blue]],bg,w,h);
    assert.equal(e.lock(a,100,100).state,'tracking');
    const b=frame(17,[[110,110,green],[84,100,blue]],bg,w,h);
    assert.equal(e.update(b).x,110);
    missing(e.update(frame(34,[[110,110,green]])),'lost');
  }
});
test('a merged silhouette cannot donate an identity to a departing lookalike',()=>{
  const e=tile.createTileEye();
  e.lock(frame(0,[[80,90]]),80,90);
  missing(e.update(frame(20,[[74,90],[86,90]])),'ambiguous');
  missing(e.update(frame(40,[[91,90]])),'ambiguous');
});
