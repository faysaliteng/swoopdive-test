'use strict';
// Deliberately no native input bridge. Actions are values for an offline simulator.
const steps = [['right',1,0],['down',0,1],['up',0,-1],['left',-1,0],['wait',0,0]];
function createPolicy({ window, decide, clock = () => performance.now(), release = () => {} }) {
  if (!window || typeof decide !== 'function') throw Error('A practice window and decision function are required');
  let sample = null, last = -Infinity, sent = -Infinity, stopped = false, held = false;
  function letGo() { if (held) { held = false; release(); } }
  function stop() { stopped = true; sample = null; letGo(); }
  return {
    observe(frame) {
      if (stopped) return;
      if (frame.window !== window || frame.takeover || frame.focus === false) return stop();
      if (!Number.isFinite(frame.at) || frame.at <= last || frame.at > clock()) return;
      last = frame.at; sample = {...frame};
    },
    propose() {
      if (!sample || stopped) return null;
      const frame = sample; sample = null;
      if (clock() - frame.at > 150) { letGo(); return null; }
      if (clock() - sent < 20) return null;
      if (!(frame.confidence >= 0.8 && frame.confidence <= 1)) { letGo(); return {mode:'coach'}; }
      const action = decide(frame);
      if (stopped || clock() - frame.at > 150 || !steps.some(([key]) => action === key)) { letGo(); return null; }
      held = true; sent = clock();
      return { mode:'practice', action, expires:frame.at + 150 };
    },
    stop, release:letGo,
  };
}
// BFS in (x,y,t), including a wait action. Prefer a spacious successor on ties.
function gridStep({ w,h,x,y,goal,blocked, horizon = 24 }) {
  if (![w,h,x,y,horizon].every(Number.isInteger) || w < 1 || h < 1 || w*h > 1024 || horizon < 1 || horizon > 80) return null;
  const valid = (a,b,t) => a>=0 && a<w && b>=0 && b<h && !blocked(a,b,t);
  const next = (a,b,t) => steps.map(([key,dx,dy])=>({key,x:a+dx,y:b+dy,t})).filter(p=>valid(p.x,p.y,t));
  function space(p) {
    const cells = new Set([p.y*w+p.x]), todo = [p];
    for (const c of todo) for (const n of next(c.x,c.y,p.t)) {
      const k = n.y*w+n.x; if (!cells.has(k)) { cells.add(k); todo.push(n); }
    }
    return cells.size;
  }
  const queue = next(x,y,1).map(p=>({...p,first:p.key,area:space(p)})).sort((a,b)=>b.area-a.area);
  const seen = new Set();
  for (const p of queue) {
    const k = (p.t*h+p.y)*w+p.x; if (seen.has(k)) continue; seen.add(k);
    if (p.x===goal[0] && p.y===goal[1]) return p.first;
    if (p.t>=horizon) continue;
    for (const n of next(p.x,p.y,p.t+1)) queue.push({...n,first:p.first});
  }
  return null;
}
// Unit-speed kinematic toy. Steering changes heading by at most 0.10 rad per tick.
function advance({x,y,heading},turn) {
  const h = Math.min(1,Math.max(-1,heading + turn * 0.1));
  return {x:x+Math.cos(h),y:y+Math.sin(h),heading:h};
}
function steering(car,road,mode) {
  if (mode === 'waypoint') return Math.sign(Math.atan2(road(car.x+6)-car.y,6)-car.heading);
  function search(state,depth) {
    if (!depth) return {cost:0};
    let best = {cost:Infinity};
    for (const turn of [-1,0,1]) {
      const next = advance(state,turn);
      const cost = (next.y-road(next.x))**2 + 0.04*turn**2 + 0.9*search(next,depth-1).cost;
      if (cost < best.cost) best = {cost,turn};
    }
    return best;
  }
  return search(car,4).turn;
}
module.exports = { createPolicy,gridStep,advance,steering };
