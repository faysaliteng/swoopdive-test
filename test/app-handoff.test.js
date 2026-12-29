'use strict';
require('./helpers/seal');
const test = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');
const { desk, gate, reply } = require('../practice/handoff-bench.cjs');

// Contract checks use event turns rather than thresholds on a busy runner.
async function oneTurn(promise, message) {
  let settled = false;
  promise.then(() => { settled = true; }, () => { settled = true; });
  await tick();
  assert.ok(settled, message);
  return promise;
}

test('stop wakes idle dictation and browser retries without typing', async () => {
  for (const task of ['start dictation', 'go to example.com']) {
    const waiting = gate();
    const x = desk({
      event(e) { if (e.kind === 'say') waiting.open(); },
      front(n) { if (n === 3) waiting.open(); },
    });
    try {
      const job = await x.service.run({ task });
      await waiting.wait;
      await tick();
      await x.service.stop();
      await oneTurn(job.done, task);
      assert.equal(x.service.busy(), false);
      assert.equal(x.interrupts(), 1);
      assert.deepEqual(x.combos, []);
      assert.ok(!x.calls.some(c => c.step.action === 'type'));
    } finally { await x.close(); }
  }
});

test('a scroll replacement starts in the same event turn after the stop completes', async () => {
  const started = gate(), stopping = gate(), release = gate();
  const x = desk({
    tool(name, step) {
      if (step.action === 'scroll') started.open();
      if (name === 'swoopdive_stop') { stopping.open(); return release.wait; }
    },
  });
  try {
    await x.service.say('keep scrolling');
    await started.wait;
    await tick();
    const next = x.service.say('new tab');
    await stopping.wait;
    await tick();
    assert.equal(x.starts.length, 1, 'never bypass an active stop call');
    release.open();
    await oneTurn(next, 'the scroll timer must not hold the replacement');
    assert.deepEqual(x.combos, ['cmd+t']);
    assert.equal(x.interrupts(), 0);
  } finally { release.open(); await x.close(); }
});

test('superseded and revoked commands settle while the active tool is blocked', async () => {
  const started = gate(), release = gate();
  const x = desk({
    tool(name, step) {
      if (name === 'swoopdive_start' && step.task === 'undo') { started.open(); return release.wait; }
    },
  });
  try {
    const job = await x.service.run({ task: 'undo' });
    await started.wait;
    const older = x.service.say('copy');
    await tick();
    const newer = x.service.say('redo');
    assert.equal((await oneTurn(older, 'superseded')).did, 'nothing');
    await x.service.stop();
    assert.equal((await oneTurn(newer, 'revoked')).did, 'nothing');
    assert.ok(x.service.busy(), 'the real action is still outstanding');
    release.open();
    await job.done;
    assert.deepEqual(x.combos, []);
    assert.equal(x.starts.length, 1);
  } finally { release.open(); await x.close(); }
});

test('a fresh command after Stop cannot enter the previous dictation', async () => {
  const writing = gate(), release = gate(), ready = gate();
  const x = desk({
    event(e) { if (e.kind === 'say') ready.open(); },
    tool(name, step) { if (step.action === 'type') { writing.open(); return release.wait; } },
  });
  try {
    const job = await x.service.run({ task: 'start dictation' });
    await ready.wait;
    await x.service.say('First sentence.');
    await writing.wait;
    await x.service.stop();
    const next = x.service.say('undo');
    await tick();
    assert.equal(x.starts.length, 1);
    release.open();
    await job.done;
    assert.equal((await next).did, 'run');
    await tick();
    assert.deepEqual(x.combos, ['cmd+z']);
    assert.deepEqual(x.calls.filter(c => c.step.action === 'type').map(c => c.step.text), ['First sentence.']);
  } finally { release.open(); await x.close(); }
});

test('a graceful dictation stop still flushes accepted pieces before returning', async () => {
  const ready = gate(), writing = gate(), release = gate();
  const x = desk({
    event(e) { if (e.kind === 'say') ready.open(); },
    tool(name, step) { if (step.action === 'type') { writing.open(); return release.wait; } },
  });
  try {
    const job = await x.service.run({ task: 'start dictation' });
    await ready.wait;
    await x.service.say('One');
    await writing.wait;
    await x.service.say('Two');
    let finished = false;
    const stopping = x.service.say('stop dictating').then(r => { finished = true; return r; });
    await tick();
    assert.equal(finished, false);
    release.open();
    await stopping;
    await job.done;
    assert.deepEqual(x.calls.filter(c => c.step.action === 'type').map(c => c.step.text), ['One', ' Two']);
  } finally { release.open(); await x.close(); }
});

test('stopping an optional speech lookup releases the job and ignores late alternatives', async () => {
  const started = gate(), release = gate();
  const x = desk({
    tool(name) { if (name === 'swoopdive_steps') return reply('Step 1: no control named "Shape"', true); },
  });
  try {
    const job = await x.service.run({
      task: 'click Shape', spoken: true, readings() { started.open(); return release.wait; },
    });
    await started.wait;
    await x.service.stop();
    await oneTurn(job.done, 'readings must not delay cancellation');
    await x.service.say('undo');
    release.open(['click Shapes']);
    await tick();
    assert.equal(x.calls.filter(c => c.step.steps).length, 1);
    assert.deepEqual(x.combos, ['cmd+z']);
  } finally { release.open([]); await x.close(); }
});

test('only the newest shortcut inherits the hidden window, with access rechecked', async () => {
  for (const deny of [false, true]) {
    const release = gate(), started = gate(), windows = [];
    let blocked = false;
    const x = desk({
      tool(name, step) { if (name === 'swoopdive_start' && step.task === 'undo') { started.open(); return release.wait; } },
      access: () => blocked ? [{ name: 'Test permission', needed: true, on: false }] : [],
      away: async opts => windows.push(opts?.handoff ? 'recheck' : 'hide'),
      back: () => windows.push('restore'),
    });
    try {
      const job = await x.service.run({ task: 'undo' });
      await started.wait;
      const older = x.service.say('copy');
      const newer = x.service.say('redo');
      await tick();
      blocked = deny;
      release.open();
      assert.equal((await older).did, 'nothing');
      await job.done;
      const result = await newer;
      await tick();
      assert.equal(result.ok, !deny);
      if (deny) assert.equal(result.needsAccess, true);
      assert.deepEqual(x.combos, deny ? ['cmd+z'] : ['cmd+z', 'cmd+shift+z']);
      assert.deepEqual(windows, deny ? ['hide', 'restore'] : ['hide', 'recheck', 'restore']);
    } finally { release.open(); await x.close(); }
  }
});

test('Stop during the idle event restores the window without starting the queued job', async () => {
  const release = gate(), started = gate(), windows = [];
  const x = desk({
    tool(name, step) { if (name === 'swoopdive_start' && step.task === 'undo') { started.open(); return release.wait; } },
    event(e) { if (e.kind === 'idle') void x.service.stop(); },
    away: async () => windows.push('hide'), back: () => windows.push('restore'),
  });
  try {
    const job = await x.service.run({ task: 'undo' });
    await started.wait;
    const next = x.service.say('copy');
    await tick();
    release.open();
    await job.done;
    assert.equal((await next).did, 'nothing');
    assert.deepEqual(x.combos, ['cmd+z']);
    assert.deepEqual(windows, ['hide', 'restore']);
  } finally { release.open(); await x.close(); }
});

test('a command during a graceful dictation flush cannot be typed into the old target', async () => {
  const ready = gate(), writing = gate(), release = gate();
  const x = desk({
    event(e) { if (e.kind === 'say') ready.open(); },
    tool(name, step) { if (step.action === 'type') { writing.open(); return release.wait; } },
  });
  try {
    const job = await x.service.run({ task: 'start dictation' });
    await ready.wait;
    await x.service.say('Typing');
    await writing.wait;
    const finish = x.service.say('stop dictating');
    const next = x.service.say('undo');
    await tick();
    assert.equal(x.starts.length, 1);
    release.open();
    await finish;
    await job.done;
    assert.equal((await next).did, 'run');
    await tick();
    assert.deepEqual(x.calls.filter(c => c.step.action === 'type').map(c => c.step.text), ['Typing']);
    assert.deepEqual(x.combos, ['cmd+z']);
  } finally { release.open(); await x.close(); }
});

test('the previous stop acknowledgement remains a barrier even if the last action finishes first', async () => {
  const finishing = gate(), lastAction = gate(), stopped = gate();
  const x = desk({
    tool(name) {
      if (name === 'swoopdive_finish') { finishing.open(); return lastAction.wait; }
      if (name === 'swoopdive_stop') return stopped.wait;
    },
  });
  try {
    const job = await x.service.run({ task: 'undo' });
    await finishing.wait;
    const stop = x.service.stop();
    const next = x.service.say('redo');
    await tick();
    lastAction.open();
    await tick();
    assert.equal(x.starts.length, 1, 'a late stop must never land in the next job');
    stopped.open();
    await stop;
    await job.done;
    assert.equal((await next).did, 'run');
    await tick();
    assert.deepEqual(x.combos, ['cmd+z', 'cmd+shift+z']);
  } finally { lastAction.open(); stopped.open(); await x.close(); }
});

test('a local practice request goes only to the idle offer hook and Stop takes effect synchronously', async () => {
  let active = false;
  const offered = [], stopped = [];
  const x = desk({
    practice: {
      offer(t) {
        offered.push(t);
        if (t !== 'play snake') return null;
        active = true;
        return { ok: true, did: 'plan', why: 'Review the local practice page.' };
      },
      active: () => active,
      stop() { if (active) stopped.push('stop'); active = false; },
    },
  });
  try {
    assert.equal((await x.service.say('play snake', { spoken: true })).did, 'plan');
    assert.equal(x.starts.length, 0);
    const halt = x.service.say('Stop', { spoken: true });
    assert.equal(active, false, 'no event turn or provider response required');
    assert.equal((await halt).did, 'stop');
    assert.equal((await x.service.call('tell', { text: 'play snake' })).did, 'plan');
    assert.equal((await x.service.stop()).ok, true);
    assert.deepEqual(stopped, ['stop', 'stop']);
    assert.deepEqual(offered, ['play snake', 'play snake']);
    assert.equal(x.interrupts(), 2);
    const onlyText = await x.service.run({ task: 'start dictation' });
    await tick();
    assert.equal((await x.service.say('play snake')).did, 'write');
    await x.service.say('stop dictating');
    await onlyText.done;
    assert.deepEqual(offered, ['play snake', 'play snake']);
  } finally { await x.close(); }
});

test('pending attachments exclude practice offers', async () => {
  let offered = 0;
  const x = desk({
    practice: { offer() { offered++; return { ok: true, did: 'plan' }; } },
    files: {
      MOST: 4, gather: async () => ({ files: [{ id: 'one', name: 'one.txt', path: 'one.txt', kind: 'text' }], why: [] }),
      about: () => 'file', shown: () => 'file',
    },
  });
  try {
    const added = await x.service.call('addFiles', { paths: ['one.txt'] });
    assert.equal(added.ok, true, added.error);
    assert.equal(x.service.holds(), true);
    const r = await x.service.say('play snake');
    assert.equal(r.needsKey, true);
    assert.equal(offered, 0);
    assert.equal(x.service.holds(), true);
  } finally { await x.close(); }
});

test('while focus returns, early dictation stays literal and a hard stop can discard it', async () => {
  for (const canceled of [false, true]) {
    const focus = gate(), typed = gate();
    const x = desk({
      away: () => focus.wait,
      tool(name, step) { if (step.action === 'type') typed.open(); },
    });
    try {
      const job = await x.service.run({ task: 'start dictation' });
      const piece = x.service.say('undo');
      await tick();
      assert.equal(x.calls.length, 0);
      if (canceled) await x.service.stop();
      focus.open();
      assert.equal((await piece).did, 'write');
      if (!canceled) { await typed.wait; await x.service.say('stop dictating'); }
      await job.done;
      assert.deepEqual(x.calls.filter(c => c.step.action === 'type').map(c => c.step.text), canceled ? [] : ['undo']);
      assert.deepEqual(x.combos, []);
    } finally { focus.open(); await x.close(); }
  }
});
