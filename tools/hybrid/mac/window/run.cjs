'use strict';
// Pixel-only tracking in the production modules. No UI input API is loaded by this harness.
const {spawn} = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {createTileEye} = require('../../../../src/tile-eye');
const {createDecision} = require('../../../../src/visual-decision');

const WIDTH = 320, HEIGHT = 180, BYTES = WIDTH * HEIGHT * 4, HEADER = 40;
const LEAD_MS = 50, CENTER_PX = 4, HIT_PX = 7;
const now = () => Number(process.hrtime.bigint()) / 1e6;
const ms = (buf, pos) => Number(buf.readBigUInt64LE(pos)) / 1e6;
const round = value => Math.round(value * 10000) / 10000;
const sha = filename => createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
function stats(values) {
  const sorted = values.slice().sort((a,b) => a-b);
  const q = p => sorted.length ? round(sorted[Math.ceil(sorted.length*p)-1]) : null;
  return {n: sorted.length, p50:q(.50), p95:q(.95), p99:q(.99), max:q(1)};
}

// Only RGBA and frame time cross the tracking boundary. The first fixed anchor
// substitutes for a human-selected target. No subsequent state is injected.
function tracker() {
  const eye = createTileEye(), decision = createDecision({reflectEdges:true});
  let first = true;
  return (data, at) => {
    const frame = {data,width:WIDTH,height:HEIGHT,at};
    const started = now();
    const seen = first ? eye.lock(frame,64,90) : eye.update(frame);
    first = false;
    const detected = now();
    const age = detected-at;
    const plan = age > 120 ? {action:'hold',why:'stale capture'} :
      decision.update(seen, frame, LEAD_MS + age);
    const decided = now();
    return {seen,plan,started,detected,decided};
  };
}

function collect(exe, seed) {
  const observe = tracker();
  return new Promise((resolve,reject) => {
    const proc = spawn(exe, [String(seed)], {stdio:['pipe','pipe','pipe','pipe','pipe']});
    const buffer = Buffer.alloc(HEADER+BYTES);
    let used = 0, replies = 0, sent, offset, minDelay = Infinity, logBytes = 0;
    let sync = Buffer.alloc(0), metadata = Buffer.alloc(0);
    const frames = [];
    const timeout = setTimeout(() => fail(new Error('Window test timeout')), 17000);
    function fail(e) {clearTimeout(timeout);proc.kill();buffer.fill(0);reject(e);}
    proc.on('error', fail);
    for (const pipe of proc.stdio) pipe.on('error',fail);
    proc.stderr.on('data', chunk => { logBytes += chunk.length; });
    const ping = () => { sent = now(); proc.stdin.write(Buffer.from([0x71])); };
    proc.stdio[4].on('data', chunk => {
      const current = now();
      sync = Buffer.concat([sync,chunk]);
      if (sync.length < 8) return;
      if (sync.length !== 8 || replies >= 24) return fail(new Error('Invalid clock handshake'));
      const rtt = current-sent;
      if (rtt < minDelay) {
        minDelay = rtt;
        offset = (current+sent)/2-ms(sync,0);
      }
      sync = Buffer.alloc(0);
      if (++replies < 24) ping();
      else proc.stdin.end();
    });
    proc.stdio[3].on('data', chunk => {
      if (metadata.length+chunk.length > 200000) return fail(new Error('Oversize metadata'));
      metadata = Buffer.concat([metadata,chunk]);
    });
    proc.stdout.on('data', chunk => {
      try {
        let start = 0;
        while (start < chunk.length) {
          const n = Math.min(buffer.length-used,chunk.length-start);
          chunk.copy(buffer,used,start,start+n);
          used += n;
          start += n;
          if (used !== buffer.length) continue;
          assert.equal(replies,24);
          assert.equal(buffer.readUInt32LE(0),0x47574e31);
          const tick = buffer.readUInt32LE(4);
          const at = ms(buffer,8)+offset, drawn = ms(buffer,16)+offset;
          const request = ms(buffer,24)+offset, received = ms(buffer,32)+offset;
          assert.ok(tick < 270 && (!frames.length || tick > frames.at(-1).tick));
          assert.ok(at <= drawn && drawn <= request && request <= received);
          const result = observe(buffer.subarray(HEADER),at);
          assert.ok(result.started + minDelay/2 + 0.1 >= received);
          frames.push({tick,at,drawn,request,received,...result});
          buffer.fill(0);
          used = 0;
        }
      } catch (e) {fail(e);}
    });
    proc.on('close',(code,signal) => {
      clearTimeout(timeout);
      buffer.fill(0);
      try {
        assert.equal(code,0,'Window process failed with status '+(signal || code)+' after '+frames.length+' frames and '+logBytes+' stderr bytes');
        assert.equal(used,0);
        const info = JSON.parse(metadata.toString());
        assert.equal(info.seed,seed);
        assert.equal(info.emitted,frames.length);
        assert.equal(info.becameKey,false);
        assert.equal(info.becameActive,false);
        assert.ok(frames.length>0);
        resolve({info,frames,offset,minDelay,logBytes});
      } catch (e) {reject(e);}
    });
    ping();
  });
}

function score({info,frames,offset,minDelay,logBytes}) {
  const table = info.points;
  const shown = info.drawn.map(row => ({
    ...table[row.tick], tick:row.tick, at:row.start/1e6+offset, drawn:row.drawn/1e6+offset
  }));
  const shownByTick = new Map(shown.map(row => [row.tick,row]));
  const origin = shown[0].at;
  const ended = info.ended/1e6+offset;
  const visible = t => t && !t.hidden && !t.duplicate;
  const targetAt = when => {
    if (when >= ended) return null;
    for (let i=shown.length-1;i>=0;i--) if (shown[i].drawn<=when) return shown[i];
    return null;
  };
  const labels = {visible:0,tracked:0,centerHits:0,centerMisses:0,untracked:0,
                  occluded:0,occlusionAims:0,occlusionTracks:0,duplicates:0,duplicateAims:0,
                  duplicateTracks:0,eligible:0,aimed:0,aimHits:0,baselineHits:0};
  const errors = [], predictions = [], baseline = [], holds = {}, events = [];
  const render = [], readback = [], pipe = [], detect = [], decide = [], total = [];
  for (const f of frames) {
    const g = shownByTick.get(f.tick);
    assert.ok(g && Math.abs(g.at-f.at)<.01 && Math.abs(g.drawn-f.drawn)<.01);
    const aimed = f.plan.action === 'aim', found = f.seen.state === 'tracking';
    if (!aimed) holds[f.plan.why] = (holds[f.plan.why] || 0)+1;
    render.push(f.drawn-f.at);
    readback.push(f.received-f.request);
    pipe.push(f.started-f.received);
    detect.push(f.detected-f.started);
    decide.push(f.decided-f.detected);
    total.push(f.decided-f.at);
    let error = null, projected = null, fixed = null;
    if (g.hidden) {
      labels.occluded++;
      if (aimed) labels.occlusionAims++;
      if (found) labels.occlusionTracks++;
    } else if (g.duplicate) {
      labels.duplicates++;
      if (aimed) labels.duplicateAims++;
      if (found) labels.duplicateTracks++;
    } else {
      labels.visible++;
      if (found) {
        labels.tracked++;
        error = Math.hypot(f.seen.x-g.x,f.seen.y-g.y);
        errors.push(error);
        if (error <= CENTER_PX) labels.centerHits++;
        else labels.centerMisses++;
      } else labels.untracked++;
      // A score is eligible only when both the observed and the actual
      // submitted frame at the hypothetical deadline have a unique target.
      const future = targetAt(f.decided+LEAD_MS);
      if (visible(future)) {
        labels.eligible++;
        if (aimed) {
          labels.aimed++;
          projected = Math.hypot(f.plan.px-future.x,f.plan.py-future.y);
          fixed = Math.hypot(f.seen.x-future.x,f.seen.y-future.y);
          predictions.push(projected);
          baseline.push(fixed);
          if (projected <= HIT_PX) labels.aimHits++;
          if (fixed <= HIT_PX) labels.baselineHits++;
        }
      }
    }
    events.push({tick:f.tick,drawMs:round(g.drawn-origin),goal:[round(g.x),round(g.y)],
                 state:g.hidden?'hidden':g.duplicate?'duplicate':'visible',
                 observed:found?[f.seen.x,f.seen.y]:f.seen.state,
                 proposal:aimed?[round(f.plan.px),round(f.plan.py),round(f.plan.vx)]:f.plan.why,
                 errorPx:error==null?null:round(error),delayErrorPx:projected==null?null:round(projected),
                 holdPositionErrorPx:fixed==null?null:round(fixed),
                 ms:[render,readback,pipe,detect,decide,total].map(a=>round(a.at(-1)))});
  }
  const reverseMs = [], reacquireMs = [];
  let reversals = 0, gaps = 0;
  for (let i=1;i<shown.length;i++) {
    const a=shown[i-1], b=shown[i];
    if (!visible(b)) continue;
    if (a.hidden) {
      gaps++;
      const nextNonvisible = shown.find(t=>t.tick>b.tick && !visible(t));
      const first=frames.find(f=>f.tick>=b.tick && f.tick<(nextNonvisible?.tick??Infinity) &&
        f.seen.state==='tracking' && Math.hypot(f.seen.x-table[f.tick].x,f.seen.y-table[f.tick].y)<=CENTER_PX);
      if (first) reacquireMs.push(first.detected-b.drawn);
    }
    if (!visible(a) || a.vx*b.vx>=0) continue;
    reversals++;
    const stop = shown.find(t=>t.tick>b.tick && (!visible(t) || b.vx*t.vx<0));
    const first = frames.find(f=>f.tick>=b.tick && f.tick<(stop?.tick??Infinity) &&
      f.plan.action==='aim' && Math.abs(f.plan.vx)>25 && b.vx*f.plan.vx>0);
    if (first) reverseMs.push(first.decided-b.drawn);
  }
  const planned = table.filter(g=>g.skip).length;
  return {
    summary:{
      seed:info.seed,mode:info.mode,reason:info.reason,preflight:info.preflight,becameKey:info.becameKey,
      becameActive:info.becameActive,
      durationMs:round(ended-origin),clockBestRoundTripMs:round(minDelay),stderrBytes:logBytes,
      requestedHz:info.hz, scheduled:table.length, plannedGaps:planned, shown:shown.length,
      scheduleMisses:table.length-planned-shown.length, readbacks:frames.length, stale:info.stale,
      rejectedMarkers:info.badMarker, observedHz:round(frames.length*1000/(ended-origin)),
      labels,holds, reversals, gaps, reversalMs:stats(reverseMs),reacquireMs:stats(reacquireMs),
      latencyMs:{render:stats(render),readback:stats(readback),pipe:stats(pipe),detect:stats(detect),
                 decide:stats(decide),submitToDecision:stats(total)},
      errorPx:{observed:stats(errors),predicted:stats(predictions),holdPosition:stats(baseline)}
    },
    raw:{events,reverseMs,reacquireMs,drawn:shown.map(g=>[g.tick,round(g.drawn-origin),round(g.x),round(g.y),round(g.vx)])}
  };
}

function aggregate(group) {
  const shots = group.map(row=>row.summary);
  const events = group.flatMap(row=>row.raw.events);
  const total = key => shots.reduce((n,row)=>n+row[key],0);
  const timing = Object.keys(shots[0].latencyMs);
  const errors = key => stats(events.map(e=>e[key]).filter(Number.isFinite));
  const counts = ['scheduled','plannedGaps','shown','scheduleMisses','readbacks','stale',
                  'rejectedMarkers','reversals','gaps'];
  return {
    mode:shots[0].mode, trials:shots.length,
    ...Object.fromEntries(counts.map(key=>[key,total(key)])),
    observedHz:round(events.length*1000/total('durationMs')),
    labels:Object.fromEntries(Object.keys(shots[0].labels).map(k=>
      [k,shots.reduce((n,row)=>n+row.labels[k],0)])),
    latencyMs:Object.fromEntries(timing.map((key,i)=>[key,stats(events.map(e=>e.ms[i]))])),
    overFrameInterval:events.filter(e=>e.ms.at(-1)>1000/60).length,
    reversalMs:stats(group.flatMap(row=>row.raw.reverseMs)),
    reacquireMs:stats(group.flatMap(row=>row.raw.reacquireMs)),
    errorPx:{observed:errors('errorPx'),predicted:errors('delayErrorPx'),
             holdPosition:errors('holdPositionErrorPx')}
  };
}

async function main() {
  const [binary, ...inputs] = process.argv.slice(2);
  assert.ok(binary && inputs.length>=1 && inputs.length<=5);
  const exe = path.resolve(binary);
  const seeds = inputs.map(Number);
  assert.ok(seeds.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=0xffffffff));
  const results = [];
  for (const seed of seeds) results.push(score(await collect(exe,seed)));
  const report = {
    generatedAt:new Date().toISOString(), platform:process.platform, arch:process.arch, node:process.version,
    sources:{panel:sha(path.join(__dirname,'WindowMotion.swift')),driver:sha(__filename),binary:sha(exe),
             eye:sha(require.resolve('../../../../src/tile-eye')),decision:sha(require.resolve('../../../../src/visual-decision'))},
    protocol:{leadMs:LEAD_MS, centerThresholdPx:CENTER_PX, hitThresholdPx:HIT_PX, firstSelection:[64,90],
      timingColumns:['render','readback','pipe','detect','decide','submitToDecision']},
    groups:[...new Set(results.map(r=>r.summary.mode))].map(mode=>
        aggregate(results.filter(r=>r.summary.mode===mode))),
    trials:results.map(r=>r.summary), raw:results.map(r=>r.raw)
  };
  console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
