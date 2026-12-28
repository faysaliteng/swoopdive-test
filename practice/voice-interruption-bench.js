'use strict';
const assert = require('node:assert/strict');
const {rig, capture} = require('./voice-bench');
const {distribution} = require('../src/latency');

async function run() {
  const results = [];
  for (const profile of ['balanced', 'soft', 'noisy', 'headset']) {
    const duck = [], hush = [], cpu = [];
    let stale = 0;
    for (const rate of [16000, 44100, 48000]) for (let phase = 0; phase < 32; ++phase) {
      const x = rig('darwin', {voiceWake: true, micProfile: profile}, true);
      const play = capture(x, rate);
      try {
        x.voice.apply();
        x.transcript = () => 'open it';
        x.voice.begin({mode: 'hold', from: 'win'});
        await play(640, .07);
        x.voice.done();
        await play(320);
        x.voice.spoken('reading this page');
        const onset = x.at + Math.round(rate * phase / 1000) * 1000 / rate;
        await play(phase);
        x.transcript = () => 'stop';
        const start = performance.now();
        await play(720, .08);
        cpu.push(performance.now() - start);
        const first = x.events.find(e => e.kind === 'duck' && e.on);
        const stopped = x.events.find(e => e.kind === 'hush');
        assert.deepEqual(x.effects, ['open it', 'STOP']);
        assert.ok(first && stopped && stopped.at >= first.at);
        duck.push(first.at - onset);
        hush.push(stopped.at - onset);
        stale += Number(x.events.some(e => e.kind === 'duck' && e.on && e.at > stopped.at));
      } finally { x.voice.close(); }
    }
    results.push({profile, duck: distribution(duck), hush: distribution(hush), stale,
      replay720WallMs: distribution(cpu)});
  }
  console.log(JSON.stringify({mode: 'synthetic PCM, substitute VAD and recognition',
    rates: [16000, 44100, 48000], onsetPhaseMs: '0..31', latencyClock: 'sample ms',
    wallClock: 'performance.now, synthetic replay only', results}));
}
run().catch(error => { console.error(error); process.exitCode = 1; });
