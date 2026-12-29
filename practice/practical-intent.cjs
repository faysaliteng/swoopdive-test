'use strict';
// Offline, text-only diagnostic. No application controls, desktop evidence or
// imports from the live study. The provider receives only system and text.
// Use a private Node executable with a verified glint-apple sibling.
//   node practice/practical-intent.cjs --freeze <new-directory>
//   node practice/practical-intent.cjs --run <frozen-directory>
//   node practice/practical-intent.cjs --verify <completed-directory>
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const LETTERS = 'ABCD';
const SEED = 20261229;
const SCENARIOS = '6e516d792dd012440fedf0a3ed51f8477a9b200792023e1a300c22ab15264aa8';
const CARDS = 'f0f85736cf36dbc61cbb6ce456767a76d6bb0eac41f9043b0061183f063b5f62';
const SYSTEM = 'Classify the intent of a fictional user request. Four possible plans address one aspect of it. ' +
  'Choose the plan that best follows the request, including its scope, order and any instruction to wait. ' +
  'Do not carry out the request. Respond with exactly one uppercase letter A, B, C or D.';
const WARM = 'Request: In my fictional sketch, make the border thicker.\nPlans:\n' +
  'A. Narrow the border\nB. Widen the border\nC. Darken the fill\nD. Lighten the fill';
const TIMEOUT = 12000;
const SCHEMA = 'offline-text-intent-v1';
const ERROR_CODES = new Set(['unavailable', 'busy', 'timeout', 'closed', 'aborted', 'protocol', 'unsupported',
  'invalid_request', 'request_too_large', 'generation_failed', 'empty_response', 'response_too_large', 'request_failed']);
const sha = data => createHash('sha256').update(data).digest('hex');
const digest = value => sha(JSON.stringify(value));
const source = name => fs.readFileSync(require.resolve(name), 'utf8').replace(/\r\n/g, '\n');
const round = value => Math.round(value * 1000) / 1000;
const clock = () => performance.now();
const stamp = () => new Date().toISOString();
const scope = 'Real model text intent recognition on fictional prompts only. Each choice probes part of a request. No desktop, game, voice, secure input or action execution. No external product comparison.';

function design() {
  const raw = source('./scenarios.json');
  assert.equal(sha(raw), SCENARIOS, 'Unexpected scenario set');
  assert.equal(sha(source('./practical-cards.cjs')), CARDS, 'Unexpected answer bank');
  const tasks = JSON.parse(raw);
  const cards = require('./practical-cards.cjs');
  assert.equal(tasks.length, 200);
  assert.equal(cards.length, tasks.length);
  let seed = SEED;
  function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor((i + 1) * seed / 4294967296);
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }
  const slots = new Map(), questions = [], key = {};
  for (const [i, task] of tasks.entries()) {
    const { id, family, prompt } = task;
    const card = cards[i];
    assert.equal(id, String(i + 1).padStart(3, '0'));
    assert.equal(card.id, id);
    assert.ok(['scope', 'operation', 'target', 'guard', 'order'].includes(card.dimension));
    if (!slots.has(family)) slots.set(family, shuffle(Array.from(LETTERS.repeat(5))));
    const expected = slots.get(family).pop();
    assert.ok(expected);
    const options = shuffle([...card.other]);
    options.splice(LETTERS.indexOf(expected), 0, card.intended);
    assert.equal(options.length, 4);
    assert.equal(new Set(options).size, 4);
    assert.ok(options.every(t => t.trim() === t && t && t.length <= 135 && !/[\n\r\0]/.test(t)));
    const text = 'Request: ' + prompt + '\nPlans:\n' + options.map((v, j) => LETTERS[j] + '. ' + v).join('\n');
    assert.ok(!text.includes(task.check) && !text.includes(task.link));
    assert.ok(Buffer.byteLength(text) <= 8192);
    questions.push({ id, prompt, options, text });
    key[id] = { expected, family, dimension: card.dimension };
  }
  assert.equal(slots.size, 10);
  assert.ok([...slots.values()].every(group => !group.length));
  shuffle(questions);
  return { questions, key };
}

// Deterministic shortcuts measure how much can be guessed from surface wording.
// All ties break in displayed order. No API is called for these comparisons.
function shortcuts({ prompt, options }) {
  const words = t => new Set(t.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu));
  const overlap = (a, b) => [...a].filter(v => b.has(v)).length;
  const similarity = (a, b) => overlap(a, b) / new Set([...a, ...b]).size;
  const choose = values => LETTERS[values.indexOf(Math.max(...values))];
  const p = words(prompt), choices = options.map(words);
  return {
    longest: choose(options.map(v => [...v].length)),
    promptOverlap: choose(choices.map(c => overlap(p, c))),
    promptJaccard: choose(choices.map(c => similarity(p, c))),
    optionCentrality: choose(choices.map(c => Math.round(1e9 * choices.reduce((n, d) => n + similarity(c, d), 0)))),
  };
}

function requestFor(question) { return { system: SYSTEM, text: question.text }; }
function protocol(plan) {
  return {
    schema: SCHEMA, scope, seed: SEED, system: SYSTEM, warmup: WARM, timeoutMs: TIMEOUT,
    rule: 'One fresh session per prompt. First reply only. Trim outer whitespace and compare one exact uppercase letter. Every timeout, error and invalid reply counts as incorrect. No retries or repairs.',
    design: 'Task-specific English proposals. Five of each answer slot per 20-prompt family, seeded Fisher-Yates option and question order. One unscored warm-up.',
    timing: 'Monotonic elapsed milliseconds around each local provider call, excluding grading and evidence writes. Nearest-rank percentiles. No physical input latency.',
    shortcuts: 'Longest proposal, count of shared prompt words, prompt Jaccard similarity, and sum of pairwise option Jaccard similarities. First displayed tie wins.',
    scenarios: SCENARIOS, cards: CARDS, questions: digest(plan.questions), answers: digest(plan.key),
    runner: sha(source(__filename)), provider: sha(source('../providers/apple')), base: sha(source('../providers/base')),
  };
}
function identity() {
  const helper = path.join(path.dirname(process.execPath), 'glint-apple');
  assert.equal(process.platform, 'darwin');
  assert.ok(path.isAbsolute(helper) && fs.lstatSync(helper).isFile(), 'Missing fixed helper');
  return {
    model: 'apple-on-device', framework: 'FoundationModels.SystemLanguageModel.default',
    modelRevision: null, helper: sha(fs.readFileSync(helper)), node: process.version,
    nodeExecutable: sha(fs.readFileSync(process.execPath)), platform: process.platform, arch: process.arch,
    kernel: os.release(), processor: os.cpus()[0].model,
  };
}
function save(dir, name, value) {
  fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}
function read(dir, name) {
  const p = path.join(dir, name), s = fs.lstatSync(p);
  assert.ok(s.isFile() && s.size <= 8 * 1024 * 1024);
  return fs.readFileSync(p, 'utf8');
}
function freeze(dir) {
  const plan = design(), spec = protocol(plan), machine = identity();
  fs.mkdirSync(dir, { mode: 0o700 });
  save(dir, 'questions.json', plan.questions);
  save(dir, 'key.json', plan.key);
  const manifest = { frozenAt: stamp(), protocol: spec, machine };
  save(dir, 'plan.json', manifest);
  return { count: plan.questions.length, plan: digest(manifest), scope };
}
function frozen(dir, requireMachine) {
  assert.ok(fs.lstatSync(dir).isDirectory());
  const plan = design(), manifest = JSON.parse(read(dir, 'plan.json'));
  assert.deepEqual(manifest.protocol, protocol(plan));
  assert.deepEqual(JSON.parse(read(dir, 'questions.json')), plan.questions);
  assert.deepEqual(JSON.parse(read(dir, 'key.json')), plan.key);
  if (requireMachine) assert.deepEqual(manifest.machine, identity(), 'The execution environment changed');
  return { plan, manifest };
}

function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
  const p = q => sorted.length ? sorted[Math.ceil(sorted.length * q) - 1] : null;
  return { n: sorted.length, missing: values.length - sorted.length, p50: p(.5), p95: p(.95), p99: p(.99) };
}
function aggregate(rows) {
  const correct = rows.filter(r => r.recognized).length;
  const shortcutsCorrect = {};
  for (const key of Object.keys(rows[0].shortcuts))
    shortcutsCorrect[key] = rows.filter(r => r.shortcuts[key] === r.expected).length;
  return {
    count: rows.length, correct, percent: round(100 * correct / rows.length),
    wrongLetter: rows.filter(r => r.selected && !r.recognized).length,
    invalidReplies: rows.filter(r => !r.selected && r.error === null).length,
    requestErrors: rows.filter(r => r.error !== null).length,
    elapsedMs: distribution(rows.map(r => r.elapsedMs)),
    providerMs: distribution(rows.map(r => r.providerMs)), shortcutsCorrect,
  };
}
function score(plan, rows) {
  assert.equal(rows.length, plan.questions.length, 'Incomplete trial set');
  const records = rows.map((row, i) => {
    const item = plan.questions[i], k = plan.key[item.id];
    assert.equal(row.n, i + 1);
    assert.equal(row.id, item.id);
    assert.equal(row.attempt, 1);
    assert.equal(row.request, digest(requestFor(item)));
    assert.ok(Number.isFinite(row.elapsedMs) && row.elapsedMs >= 0);
    if (row.error === null) {
      assert.equal(typeof row.reply, 'string');
      assert.ok(Buffer.byteLength(row.reply) <= 8192);
      assert.ok(Number.isFinite(row.providerMs) && row.providerMs >= 0 && row.providerMs <= row.elapsedMs + .002);
    } else {
      assert.ok(ERROR_CODES.has(row.error));
      assert.equal(row.reply, null);
      assert.equal(row.providerMs, null);
    }
    const selected = row.reply !== null && /^[ABCD]$/.test(row.reply.trim()) ? row.reply.trim() : null;
    return { ...row, prompt: item.prompt, options: item.options, ...k, selected, recognized: selected === k.expected,
      shortcuts: shortcuts(item), executionOutcome: null };
  });
  const group = get => {
    const keys = [...new Set(records.map(get))];
    return Object.fromEntries(keys.map(k => [k, aggregate(records.filter(r => get(r) === k))]));
  };
  return {
    schema: SCHEMA, scope, summary: aggregate(records),
    family: group(r => r.family), dimension: group(r => r.dimension), answerPosition: group(r => r.expected),
    language: group(r => ['069','092','094','128'].includes(r.id) ? 'fourNonEnglishPrompts' : 'English'),
    errorCodes: records.filter(r => r.error).map(r => ({ id: r.id, code: r.error })),
    desktopSuccess: null, pairedComparison: null, cost: null, records,
  };
}

async function ask(provider, request) {
  const begin = clock();
  try {
    const result = await provider.ask(request);
    return { elapsedMs: round(clock() - begin), providerMs: round(result.ms), reply: result.text, error: null };
  } catch (e) {
    return { elapsedMs: round(clock() - begin), providerMs: null, reply: null,
      error: ERROR_CODES.has(e?.code) ? e.code : 'request_failed' };
  }
}

async function run(dir) {
  const { plan, manifest } = frozen(dir, true);
  const hash = digest(manifest);
  // Reserve the entire run before asking even for model availability. A failed
  // or interrupted attempt stays on disk. A rerun needs a new directory.
  const fd = fs.openSync(path.join(dir, 'responses.jsonl'), 'wx', 0o600);
  const provider = require('../providers/apple').createApple({ timeoutMs: TIMEOUT });
  const run = { plan: hash, startedAt: stamp(), available: false, calls: 0 };
  const rows = [];
  try {
    const start = clock();
    run.available = await provider.available();
    run.checkMs = round(clock() - start);
    if (!run.available) throw Error('unavailable');
    run.warmup = await ask(provider, { system: SYSTEM, text: WARM });
    save(dir, 'startup.json', { ...run });
    for (const [i, item] of plan.questions.entries()) {
      const request = requestFor(item);
      const row = { n: i + 1, id: item.id, attempt: 1, request: digest(request), ...await ask(provider, request) };
      fs.writeFileSync(fd, JSON.stringify(row) + '\n');
      fs.fsyncSync(fd);
      rows.push(row);
      run.calls++;
      if ((i + 1) % 25 === 0) process.stderr.write('Recorded ' + (i + 1) + ' of ' + plan.questions.length + '\n');
    }
  } finally {
    fs.closeSync(fd);
    run.reaped = await provider.close();
    run.finishedAt = stamp();
    run.responses = sha(read(dir, 'responses.jsonl'));
    save(dir, 'run.json', run);
  }
  assert.deepEqual(identity(), manifest.machine);
  const report = score(plan, rows);
  save(dir, 'report.json', report);
  return { plan: hash, completed: run.calls, reaped: run.reaped, scope, summary: report.summary };
}
function verify(dir) {
  const { plan, manifest } = frozen(dir, false);
  const run = JSON.parse(read(dir, 'run.json'));
  assert.equal(run.plan, digest(manifest));
  assert.equal(run.available, true);
  assert.equal(run.calls, plan.questions.length);
  assert.equal(run.reaped, true);
  const { calls, reaped, finishedAt, responses, ...startup } = run;
  assert.deepEqual({ ...startup, calls: 0 }, JSON.parse(read(dir, 'startup.json')));
  const raw = read(dir, 'responses.jsonl');
  assert.equal(sha(raw), run.responses);
  assert.ok(raw.endsWith('\n'));
  const report = score(plan, raw.trimEnd().split('\n').map(line => JSON.parse(line)));
  assert.deepEqual(report, JSON.parse(read(dir, 'report.json')));
  return { plan: run.plan, verified: run.calls, scope, summary: report.summary };
}
module.exports = { design, distribution, protocol, requestFor, score, shortcuts, verify };
if (require.main === module) {
  const [mode, dir] = process.argv.slice(2);
  const main = async () => {
    assert.ok(dir && process.argv.length === 4);
    if (mode === '--freeze') return freeze(dir);
    if (mode === '--run') return run(dir);
    if (mode === '--verify') return verify(dir);
    throw Error('invalid mode');
  };
  main().then(result => console.log(JSON.stringify(result, null, 2))).catch(e => {
    console.error('Offline text study failed. Check the command, frozen hashes, unique run directory and local helper.');
    if (e?.code === 'EEXIST') console.error('An existing record cannot be overwritten.');
    process.exitCode = 1;
  });
}
