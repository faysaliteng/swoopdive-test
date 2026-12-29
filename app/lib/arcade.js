'use strict';

/** A recognized request offers a choice. Only a separate, focused settings
 * action can open a fresh private Brave window. Neither the provider nor a web page
 * can supply a URL, executable, coordinates, keys or arguments. */
const path = require('node:path');
const SPEEDS = ['Slug', 'Worm', 'Python'];
const goals = [10, 30, 50, 100, 200, 250, 300, 312];
const labels = new Set([
  'target reached', 'time limit', 'no safe move', 'no board', 'board stalled',
  'board discontinuity', 'board no longer visible', 'stale frame', 'stopped',
  'keyboard takeover', 'mouse takeover', 'window changed', 'closed', 'minimized',
  'focus lost', 'capture timeout', 'start timeout', 'load timeout', 'navigation failed',
  'navigation blocked', 'unexpected page', 'unexpected navigation', 'policy unavailable',
  'menu not recognized', 'renderer ended', 'no game pixels', 'missing view',
  'device control unavailable','screen recording unavailable','open Brave first',
  'private window unavailable','play area unavailable','capture unavailable','turn not confirmed',
  'dispatch refused', 'cannot select level', 'pixel buffer failed', 'parent closed',
]);

function snakeRequest(text) {
  if (typeof text !== 'string' || text.length > 200) return false;
  const t = text.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g,' ');
  return /^(?:(?:can|could|will|would) you )?(?:please )?(?:play|start|win(?: at)?) (?:the |this |a game of )?(?:snake(?: game)?|playsnake\.org)(?: on playsnake\.org)?(?: (?:and (?:try to )?win(?: it)?|for me|please|now))?$/.test(t);
}

function createArcade({
  platform = process.platform,
  executable = process.execPath,
  spawn = require('node:child_process').spawn,
  available = require('node:fs').existsSync,
  notify = () => {}, show = () => {}, busy = () => false,
} = {}) {
  const file = path.join(path.dirname(executable), 'swoopdive-play');
  const supported = () => platform === 'darwin' && path.isAbsolute(file) && available(file);
  let live = null;
  let latest = null;
  const active = () => !!live;
  const state = () => ({ supported: supported(), running: active(), ...latest });
  const update = () => notify(state());
  function offer(text) {
    if (!snakeRequest(text) || !supported() || busy()) return null;
    show();
    return { ok: true, did: 'plan', why: active() ? 'Snake is already running.' : 'Choose a speed and press Start in the Snake panel.' };
  }
  function stop(reason = 'stopped') {
    const run = live;
    if (!run || run.stopped) return;
    run.stopped = true;
    clearTimeout(run.timer);
    latest = { ...latest, result: reason, stopping: true };
    // Do not admit a second window until the old child has exited.
    try { run.child.kill('SIGTERM'); } catch (_) {}
    if (live === run) {
      run.timer = setTimeout(() => {
        if (live === run) { try { run.child.kill('SIGKILL'); } catch (_) {} }
      }, 400);
      run.timer.unref?.();
      update();
    }
  }
  const bounded = (x, hi) => Number.isSafeInteger(x) && x >= 0 && x <= hi;
  function message(run, data) {
    if (run !== live || run.stopped || run.final) return;
    if (!data || !bounded(data.apples,312) || !bounded(data.length,315)) return stop('invalid helper report');
    const end = data.result !== undefined;
    const moves = end ? data.steps : data.step;
    if (!bounded(moves,50000) || (end ? data.step : data.steps) !== undefined ||
        data.apples < latest.food || moves < latest.moves) return stop('invalid helper report');
    const progress = { level: run.level, goal: run.goal, food: data.apples, length: data.length, moves };
    // A Brave session cannot drop its phase and finish as a legacy web view.
    if (data.brave !== undefined || latest.brave || data.camera !== undefined) {
      if (!['permissions','opening','private','address','typed','website','menu','playing'].includes(data.brave) ||
          (data.brave !== 'playing' && moves !== 0) || data.apples > moves ||
          (moves === 0 ? data.length !== 0 : data.length < 2) ||
          data.length < latest.length) return stop('invalid helper report');
      progress.brave = data.brave;
    }
    if (end) {
      if (!labels.has(data.result) || data.speed !== SPEEDS[run.level] || data.local !== true ||
          !bounded(data.confirmedTurns,50000) || !bounded(data.wrongTurns,50000) ||
          !bounded(data.arrowPairs,50000) || typeof data.pendingTurn !== 'boolean' ||
          data.confirmedTurns + data.wrongTurns + Number(data.pendingTurn) !== data.arrowPairs ||
          (data.result === 'target reached' && progress.food < run.goal)) return stop('invalid helper report');
      if (progress.brave) {
        // Rust needs a baseline frame before the first measured move. Each
        // move can count at most one pickup. Growth may lag by one tick.
        // Brave stops on a missed turn and checks the goal before dispatch.
        if (data.arrowPairs > moves || (data.result === 'target reached' &&
            (progress.brave !== 'playing' || data.apples !== run.goal ||
             data.length < data.apples + 2 || data.length > data.apples + 3 ||
             data.pendingTurn || data.wrongTurns !== 0 || data.arrowPairs >= moves ||
             !bounded(data.validatedFrames,500000) || data.validatedFrames <= moves ||
             !bounded(data.captures,60000) || data.captures < Math.min(data.validatedFrames,60000) ||
             (data.rejected !== undefined && data.rejected !== 0)))) return stop('invalid helper report');
        const timings={};
        const samples={captureMs:data.captures,policyMs:data.captures,dispatchMs:data.arrowPairs,
          captureToKeyMs:data.arrowPairs,nextChangeMs:data.confirmedTurns};
        for (const k of Object.keys(samples)){
          const d=data[k];
          if (d && bounded(d.n,60000) && d.n>0 && d.n===samples[k] &&
              [d.p50,d.p95,d.p99].every(t=>Number.isFinite(t)&&t>=0&&t<10000) && d.p50<=d.p95 && d.p95<=d.p99)
            timings[k]={n:d.n,p50:d.p50,p95:d.p95,p99:d.p99};
        }
        if (timings.captureToKeyMs) progress.p95=timings.captureToKeyMs.p95;
        if (bounded(data.camera?.complete,500000)) {
          progress.camera={complete:data.camera.complete};
          for (const k of ['unrecognized','replaced']) {
            if (bounded(data.camera[k],data.camera.complete)) progress.camera[k]=data.camera[k];
          }
        }
        for (const k of ['discarded','unknown','rejected','validatedFrames','wrongTurns']) {
          if (bounded(data[k],500000)) progress[k]=data[k];
        }
        // Swift caps timing storage at 60,000. Rust counts all valid frames.
        if (bounded(data.captures,60000)) progress.captures=data.captures;
        if (bounded(data.skippedSteps,2*Math.max(0,moves-1))) progress.skippedSteps=data.skippedSteps;
        progress.pendingTurn=data.pendingTurn;
        progress.timings=timings;
      } else {
        const p95 = data.captureToKeyMs?.p95;
        if (Number.isFinite(p95) && p95 >= 0 && p95 < 10000) progress.p95 = p95;
      }
      Object.assign(progress,{ result: data.result, confirmed: data.confirmedTurns, turns: data.arrowPairs });
      run.final = true;
    }
    latest = progress;
    update();
  }
  function start(p) {
    if (!supported()) return { ok:false, error:'The native Mac practice helper is unavailable.' };
    if (live || busy()) return { ok:false, error:'Finish the current activity before starting Snake.' };
    if (!p || p.confirmed !== true || !bounded(p.level,2) || !goals.includes(p.goal))
      return { ok:false, error:'Choose a listed speed and goal, then press Start.' };
    const seconds = p.goal > 200 ? 900 : 600;
    let child;
    const env = { PATH:'/usr/bin:/bin:/usr/sbin:/sbin' };
    for (const k of ['HOME','TMPDIR','LANG','CFFIXED_USER_HOME']) if (process.env[k]) env[k] = process.env[k];
    try {
      child = spawn(file, [String(p.level),String(seconds),String(p.goal)],
        { shell:false, stdio:['ignore','pipe','ignore'],env });
    } catch (_) { return { ok:false,error:'Could not start the native Mac practice helper.' }; }
    const run = live = { child, level:p.level,goal:p.goal,stopped:false,final:false };
    latest = { level:p.level, goal:p.goal, food:0, moves:0, length:0 };
    const close = () => {
      if (live !== run) return;
      clearTimeout(run.timer);
      live = null;
      latest = { ...latest, stopping:false, result:latest.result || 'helper exited' };
      update();
    };
    child.once('error', () => {
      if (!child.pid) close();
      else if (live === run) stop('helper failed');
    });
    child.once('close', close);
    let line = '';
    child.stdout.on('error', () => { if (live === run) stop('helper failed'); });
    child.stdout.on('data', chunk => {
      if (live !== run || run.stopped || run.final) return;
      if (chunk.length > 65536) return stop('invalid helper report');
      line += chunk.toString('utf8');
      let n;
      while ((n = line.indexOf('\n')) !== -1) {
        if (n > 8192) return stop('invalid helper report');
        try { message(run, JSON.parse(line.slice(0,n))); } catch (_) { return stop('invalid helper report'); }
        line = line.slice(n+1);
      }
      if (line.length>8192) stop('invalid helper report');
    });
    run.timer = setTimeout(() => { if (live===run) stop('time limit'); },(seconds+25)*1000);
    run.timer.unref?.();
    update();
    return {ok:true, ...state()};
  }
  return { offer, active, start, stop, state };
}
module.exports = { createArcade, snakeRequest };
