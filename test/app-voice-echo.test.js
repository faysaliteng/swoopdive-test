'use strict';
// Endpoint regressions with generated PCM, scripted recognition and inert actions.
// The separate native-speech-bench.cjs uses the real local models.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEars } = require('../app/lib/ears');
const { capture, rig, tick } = require('../practice/voice-bench');

const own = 'I am reading the next line.';

async function calibrated(write, preRoll = 300) {
  let now = 0, ready = false;
  const events = [];
  const ears = createEars({
    clock: () => now, profile: { preRoll, partialMs: 300 },
    vad: { accept: samples => Math.abs(samples[0]) > .001, reset() {} },
    write: samples => ready ? write(samples) : 'Open a blank page.',
    emit: m => events.push(m),
  });
  async function frames(n, level) {
    for (let i = 0; i < n; ++i) {
      now += 32;
      ears.hear(new Float32Array(512).fill(level));
      await tick();
    }
  }
  ears.begin('hold', 1);
  await frames(20, .08);
  ears.finish(1);
  await tick();
  assert.ok(events.some(e => e.kind === 'final'));
  events.length = 0;
  ready = true;
  ears.wake(true);
  ears.speaking(own, true);
  return { ears, events, frames };
}

test('overlap excludes earlier playback but keeps the quiet leading consonants', async () => {
  for (const before of [260, 300, 320, 480]) {
    const reads = [];
    const x = await calibrated(samples => {
      if (samples.filter(v => v > .04).length < 4 * 512) return own;
      reads.push(samples);
      return 'Stop';
    }, before);
    await x.frames(18, -.004);
    await x.frames(9, .004);
    await x.frames(18, .08);
    await x.frames(40, 0);
    assert.ok(reads.length > 0);
    assert.ok(!reads[0].some(v => v < -.001), 'old playback must not be reintroduced by pre-roll');
    assert.ok(reads[0].some(v => v > .002 && v < .006), 'retain quieter speech before the onset');
    assert.equal(x.events.filter(e => e.kind === 'stop').length, 1);
  }
});

test('a late decode from before the overlap cannot wake or steer a new turn', async () => {
  let finish;
  const x = await calibrated(samples => samples.some(v => v > .04)
    ? 'Cancel'
    : new Promise(resolve => { finish = resolve; }));
  await x.frames(24, .004);
  assert.equal(typeof finish, 'function');
  await x.frames(8, .08);
  finish('Hey SwoopDive, open settings.');
  await tick();
  await x.frames(12, .08);
  await x.frames(50, 0);
  assert.deepEqual(x.events.filter(e => ['stop', 'wake', 'final'].includes(e.kind)), [
    { kind: 'stop', text: 'Cancel' },
  ]);
});

async function interrupt(transcribe) {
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
    const started = x.at;
    x.transcript = () => transcribe(x.at - started);
    await play(740, .18);
    await play(2200);
    return x.effects;
  } finally { x.voice.close(); }
}

test('ambiguous playback fragments never become commands or stop an active job', async () => {
  for (const text of ['Reading Start', 'Read start', 'IM start', 'reading the start', 'Start.', 'Tart.']) {
    assert.deepEqual(await interrupt(() => text), [], text);
  }
  assert.deepEqual(await interrupt(t => t < 390 ? 'Reading start' : 'Start the timer'), ['Start the timer']);
  assert.deepEqual(await interrupt(() => 'Click start'), ['Click start']);
});

test('a partial stop with an unfinished suffix waits for recognition to settle', async () => {
  assert.deepEqual(await interrupt(t => t < 390 ? 'Stop n' : 'Stop now.'), ['STOP']);
  for (const text of ["don't stop", 'do not stop', 'stop the music', 'say stop']) {
    const effects = await interrupt(() => text);
    assert.ok(!effects.includes('STOP'), text);
  }
});

test('literal dictation stays literal in the presence of playback', async () => {
  const x = await calibrated(samples => samples.some(v => v > .04) ? 'Reading the start' : own);
  x.ears.onward('write');
  await x.frames(24, .004);
  await x.frames(24, .08);
  await x.frames(70, 0);
  assert.deepEqual(x.events.filter(m => m.kind === 'final').map(m => m.text), ['Reading the start']);
  assert.ok(!x.events.some(m => m.kind === 'stop'));
});

test('short ambiguous overlap fragments cannot steer or cancel a running job', async () => {
  for (const text of ["Let's start.", 'Lets start', 'Let us start', 'Let’s start', 'Lick start', 'Lick tart',
    'We canceled', 'We cancelled.', 'We’ve canceled', 'We have cancelled', "We don’t start", 'We do not start']) {
    assert.deepEqual(await interrupt(() => text), [], text);
  }
  for (const text of ['Click start', 'Press start', "Don't start", 'Start the timer', "Let's start the timer",
    'We canceled the meeting', "We don't start before noon"]) {
    assert.deepEqual(await interrupt(() => text), [text], text);
  }
  for (const text of ['Stop', 'Please stop', 'Stop now', 'Cancel', 'Cancel now']) {
    assert.deepEqual(await interrupt(() => text), ['STOP'], text);
  }
  assert.deepEqual(await interrupt(t => t < 390 ? "Let's start" : 'Stop now'), ['STOP']);
  assert.deepEqual(await interrupt(t => t < 390 ? 'Lick start' : 'Click start'), ['Click start']);
  assert.deepEqual(await interrupt(t => t < 390 ? 'We canceled' : 'Cancel'), ['STOP']);
  assert.deepEqual(await interrupt(() => 'Hey SwoopDive, we canceled'), ['we canceled']);
  assert.deepEqual(await interrupt(() => "Hey SwoopDive, let's start"), ["let's start"]);
});

test('dictation preserves short ambiguous playback fragments', async () => {
  for (const text of ["Let's start", 'We canceled', "We don't start"]) {
    const x = await calibrated(samples => samples.some(v => v > .04) ? text : own);
    x.ears.onward('write');
    await x.frames(24, .004);
    await x.frames(24, .08);
    await x.frames(70, 0);
    assert.deepEqual(x.events.filter(m => m.kind === 'final').map(m => m.text), [text]);
    assert.ok(!x.events.some(m => m.kind === 'stop'));
  }
});
test('one continuous stop is not dispatched again as playback hands off to standby',async()=>{
  for(const phase of [3,10,13,22,32]){
    const x=rig('win32',{voiceWake:true},true);
    try{
      x.voice.apply();
      x.voice.spoken(own);
      const frames=async(count,level)=>{
        for(let i=0;i<count;i++){
          x.at+=32;
          x.voice.hear(new Float32Array(512).fill(level));
          await tick();
        }
      };
      x.transcript=()=>own;
      await frames(38,.024);
      await frames(29,0);
      assert.deepEqual(x.effects,[]);
      x.transcript=()=> 'stop';
      await frames(phase,.06);
      // Deliver the actual worker message at a known PCM boundary instead
      // of relying on timer scheduling or on the speed of the test host.
      x.workers[0].ears.speaking(null);
      await frames(32-phase,.06);
      await frames(20,0);
      assert.deepEqual(x.effects,['STOP'],'handoff at chunk '+phase);
      await frames(21,.07);
      await frames(25,0);
      assert.deepEqual(x.effects,['STOP','STOP'],'a separate stop at chunk '+phase);
    }finally{x.voice.close();}
  }
});
