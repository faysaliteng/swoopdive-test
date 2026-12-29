'use strict';
// Synthetic reproducer for an automatic multi-word playback request whose
// final revision collapses to a possible clipped prefix.
const assert = require('node:assert/strict');
const test = require('node:test');
const bench = require('../practice/voice-bench');
const own = 'I am reading the next line.';
async function clipped({ rig, tick }, prefix, final, profile = 'headset') {
  const x = rig('darwin', { voiceWake: true, micProfile: profile }, true);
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
    x.voice.spoken(own);
    x.transcript = samples => {
      if (!samples.some(v => v > .04)) return own;
      ++reads;
      return reads === 1 ? prefix : reads === 2 ? waiting : final;
    };
    await frames(26, .014);
    await frames(7, .1);
    await frames(4, .014);
    await frames(10, .1);
    await frames(2, 0);
    assert.equal(reads, 2);
    assert.deepEqual(x.effects, []);
    release(prefix);
    await tick();
    await frames(68, 0);
    assert.ok(reads >= 3);
    return x.effects.slice();
  } finally { x.voice.close(); assert.equal(x.holds, 0); }
}


test('a late clipped first word cannot become a new automatic instruction', async () => {
  for (const [prefix, tail] of [['Start Line', 'STAR'], ['Open line', 'Ope']]) {
    assert.deepEqual(await clipped(bench, prefix, tail), []);
  }
});

test('completing a word, revising a request or explicitly calling still works', async () => {
  for (const [prefix, tail, expected] of [
    ['Open calendar', 'Open', 'Open'],
    ['Google calendar', 'Go', 'Go'],
    ['Star this', 'Star', 'Star'],
    ['Start Line', 'No', 'No'],
    ['Start Line', 'Star it', 'Star it'],
    ['Start Line', 'Open the calendar', 'Open the calendar'],
    ['Start Line', 'Start the timer', 'Start the timer'],
    ['Start Line', 'Hey SwoopDive, star', 'star'],
    ['Click start', 'Click start', 'Click start'],
  ]) assert.deepEqual(await clipped(bench, prefix, tail), [expected]);
  for (const stop of ['Stop', 'Cancel', 'Stopp', 'Arrête', 'Do not send it']) {
    assert.deepEqual(await clipped(bench, 'Start Line', stop), ['STOP'], stop);
  }
});

test('a short held-button correction bypasses playback ambiguity checks', async () => {
  for (const word of ['Star', 'Go', 'Undo']) {
    const x = bench.rig('darwin', { voiceWake: true }, true);
    try {
      x.voice.apply();
      x.transcript = () => word;
      x.voice.begin({ mode: 'hold', from: 'win' });
      for (let i = 0; i < 29; ++i) {
        if (i === 20) await x.voice.done();
        x.at += 32;
        x.voice.hear(new Float32Array(512).fill(i < 20 ? .1 : 0));
        await bench.tick();
      }
      assert.deepEqual(x.effects, [word], word);
    } finally { x.voice.close(); assert.equal(x.holds, 0); }
  }
});
