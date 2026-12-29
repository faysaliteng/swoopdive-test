'use strict';
// An actual in-memory voice controller and turn detector receive deterministic
// frames and a deferred transcript. The mock job records commands, nothing else.
const assert = require('node:assert/strict');
const test = require('node:test');
const bench = require('../practice/voice-bench');
const line = 'I am reading the next line.';

async function lateFollowUp({ rig, tick }, route, tail = 'Do not delete that.') {
  const x = rig('darwin', { voiceWake: true }, true);
  let reads = 0, release;
  const waiting = new Promise(resolve => { release = resolve; });
  async function frames(n, level) {
    for (let i = 0; i < n; ++i) {
      x.at += 32;
      x.voice.hear(new Float32Array(512).fill(level));
      await tick();
    }
  }
  try {
    x.voice.apply();
    x.transcript = () => 'Open a blank page.';
    x.voice.begin({ mode: 'hold', from: 'win' });
    await frames(20, .1);
    await x.voice.done();
    await frames(9, 0);
    assert.deepEqual(x.effects, ['Open a blank page.']);
    x.effects.length = 0;
    x.voice.spoken(line);
    x.transcript = samples => {
      if (!samples.some(v => v > .04)) return line;
      reads++;
      if (reads === 1) return 'Do not';
      return waiting;
    };
    await frames(26, .014);
    await frames(7, .1);
    await frames(4, .014);
    await frames(10, .1);
    await frames(2, 0);
    assert.equal(reads, 2);
    assert.deepEqual(x.effects, []);
    if (route === 'ended') x.voice.aloud({ kind: 'ended', status: 'stopped' });
    if (route === 'interrupt' || route === 'replacement') x.voice.interrupt();
    if (route === 'replacement') {
      await x.voice.act('Open another blank page.');
      assert.deepEqual(x.effects, ['Open another blank page.']);
      x.effects.length = 0;
      x.voice.spoken('The new page is ready.');
    }
    release(tail);
    await tick();
    await frames(68, 0);
    return x.effects.slice();
  } finally {
    x.voice.close();
    assert.equal(x.holds, 0);
  }
}

async function queuedFollowUp({ rig, tick }) {
  const x = rig('darwin', { voiceWake: true }, false);
  try {
    x.voice.apply();
    const worker = x.workers[0], speaking = [];
    const post = worker.postMessage;
    worker.postMessage = m => { if (m.op === 'speaking') speaking.push(m.args); post.call(worker, m); };
    worker.send({ kind: 'ready' });
    await x.voice.act('Open a blank page.');
    x.voice.spoken(line);
    x.voice.interrupt();
    await x.voice.act('Open another blank page.');
    x.voice.spoken('The new page is ready.');
    assert.deepEqual(x.effects, ['Open a blank page.', 'Open another blank page.']);
    x.effects.length = 0;
    assert.equal(speaking.length, 2);
    for (const [i, words] of ['Do not delete that.', 'Open the calendar.'].entries()) {
      const id = 'reply-' + i;
      worker.send({ kind: 'wake', id, free: true, replyRevision: speaking[i][3] });
      worker.send({ kind: 'final', id, text: words });
      await tick();
    }
    return x.effects.slice();
  } finally {
    x.voice.close();
    assert.equal(x.holds, 0);
  }
}


test('automatic playback follow-ups cannot survive an interruption before the wake', async () => {
  assert.deepEqual(await lateFollowUp(bench, 'no-interrupt'), ['Do not delete that.']);
  for (const route of ['interrupt', 'ended', 'replacement']) {
    assert.deepEqual(await lateFollowUp(bench, route), [], route);
  }
  assert.deepEqual(await queuedFollowUp(bench), ['Open the calendar.']);
});

test('a late standalone spoken stop still reaches the local stop handler', async () => {
  for (const text of ['Stop', 'Cancel', 'Stopp', 'Arrête', 'Cancela']) {
    assert.deepEqual(await lateFollowUp(bench, 'interrupt', text), ['STOP'], text);
  }
});
