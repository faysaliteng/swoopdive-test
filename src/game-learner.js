'use strict';
// Image-conditioned action values. Training and reward calculation live outside
// the desktop app. The engine consumes measurements and returns inert data only.
const GRID=12, ROWS=8, DIM=GRID*ROWS*3, clamp=(v,low,high)=>Math.max(low,Math.min(high,v));
function features({width:w,height:h,data}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<10||h<10||w>640||h>360||
    !ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||data.length!==w*h*4)
    throw Error('Invalid visual policy frame');
  const bins=new Uint32Array(DIM),n=new Uint32Array(DIM/3);
  let sum=0,square=0;
  for(let y=0;y<h;y++){
    const row=Math.floor(y*ROWS/h)*GRID;
    for(let x=0,p=y*w*4;x<w;x++,p+=4){
      const k=row+Math.floor(x*GRID/w);
      n[k]++;bins[3*k]+=data[p];bins[3*k+1]+=data[p+1];bins[3*k+2]+=data[p+2];
      const l=(data[p]+data[p+1]+data[p+2])/3;sum+=l;square+=l*l;
    }
  }
  const v=Uint8Array.from(bins,(x,i)=>Math.round(x/Math.max(n[Math.floor(i/3)],1)));
  return {v,contrast:Math.sqrt(Math.max(0,square/(w*h)-(sum/(w*h))**2))};
}
function distance(x,y){
  let sum=0;
  for(let i=0;i<DIM;i++){const d=x[i]-y[i];sum+=d*d;}
  return Math.sqrt(sum/DIM);
}
// A Gaussian kernel over learned prototypes, with a regularized global
// prior for actions that have little local evidence.
function estimate(model,v){
  const scores=model.stats.map(([n,r])=>r/(1+n));
  const support=scores.map(()=>0),mass=scores.map(()=>0);
  let nearest=Infinity;
  for(const [x,a,r] of model.memory){
    const d=distance(x,v);
    nearest=Math.min(nearest,d);
    const weight=Math.exp(-d*d/24);
    mass[a]+=weight*r;support[a]+=weight;
  }
  for(let i=0;i<scores.length;i++)scores[i]=(.05*scores[i]+mass[i])/(.12+support[i]);
  return {scores,nearest,support};
}
function decode(model){
  return {...model,memory:model.memory.map(([s,a,r])=>{
    const v=Buffer.from(s,'base64');
    if(v.length!==DIM||!Number.isInteger(a)||!model.actions[a]||!Number.isFinite(r))throw Error('Corrupt visual weights');
    return [v,a,r];
  })};
}
function choose(model,descriptor,random,explore=false){
  const {scores,nearest,support}=estimate(model,descriptor.v);
  if(!scores.length)return null;
  let action=-1,peak=-Infinity;
  // Probability matching on a frozen value function at evaluation. Training
  // adds uncertainty bonuses so that every legal action can be explored.
  for(let i=0;i<scores.length;i++){
    const n=model.stats[i][0],u=clamp(random(),1e-8,1-1e-8);
    const noise=-Math.log(-Math.log(u));
    const value=scores[i]+(explore ? .16/Math.sqrt(n+.15+support[i]) : 0)+noise*(explore ? .145 : .075);
    if(value>peak){peak=value;action=i;}
  }
  return {action,nearest,value:scores[action],support:support[action]};
}
// High-risk games can have negative average reward for every action. Use
// local evidence of successful moves relative to mistakes in similar images.
// No evidence leaves control with the main model. These suggestions are
// tentative, never an authorization or a calibrated probability of winning.
function alternatives(model,v,random){
  const points=model.memory.map(([x,a,r])=>({d:distance(x,v),a,r})).sort((a,b)=>a.d-b.d);
  if(!points.length||points[0].d>24)return null;
  const scale=Math.max(6,Math.min(16,points[Math.min(7,points.length-1)].d));
  const good=new Float64Array(model.actions.length),bad=good.slice();
  for(const {d,a,r} of points){
    if(d>Math.min(24,points[0].d+scale))break;
    const weight=Math.exp(-.5*(d/scale)**2);
    good[a]+=weight*Math.max(0,r);
    bad[a]+=weight*Math.max(0,-r);
  }
  let best=null,total=0;
  for(let i=0;i<good.length;i++){
    if(good[i]<.02)continue;
    const value=good[i]/(.25+good[i]+bad[i]);
    total+=value;
    if(random()*total<value)best={action:i,value,tentative:true};
  }
  return best;
}
function createAdviser(name,random=Math.random){
  if(name==null||name==='')return null;
  if(typeof name!=='string'||name.length>60)throw Error('Invalid game model name');
  const found=require('./game-policies.json').find(m=>m.name.toLowerCase()===name.trim().toLowerCase());
  if(!found)throw Error('No local model for that game');
  if(found.name==='Fruit Storm')return require('./game-fruit').createFruit();
  if(found.name==='Air Hockey')return require('./game-hockey').createHockey();
  const visual=require('./game-visual-policy').createVisualPolicy(found.name);
  if(visual)return visual;
  const model=decode(found);
  if(!model.memory.some(example=>example[2]>0))return ()=>({state:'hold',reason:'no positive training examples'});
  return frame=>{
    const f=features(frame);
    const baseline=choose(model,f,random);
    if(!baseline||f.contrast<4||baseline.nearest>24)
      return {state:'hold',reason:'unfamiliar visual state'};
    const best=baseline.value>0&&baseline.support>=.02?baseline:alternatives(model,f.v,random);
    if(!best)return {state:'hold',reason:'no supporting visual evidence'};
    const {kind,keys=[],x,y,x2,y2,ms,rest}=model.actions[best.action];
    const out={state:'suggest',kind,keys:keys.slice(),ms,rest,value:best.value,tentative:!!best.tentative};
    if(x!==undefined){out.x=x*frame.width/300;out.y=y*frame.height/160;}
    if(x2!==undefined){out.x2=x2*frame.width/300;out.y2=y2*frame.height/160;}
    return out;
  };
}
module.exports={features,distance,choose,estimate,decode,alternatives,createAdviser};
