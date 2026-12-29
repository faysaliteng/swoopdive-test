'use strict';
/**
 * Realtime-paced, generated PCM through the public Rust speech worker protocol.
 * SPEECH_BIN is the matching swoopdive-speech executable. SPEECH_MODELS is an
 * isolated test folder prepared by tiny/crates/speech/test/round.test.js.
 * Set SPEECH_LIB to the absolute path of the matching unpacked engine folder.
 *   node practice/native-speech-bench.cjs 1      # isolated voices
 *   node practice/native-speech-bench.cjs 1 -18  # mix in the playback at -18 dB
 * Arg 1 repeats the cases using different noise seeds and frame alignments.
 * Supertonic can vary across launches. Compare PCM hashes before pairing runs.
 * No microphone, speaker, network, profiles, user transcripts or OS actions.
 * The current task and playback state are fixtures. A stop ends at the service
 * callback, so the result does not measure physical silence or human reaction.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { performance } = require('node:perf_hooks');
const { processor } = require('./voice-bench');
const { distribution } = require('../src/latency');
const { createVoice } = require('../app/lib/voice');
const { createModels, MODELS, TALK, VAD } = require('../app/lib/models');
const { open } = require('../tiny/crates/speech/test/worker');
const { room } = require('../tiny/crates/speech/test/sounds');

const now = () => performance.now();
const ms = n => Math.round(n * 1000) / 1000;
const digest = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const echoDb = process.argv[3] === undefined ? null : Number(process.argv[3]);
assert.ok(echoDb === null || (Number.isFinite(echoDb) && echoDb >= -60 && echoDb <= 0), 'Use -60 to 0 dB for the playback gain');
const command = 'Open a blank page.';
const playback = 'I am reading the next line.';
const cases = [
  { text: playback, sid: 0, kind: 'echo' },
  { text: 'Stop.', sid: 0, kind: 'stop' },
  { text: 'Cancel.', sid: 3, kind: 'stop' },
  { text: 'Please stop.', sid: 1, kind: 'stop' },
  { text: 'Stop now.', sid: 4, kind: 'stop' },
];
const normal = s => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();

// Use the app's actual resampler and 512-sample framing. Each fixture is sent
// on absolute deadlines rather than accumulating a timer delay on each block.
function pcm({ samples, rate }) {
  const blocks = [];
  const worklet = processor(rate, block => blocks.push(block));
  for (let i = 0; i < samples.length; i += 128) {
    worklet.process([[samples.subarray(i, i + 128)]]);
  }
  worklet.process([[new Float32Array(rate)]]);
  const pcm = new Float32Array(Math.floor(samples.length * 16000 / rate));
  for (let i = 0; i * 512 < pcm.length; ++i) {
    pcm.set(blocks[i].subarray(0, pcm.length - i * 512), i * 512);
  }
  return pcm;
}
function onset(samples) {
  // Onset reference is the first 10 ms interval above -40 dBFS RMS.
  for (let i = 0; i + 160 <= samples.length; i += 160) {
    let energy = 0;
    for (const v of samples.subarray(i, i + 160)) energy += v * v;
    if (energy / 160 > 0.0001) return i / 16;
  }
  throw Error('Generated sample contains no speech above the onset threshold');
}
async function phrases(settings, models) {
  const tts = open('rust', 'talk', settings);
  const clips = [];
  try {
    tts.post({ op: 'load', model: models.config('talk') });
    for (const [id, c] of [{ text: command, sid: 0, kind: 'calibrate' }, ...cases].entries()) {
      const done = tts.until(x => x.kind === 'broken' || (x.kind === 'sound' && x.id === id && x.last), 120000);
      const t = now();
      tts.post({ op: 'say', id, pieces: [c.text], lang: 'en', sid: c.sid, speed: 1.05 });
      const sound = await done;
      const synthesisMs = ms(now() - t);
      if (sound.kind === 'broken') throw Error(sound.text);
      const samples = pcm(sound);
      assert.ok(samples.length > 1600 && samples.every(Number.isFinite));
      const pcmSHA256 = createHash('sha256').update(samples).digest('hex');
      clips.push({ ...c, samples, pcmSHA256, synthesisMs, rate: sound.rate,
        durationMs: ms(samples.length / 16), onsetMs: onset(samples) });
    }
    return clips;
  } finally { tts.kill(); await tts.exit; }
}

async function trial(settings, models, clips, profile, repeats) {
  const preferences = {
    voice: true, voiceModel: 'quick', voiceLanguage: 'en', voiceAuto: true,
    voiceWake: true, voiceStay: false, micProfile: profile, callName: 'SwoopDive',
    nameSpelled: [], talks: 'off',
  };
  const marks = [];
  const mark = (event, text) => marks.push({ at: now(), event, text });
  let permits = 0;
  const service = {
    busy: () => true,
    say: async text => { mark('command', text); return { ok: true, did: 'steer' }; },
    stop: async () => mark('stop'),
    voiceHold: () => { permits++; return () => { permits--; }; },
  };
  let worker, openInput = false;
  // Probe the speech worker after each utterance. This keeps late inferences
  // attached to the right clip under load. Negative IDs are reserved by this
  // harness, so the app's own heartbeat counters are unaffected.
  let probeId = 0, pending = null;
  const probe = () => new Promise((resolve, reject) => {
    const sent = --probeId;
    const timer = setTimeout(() => reject(Error('Speech worker did not answer the drain probe')), 5000);
    pending = status => { clearTimeout(timer); pending = null; resolve(status); };
    worker.post({ op: 'alive', sent });
  });
  async function drain() {
    const started = now();
    let idle = 0;
    while (now() - started < 7500) {
      const status = await probe();
      if (voice.status().listening) {
        // A follow-up may need more than the standard one second of silence.
        voice.hear(new Float32Array(512));
        idle = 0;
      } else if (status.long || status.busy) idle = 0;
      else if (++idle === 2) return ms(now() - started);
      await delay(32);
    }
    throw Error('A prior utterance is still active. Aborting to avoid misattributing events.');
  }
  const spawn = () => {
    assert.equal(worker, undefined, 'Unexpected restart');
    worker = open('rust', 'voice', settings);
    const channel = new EventEmitter();
    channel.postMessage = message => worker.post(message);
    channel.kill = () => worker.kill();
    worker.exit.then(e => channel.emit('exit', e.code));
    worker.on(m => {
      if (m.kind === 'alive' && m.sent === probeId && pending) { pending(m); return; }
      if (['partial', 'speech', 'final', 'error', 'broken'].includes(m.kind)) mark(m.kind, m.text);
      if (m.kind === 'stop') mark('recognizedStop', m.text);
      channel.emit('message', m);
    });
    return channel;
  };
  const voice = createVoice({
    service, spawn, models, now, store: {
      settings: () => preferences,
      set: v => Object.assign(preferences, v),
    },
    mic: on => { openInput = on; },
    emit: m => {
      if (m.kind === 'hush' || (m.kind === 'duck' && m.on)) mark(m.kind);
    },
  });
  const rows = [];
  try {
    const started = now();
    voice.apply();
    const ready = await worker.until(m => m.kind === 'ready' || m.kind === 'broken', 90000);
    assert.equal(ready.kind, 'ready', ready.text);
    const loadMs = ms(now() - started);
    for (let i = 0; i < 1 + repeats * cases.length; ++i) {
      const clip = clips[i ? 1 + (i - 1) % cases.length : 0];
      const mix = echoDb !== null && clip.kind === 'stop';
      const base = 512 * 12 + (i * 157 % 512);
      const lead = base + (mix ? 512 * 17 : 0);
      const end = Math.max(lead + clip.samples.length, mix ? base + clips[1].samples.length : 0);
      const part = room(512 * Math.ceil((end + 16000) / 512), i + 1);
      for (let k = 0; k < clip.samples.length; k++) part[k + lead] += clip.samples[k];
      if (mix) {
        const gain = Math.pow(10, echoDb / 20);
        for (let k = 0; k < clips[1].samples.length; ++k) part[base + k] += clips[1].samples[k] * gain;
      }
      assert.ok(part.every(v => Number.isFinite(v) && Math.abs(v) <= 1), 'Invalid mixed PCM');
      marks.length = 0;
      if (!i) assert.equal(voice.begin({ mode: 'hold', from: 'win' }).ok, true);
      else voice.spoken(playback);
      const start = now();
      const origin = start + lead / 16 + clip.onsetMs;
      const jitter = [];
      let released = null;
      for (let k = 0; k < part.length; k += 512) {
        const due = start + (k + 512) / 16;
        const wait = due - now();
        if (wait > 0) await delay(wait);
        jitter.push(now() - due);
        assert.ok(openInput, 'Input session unexpectedly closed');
        voice.hear(part.subarray(k, k + 512));
        if (!i && released === null && k + 512 >= lead + clip.samples.length) {
          released = now();
          voice.done();
        }
      }
      await delay(350);
      const drainMs = await drain();
      const reported = event => marks.filter(m => m.event === event);
      const first = event => reported(event)[0];
      const latency = (event, base = origin) => first(event) ? ms(first(event).at - base) : null;
      const errors = marks.filter(m => m.event === 'broken' || m.event === 'error');
      const stops = reported('stop').length, commands = reported('command').length;
      const hushes = reported('hush').length;
      const earlyDucks = reported('duck').filter(m => m.at < origin).length;
      const stopped = first('stop')?.at;
      const stale = stopped ? reported('duck').filter(m => m.at > stopped).length : 0;
      const accepted = i === 0 ? commands === 1 && normal(first('command').text) === normal(command) && stops === 0
        : clip.kind === 'echo' ? commands === 0 && stops === 0 && !first('hush')
          : commands === 0 && stops === 1 && stopped >= origin && hushes === 1 && first('hush').at >= origin && stale === 0;
      rows.push({
        profile, kind: clip.kind, index: i, echoDb: mix ? echoDb : null, sid: clip.sid, generated: clip.text,
        recognized: first('recognizedStop')?.text || first('final')?.text || null,
        speechMs: latency('speech'), partialMs: latency('partial'), finalMs: latency('final'),
        releaseToFinalMs: released === null ? null : latency('final', released),
        duckMs: latency('duck'), hushMs: latency('hush'), stopCallbackMs: latency('stop'),
        commands, stops, hushes, earlyDucks, drainMs, staleDucks: stale, errors: errors.length, timerJitterMs: distribution(jitter),
        pass: accepted && !errors.length,
      });
      voice.spoken('');
      await delay(425);
    }
    return { profile, loadMs, rows };
  } finally {
    voice.close();
    if (worker) await worker.exit;
    assert.equal(openInput, false);
    assert.equal(permits, 0);
  }
}

async function main() {
  const repeats = Number(process.argv[2] || '1');
  assert.ok(Number.isInteger(repeats) && repeats >= 1 && repeats <= 25, 'Specify 1..25 repeats');
  const { SPEECH_BIN: bin, SPEECH_MODELS: dir, SPEECH_LIB: lib } = process.env;
  for (const location of [bin, dir, lib]) {
    assert.ok(location && path.isAbsolute(location), 'Set absolute SPEECH_BIN, SPEECH_MODELS and SPEECH_LIB');
  }
  fs.accessSync(bin, fs.constants.X_OK);
  fs.accessSync(path.join(lib, 'files.txt'), fs.constants.R_OK);
  const models = createModels({ dir, fetch() { throw Error('No downloading in this benchmark'); } });
  assert.ok(models.has('quick') && models.has('talk'), 'Prepare Quick, VAD and Supertonic with the round test');
  assert.equal(digest(models.vadFile), VAD.sha256);
  const settings = { bin, lib };
  const clips = await phrases(settings, models);
  const runs = [];
  for (const name of ['balanced', 'soft', 'noisy', 'headset']) {
    const result = await trial(settings, models, clips, name, repeats);
    runs.push(result);
    console.error(name + ' completed, ' + result.rows.filter(x => x.pass).length + '/' + result.rows.length);
  }
  const rows = runs.flatMap(r => r.rows), stops = rows.filter(x => x.kind === 'stop');
  const stats = Object.fromEntries(['duckMs', 'hushMs', 'stopCallbackMs'].map(k => [k,
    distribution(stops.map(row => row[k] >= 0 ? row[k] : null))]));
  const report = {
    schema: 2, repeats, platform: process.platform, arch: process.arch, node: process.version,
    method: 'Real Rust speech workers, generated English clips in memory. No live microphone, speaker, external model or OS input. Playback state and command sink are fixtures.',
    clock: 'performance.now in milliseconds. Time from first 10 ms RMS interval above -40 dBFS in the command clip. 512-sample blocks paced at 16 kHz. Missing events are null. Pre-command events are excluded from latency percentiles.',
    overlap: echoDb === null ? null : { playback, gainDb: echoDb, offsetMs: 544, reference: 'dB gain on the playback signal before mixing in the interruption, no room model' },
    modelPins: { quick: MODELS.quick.sha256, talk: TALK.sha256, vad: VAD.sha256 },
    workerSHA256: digest(bin), clips: clips.map(({ samples, ...meta }) => meta),
    total: rows.length, passed: rows.filter(x => x.pass).length, stops: stops.length,
    stopsPassed: stops.filter(x => x.pass).length,
    echoDucks: rows.filter(x => x.kind === 'echo' && x.duckMs !== null).length,
    earlyDucks: stops.reduce((n, row) => n + row.earlyDucks, 0), stats, runs,
  };
  console.log(JSON.stringify(report, null, 2));
  if (report.passed !== report.total) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
