'use strict';
// node practice/handoff-bench.cjs [repeats]
// Real service dispatch and timers, inert tools, scripted inputs, temporary state.
// The artificial barriers below model a busy request. No device or model is used.
require('../test/helpers/seal');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { createHash } = require('node:crypto');
const { setTimeout: delay, setImmediate: tick } = require('node:timers/promises');
const { distribution } = require('../src/latency');
const { createStore } = require('../app/lib/store');
const { createService } = require('../app/lib/service');

const reply = (text = 'Changed. Picture 2, 800×500 pixels.', isError = false) =>
  ({ content: [{ type: 'text', text }], isError });
function gate() {
  let open;
  const wait = new Promise(resolve => { open = resolve; });
  return { wait, open };
}

// Local deterministic tools. The real dispatcher still parses each command,
// runs its access checks and decides whether to route the next instruction.
function desk(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.homedir(), 'handoff-'));
  const store = createStore({ dir });
  store.set({ history: false, logDays: 0 });
  const calls = [], events = [], starts = [], combos = [];
  let interrupts = 0, fronts = 0;
  const core = {
    files: options.files, alike: require('../src/alike'),
    gate: { isBrowser: x => x.name === 'Browser', floorCategory: require('../src/gate').floorCategory },
    createAgent: () => ({ native: { front: async () => ({ front: { name: options.front?.(++fronts) || 'Notes' } }) } }),
  };
  const tools = {
    createBadge: () => ({ hide() {} }),
    createSwoopDiveTools({ createAgent }) {
      createAgent({});
      return {
        async call(name, step = {}) {
          calls.push({ name, step });
          if (name === 'swoopdive_start') starts.push({ at: performance.now(), task: step.task });
          if (step.combo) combos.push(step.combo);
          return await options.tool?.(name, step) || reply();
        },
        async close() {},
      };
    },
  };
  const service = createService({
    core, tools, store, dir, platform: 'darwin', entry: { command: '', args: [], env: {} },
    installed: options.installed || (async () => false), access: { list: options.access || (() => []) },
    interruptVoice() { interrupts++; },
    emit(event) { events.push(event); options.event?.(event); },
    away: options.away, back: options.back, practice: options.practice,
  });
  return {
    service, calls, events, starts, combos, interrupts: () => interrupts,
    async close() { await service.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

const barrierMs = 70;
async function sample(scenario, offset) {
  const reached = gate(), release = gate(), idle = gate();
  let block;
  const x = desk({
    event(e) {
      if (e.kind === 'say' && scenario === 'dictationStop') reached.open();
      if (e.kind === 'idle' && x.starts.length === 2) idle.open();
    },
    front(n) { if (n === 3) reached.open(); },
    tool(name, step) {
      if (step.action === 'scroll') reached.open();
      if (name === 'swoopdive_start' && step.task === 'undo') {
        reached.open();
        return release.wait;
      }
      if (name === 'swoopdive_steps') return reply('Step 1: no control named "Shape"', true);
    },
  });
  const { service } = x;
  const quick = ['queuedStart', 'supersede', 'queueStop'].includes(scenario);
  const task = quick ? 'undo' : {
    dictationStop: 'start dictation', scrollReplace: 'keep scrolling',
    browserStop: 'go to example.com', readingsStop: 'click Shape',
  }[scenario];
  const running = await service.run({ task, spoken: true, readings() { reached.open(); return release.wait; } });
  assert.equal(running.ok, true);
  try {
    await reached.wait;
    await tick(); // allow the tool response to reach its wait state
    if (offset) await delay(offset);
    let elapsed;
    if (quick) {
      const queued = service.say(scenario === 'queuedStart' ? 'redo' : 'copy', { spoken: true });
      await tick();
      const t0 = performance.now();
      if (scenario === 'queuedStart') {
        release.open();
        assert.equal((await queued).did, 'run');
      } else {
        const next = scenario === 'supersede' ? service.say('redo') : service.stop();
        block = setTimeout(release.open, barrierMs);
        assert.equal((await queued).did, 'nothing');
        elapsed = performance.now() - t0;
        assert.equal((await next).ok, true);
      }
      await running.done;
      if (scenario !== 'queueStop') await idle.wait;
      assert.deepEqual(x.combos, scenario === 'queueStop' ? [] : ['cmd+z', 'cmd+shift+z']);
      if (scenario === 'queuedStart') elapsed = x.starts[1].at - t0;
    } else if (scenario === 'scrollReplace') {
      const t0 = performance.now();
      assert.equal((await service.say('new tab')).ok, true);
      await idle.wait;
      elapsed = x.starts[1].at - t0;
      assert.deepEqual(x.combos, ['cmd+t']);
      assert.equal(x.interrupts(), 0);
    } else {
      const t0 = performance.now();
      if (scenario === 'readingsStop') block = setTimeout(() => release.open([]), barrierMs);
      await service.stop();
      await running.done;
      elapsed = performance.now() - t0;
      assert.equal(x.interrupts(), 1);
      assert.deepEqual(x.combos, []);
      assert.ok(!x.calls.some(c => c.step.action === 'type'));
      if (scenario === 'readingsStop') assert.equal(x.calls.filter(c => c.step.steps).length, 1);
    }
    assert.equal(service.busy(), false);
    return Math.round(elapsed * 1000) / 1000;
  } finally {
    clearTimeout(block);
    release.open([]);
    await x.close();
  }
}

async function main() {
  const repeats = Number(process.argv[2] || 20);
  assert.ok(Number.isInteger(repeats) && repeats > 0 && repeats <= 500);
  const samples = Object.fromEntries(['queuedStart', 'queueStop', 'supersede', 'scrollReplace',
    'dictationStop', 'browserStop', 'readingsStop'].map(name => [name, []]));
  const timeout = setTimeout(() => { throw Error('A handoff did not settle.'); }, 10000 + repeats * 2500);
  try {
    for (let i = 0; i < repeats; i++) {
      for (const [scenario, rows] of Object.entries(samples)) rows.push(await sample(scenario, i * 7 % 23));
    }
  } finally { clearTimeout(timeout); }
  const serviceSHA256 = createHash('sha256').update(fs.readFileSync(require.resolve('../app/lib/service'))).digest('hex');
  console.log(JSON.stringify({
    node: process.version, os: process.platform, arch: process.arch, serviceSHA256, repeats,
    method: 'Wall time on a shared host with the real service, inert tools and scripted input. No live AI, UI, audio, browser or device measurements.',
    units: 'ms', clock: 'performance.now', percentiles: 'nearest rank',
    cases: {
      queuedStart: 'Release of blocked shortcut to start of next queued shortcut',
      queueStop: 'Stop to withdrawal of stale shortcut request',
      supersede: 'Newer request to withdrawal of older shortcut request',
      scrollReplace: 'Replacement during paced scrolling to start of next shortcut',
      dictationStop: 'Hard stop of idle dictation to previous job completion',
      browserStop: 'Stop during a browser focus retry to previous job completion',
      readingsStop: 'Stop during alternative speech lookup to previous job completion',
    },
    barrierMs, barrierCases: ['queueStop', 'supersede', 'readingsStop'],
    stats: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, distribution(values)])),
    samples,
  }, null, 2));
}
module.exports = { desk, gate, reply };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
