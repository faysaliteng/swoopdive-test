'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {createMouth} = require('../app/lib/mouth');

function renderer() {
  const src = fs.readFileSync(path.join(__dirname, '../app/ui/app.js'), 'utf8');
  const spoken = [], audio = [], reports = [];
  const gain = {value: 1, setTargetAtTime(v) { this.value = v; }};
  const env = {
    aloud: false, glow() {}, setTimeout() {}, api: {call: (...args) => reports.push(args)},
    SpeechSynthesisUtterance: class {},
    speechSynthesis: {getVoices: () => [], pending: false, speak: u => spoken.push(u),
      pause() {}, resume() {}, cancel() { spoken.at(-1)?.onerror?.(); }},
    AudioContext: class {
      currentTime = 0;
      resume() {}
      createGain() { return {gain, connect() {}}; }
      createBuffer() { return {duration: .1, copyToChannel() {}}; }
      createBufferSource() {
        const s = {connect() {}, start() {}, stop() { this.stopped = true; }};
        audio.push(s);
        return s;
      }
    }
  };
  vm.runInNewContext(src.slice(src.indexOf('function event(e)'), src.indexOf('let talking = false;')), env);
  return {send: env.event, spoken, audio, gain, reports};
}
const line = {kind: 'speak', text: 'Test', lang: 'en'};
const pcm = {kind: 'sound', samples: [0], rate: 16000, last: true};

test('voice output discards synchronous and delayed cancellation callbacks', () => {
  const {send, spoken, audio, reports} = renderer();
  send(line);
  send(pcm);
  const stale = [spoken[0].onend, audio[0].onended];
  send({kind: 'hush'});
  assert.equal(audio[0].stopped, true);
  assert.equal(reports.length, 0);
  send(line);
  stale.forEach(f => f());
  assert.equal(reports.length, 0);
  spoken[1].onend();
  spoken[1].onerror();
  assert.equal(reports.length, 1);
});

test('voice output honors ducking before the first PCM block and waits for both queues', () => {
  const {send, spoken, audio, gain, reports} = renderer();
  send({kind: 'duck', on: true});
  send(pcm);
  assert.equal(gain.value, .1);
  send({kind: 'duck', on: false});
  assert.equal(gain.value, 1);
  send(line);
  send(line);
  spoken[0].onend();
  audio[0].onended();
  assert.equal(reports.length, 0);
  spoken[1].onerror();
  assert.equal(reports.length, 1);
});

test('offline synthesis for a call cannot suppress the final playback marker', async () => {
  const events = [];
  let receive;
  const mouth = createMouth({
    store: {settings: () => ({talkTone: 'natural', talkSpeed: 1})},
    models: {has: () => true, config: () => ({})}, emit: e => events.push(e),
    spawn: () => ({postMessage() {}, kill() {}, on(k, f) { if (k === 'message') receive = f; }})
  });
  try {
    mouth.say(line);
    mouth.say(line);
    const pending = mouth.make(line);
    for (const id of [1, 2, 3]) receive({...pcm, id, samples: new Float32Array(1)});
    assert.equal((await pending).rate, 16000);
    assert.deepEqual(events.map(e => e.last), [false, true]);
  } finally { mouth.close(); }
});
