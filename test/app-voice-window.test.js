'use strict';
// Synthetic frames and scripted transcripts. No microphone or system action.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEars } = require('../app/lib/ears');
const { rig, capture, tick } = require('../practice/voice-bench');

const own = 'I am reading the next line.';
function stream(write, preRoll = 300) {
  let at = 0;
  const events = [];
  const ears = createEars({
    clock: () => at, profile: { preRoll, partialMs: 300 },
    vad: { accept: f => f[0] > .01, reset() {} },
    write, emit: event => events.push(event),
  });
  async function frames(n, level) {
    for (let i = 0; i < n; i++) {
      at += 32;
      ears.hear(new Float32Array(512).fill(level));
      await tick();
    }
  }
  return { ears, events, frames };
}
async function playback(write, preRoll) {
  let ready = false;
  const x = stream(pcm => ready ? write(pcm) : 'Open a blank page.', preRoll);
  x.ears.begin('hold', 1);
  await x.frames(20, .1);
  x.ears.finish(1);
  await tick();
  assert.ok(x.events.some(e => e.kind === 'final'));
  x.events.length = 0;
  ready = true;
  x.ears.wake(true);
  x.ears.speaking(own, true);
  return x;
}

test('overlapping stop and cancel prefixes keep the rest of a longer request', async () => {
  for (const [prefix, request] of [['Stop', 'Stop the music'], ['Cancel', 'Cancel my appointment']]) {
    const x = rig('darwin', { voiceWake: true }, true);
    const play = capture(x, 16000);
    try {
      x.voice.apply();
      x.transcript = () => 'Open a blank page.';
      x.voice.begin({ mode: 'hold', from: 'win' });
      await play(640, .18);
      x.voice.done();
      await play(300);
      assert.deepEqual(x.effects, ['Open a blank page.']);
      x.effects.length = 0;
      x.voice.spoken(own);
      x.transcript = () => own;
      await play(832, .02);
      const start = x.at;
      x.transcript = () => x.at - start < 420 ? prefix : request;
      await play(740, .18);
      await play(1800);
      assert.deepEqual(x.effects, [], request);
      assert.equal(x.events.filter(e => e.kind === 'hush').length, 1);
    } finally { x.voice.close(); }
  }
});

test('a calibrated stop over continuous playback gets one complete word and uniform model padding', async () => {
  for (const preRoll of [260, 300, 320, 480]) {
    const reads = [];
    const x = await playback(pcm => {
      if (!pcm.some(v => v > .04)) return own;
      reads.push(pcm);
      return 'Stop';
    }, preRoll);
    await x.frames(26, .014);
    await x.frames(7, .1);
    assert.deepEqual(x.events, [{ kind: 'over', on: true }]);
    // Playback remains above the scripted VAD threshold.
    await x.frames(4, .014);
    assert.deepEqual(x.events.at(-1), { kind: 'stop', text: 'Stop' });
    assert.equal(reads.length, 1);
    assert.equal(reads[0].findIndex(v => v > .01), 4800);
    assert.equal(reads[0].findIndex(v => v > .04), 8000);
  }
});

test('a slow stale playback read cannot defer the next foreground stop', async () => {
  let release;
  const x = await playback(pcm => pcm.some(v => v > .04)
    ? 'Cancel'
    : new Promise(resolve => { release = resolve; }));
  await x.frames(54, .014);
  await x.frames(7, .1);
  release('Hey SwoopDive, do something.');
  await tick();
  await x.frames(4, .014);
  assert.deepEqual(x.events, [{ kind: 'over', on: true }, { kind: 'stop', text: 'Cancel' }]);
});

test('a short or absent echo lead cannot expose a stop prefix before its scope', async () => {
  for (const lead of [0, 4, 8, 24, 26, 30]) {
    for (const phrase of ['Stop the music', 'Cancel my appointment', 'Stop now', 'Cancel']) {
      const x = await playback(pcm => {
        const loud = pcm.filter(v => v > .04).length;
        if (!loud) return own;
        // A later wake turn may hold just the end of the phrase. Its
        // samples represent the suffix, not a second spoken prefix.
        if (!pcm.some(v => v > .09)) return phrase.split(' ').pop();
        return loud < 14 * 512 ? phrase.split(' ')[0] : phrase;
      });
      await x.frames(lead, .014);
      await x.frames(10, .1);
      await x.frames(13, .075);
      await x.frames(20, 0);
      assert.deepEqual(x.events.filter(e => e.kind === 'stop'), [{ kind: 'stop', text: phrase }]);
    }
  }
});

test('later recognition of a correction retains the complete microphone profile', async () => {
  for (const preRoll of [260, 320, 480]) {
    const padding = [];
    const x = await playback(pcm => {
      if (!pcm.some(v => v > .04)) return own;
      padding.push(pcm.findIndex(v => v > .01));
      return padding.length === 1 ? "Don't start" : "We don't start";
    }, preRoll);
    await x.frames(26, .014);
    await x.frames(7, .1);
    await x.frames(4, .014);
    await x.frames(10, .1);
    await x.frames(18, 0);
    assert.deepEqual(padding, [4800, preRoll * 16]);
    assert.deepEqual(x.events.filter(m => ['wake', 'stop', 'final'].includes(m.kind)), []);
  }
});
