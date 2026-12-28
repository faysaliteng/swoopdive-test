'use strict';
const fs = require('node:fs');
const { rng } = require('./scenes');
const { distribution } = require('../src/latency');
function manifest(seed) {
  const rand = rng(seed);
  const items = [...require('./scenarios.json'), ...require('./arena.json')];
  for (let i=items.length-1;i>0;i--) { const j=Math.floor(rand()*(i+1)); [items[i],items[j]]=[items[j],items[i]]; }
  return items.map(x=>Object.freeze({...x}));
}
// Only explicit, versioned adapters run. No automatic launch or task text execution.
// Store the outcome before resetting for the next task. Errors are never copied.
async function run(tasks,adapters,write = () => {}) {
  const rows=[];
  for (const task of tasks) {
    const {id,family}=task; const adapter=adapters[family];
    const row={id,family,attempt:1,version:adapter?.version || null,model:adapter?.model || null};
    if (!adapter?.version || !adapter.model || !adapter.reset || !adapter.try) {
      row.status='blocked';
      row.reason=family==='Arena' ? 'Official harness, model and protocol unavailable' :
        'No frozen model and isolated desktop application for this scenario';
    } else {
      try {
        await adapter.reset(task);
        const result=await adapter.try(task);
        if (!result || typeof result.ok !== 'boolean') throw Error('invalid outcome');
        row.status=result.ok?'pass':'fail';
        for (const key of ['latencyMs','cost','interventions']) row[key]=Number.isFinite(result[key]) ? result[key] : null;
      } catch { row.status='abort'; row.reason='adapter or reset failed'; }
    }
    await write(Object.freeze(row)); rows.push(row);
  }
  return rows;
}
function first(rows) {
  const seen=new Set();
  return rows.filter(r=>r.attempt===1 && !seen.has(r.id) && seen.add(r.id));
}
function summarize(rows) {
  const groups={};
  for (const family of new Set(rows.map(r=>r.family))) {
    const all=rows.filter(r=>r.family===family); const a=first(all);
    const active=a.filter(r=>r.status!=='blocked');
    const sum=k=>active.length && active.every(r=>Number.isFinite(r[k])) ? active.reduce((s,r)=>s+r[k],0) : null;
    groups[family]={attempts:active.length, blocked:a.length-active.length,aborts:active.filter(r=>r.status==='abort').length,
      passAt1:active.length ? active.filter(r=>r.status==='pass').length/active.length : null,
      practiced:all.filter(r=>r.attempt>1).length, cost:sum('cost'), interventions:sum('interventions'),
      latency:distribution(active.map(r=>r.latencyMs))};
  }
  return groups;
}
// Paired percentile bootstrap on the same held-out task or seed. Use within a family.
function paired(left,right,seed=811) {
  const b=new Map(first(right).filter(r=>r.status!=='blocked').map(r=>[r.id,r]));
  const d=first(left).filter(r=>r.status!=='blocked' && b.has(r.id)).map(r=>Number(r.status==='pass')-Number(b.get(r.id).status==='pass'));
  if (!d.length) return {n:0,delta:null,ci95:null};
  const rand=rng(seed);
  const boots=Array.from({length:2000},()=>d.reduce(s=>s+d[Math.floor(rand()*d.length)],0)/d.length).sort((a,b)=>a-b);
  return {n:d.length,delta:d.reduce((s,n)=>s+n,0)/d.length,ci95:[boots[49],boots[1949]]};
}
if (require.main===module) {
  const dest=process.argv[2]; const fd=dest ? fs.openSync(dest,'wx') : 1;
  run(manifest(20261228),{},row=>fs.writeSync(fd,JSON.stringify(row)+'\n'))
    .finally(()=>{ if (dest) fs.closeSync(fd); });
}
module.exports={ manifest, run, summarize, paired };
