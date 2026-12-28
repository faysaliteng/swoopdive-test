'use strict';
// Offline integration test only. Execute a fixed revision, no network or submissions.
// No downloaded source is bundled. The controller receives pixels, clock and task text.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const pin=require('./pinned.json');
const width=300,height=160;
const order='race drone claw glider lander fruit shield beads rail marble kick maze hockey well forklift'.split(' ');
// WebGL draws from the bottom left. The benchmark can reduce its internal
// drawing size while the CSS display and input coordinate system stay fixed.
// Use the size at draw start since adaptive resizing happens AFTER painting.
function normalizeSurface(raw,w,h,image){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>width||h>height||
      raw.byteLength<w*h*4||image.byteLength!==width*height*4)throw Error('Invalid WebGL surface');
  const source=new Uint32Array(raw.buffer,raw.byteOffset,w*h);
  const target=new Uint32Array(image.buffer,image.byteOffset,width*height);
  for(let y=0;y<height;y++){
    const row=(h-1-Math.floor((y+.5)*h/height))*w;
    if(w===width)target.set(source.subarray(row,row+w),y*width);
    else for(let x=0;x<width;x++)target[y*width+x]=source[row+Math.floor((x+.5)*w/width)];
  }
  return image;
}
async function load(root,with3d){
  const {createCanvas,DOMMatrix,Path2D,ImageData}=require('@napi-rs/canvas');
  function read(file){
    const raw=fs.readFileSync(path.join(root,file));
    if(crypto.createHash('sha256').update(raw).digest('hex')!==pin.sha256[file]) throw Error('Unverified source '+file);
    return raw.toString('utf8');
  }
  const src=name=>read('src/'+name+'.js');
  let gl,THREE;
  THREE=await import('data:text/javascript;base64,'+Buffer.from(read('vendor/three-0.170.0.module.min.js')).toString('base64'));
  if(with3d){
    gl=require('node-gles-webgl2').createWebGLRenderingContext({width,height,majorVersion:3,minorVersion:0});
    if(!gl) throw Error('No WebGL 2');
  }
  const surface=createCanvas(width,height),ctx=surface.getContext('2d');
  // The benchmark repeatedly uses immutable full-size materials. On the
  // software backend each createPattern snapshots a bitmap. Reuse the same
  // bitmap instead of retaining a new full-size copy for each draw.
  const patterns=new WeakMap(),create=ctx.createPattern.bind(ctx);
  ctx.createPattern=(src,repeat)=>{
    if(repeat!=='repeat'||src.width!==1200||src.height!==640)return create(src,repeat);
    if(!patterns.has(src))patterns.set(src,create(src,repeat));
    return patterns.get(src);
  };
  const blank=()=>({hidden:false,style:{},classList:{add(){},remove(){}},appendChild(){},firstElementChild:{},lastElementChild:{}});
  const cv3={...blank(),width,height,getContext:()=>gl,addEventListener(){},removeEventListener(){},setAttribute(){}};
  const document={getElementById:k=>k==='cv'?surface:k==='cv3'?cv3:blank(),
    createElement:k=>{if(k!=='canvas')return blank(); const c=createCanvas(1,1), get=c.getContext.bind(c);c.getContext=(t,...args)=>t==='webgl2'?{getExtension(){return null}}:get(t,...args);return c}};
  const timer={ms:0,now(){return this.ms;}};
  const deep=order.map(n=>src('3d/'+n)).join('\n');
  const defs=['core','art','games','games2','games3','jig','skins','zh'].map(src).join('\n');
  const engine=src('engine').split('// ---------- engine ----------')[0];
  if(!engine.includes('function far(')||engine.length>9000) throw Error('Unknown engine');
  const code=defs+'\nvar Stage=(()=>{\n'+src('3d/zh')+'\n'+src('3d/kit')+'\nconst GAMES=[];\n'+deep+'\n'+src('3d/stage')+'\n})();\n'+engine+
    '\nvar run,Sound={play(){}},E={miss(){run.misses++},bad(){run.invalid++},win(){run.over=true}};\n'+
    'return {LV,GROUPS,Stage,far, start(i,seed){held={};tapped={};run={over:false,invalid:0,misses:0};run.game=LV[i].make(rng(seed*7919+i*104729+13));return run},'+
    'keys(keys){for(const k in held)if(!keys.includes(k))delete held[k];for(const k of keys)if(!held[k]&&run.game.key&&!run.over){held[k]=true;tapped[k]=performance.now()+100;run.game.key(k,false)}},'+
    'paint(){g.setTransform(cv.width/W,0,0,cv.height/H,0,0);g.globalAlpha=1;g.save();try{run.game.draw()}finally{g.restore()} finishLook()}};})();';
  // Keep the upstream closure in place. The only variable source files are hash checked above.
  const boot=new Function('document','performance','window','location','Path2D','ImageData','THREE','DOMMatrix','return '+code);
  const bench=boot(document,timer,{devicePixelRatio:1},{search:'?lite'},Path2D,ImageData,THREE,DOMMatrix);
  if(bench.LV.length!==65) throw Error('Missing games');
  const raw=new Uint8Array(width*height*4),image=new Uint8ClampedArray(raw.length);
  function open(i,seed=1){
    if(!Number.isInteger(seed)||seed<1||seed>10000)throw Error("Expected seed 1 to 10000");
    timer.ms=0;
    const spec=bench.LV[i],state=bench.start(i,seed),game=state.game;
    if(spec.three){
      if(!gl) throw Error('Need WebGL');
      bench.Stage.size(width*2,height*2);
      bench.Stage.show(game.three);
    }
    let frame=0,down=false,previous=[];
    function pixels(dt){
      if(!spec.three){
        bench.paint();
        return ctx.getImageData(0,0,width,height).data;
      }
      const w=cv3.width,h=cv3.height;
      bench.Stage.paint(game.three,dt);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,raw);
      if(gl.getError()!==gl.NO_ERROR) throw Error('WebGL readback failed');
      return normalizeSurface(raw,w,h,image);
    }
    function apply(action){
      if(!action||state.over)return 0;
      const keys=action.keys||[];
      let sent=game.key?keys.filter(k=>!previous.includes(k)).length:0;previous=keys;
      bench.keys(action.keys||[]);
      if(state.over)return sent;
      const x=action.x*4,y=action.y*4;
      if(!Number.isFinite(x+y)||x<0||y<0||x>=1200||y>=640)throw Error('Invalid control point');
      if((spec.hover||down)&&game.move){game.move(x,y);sent++;}
      if(!down&&action.down&&game.down&&!state.over){game.down(x,y,0);sent++;}
      if(down&&!action.down&&game.up&&!state.over){game.up(x,y);sent++;}
      down=action.down;return sent;
    }
    return {name:spec.name,goal:spec.goal,group:bench.GROUPS[spec.group].name,three:!!spec.three,limit:spec.limit,
      pixels,apply,tick(n){for(let j=0;j<n&&!state.over;j++){
        timer.ms=(++frame)*1000/120;
        if(game.tick)game.tick(1/120);
      }},get done(){return state.over},
      result(){return {win:state.over,misses:state.misses,invalid:state.invalid,simulatedMs:Math.round(timer.ms),
        progress:state.over?1:bench.far(spec.name,game)}},
      close(){if(spec.three)bench.Stage.free(game.three.scene)}};
  }
  return {open,list:bench.LV.map(({name,goal,limit,three})=>({name,goal,limit,three:!!three})),gpu:gl&&gl.getParameter(gl.RENDERER)};
}
module.exports={load,width,height,normalizeSurface};
