'use strict';
// Fixture verification only. No provider, device, application or network access.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const scenarios = require('../practice/scenarios.json');
const { design, distribution, protocol, requestFor, score, shortcuts } = require('../practice/practical-intent.cjs');
const labels = 'ABCD';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('fixed source, shuffled schedule and exactly balanced letters in every family', () => {
  const p = design(), spec = protocol(p);
  assert.deepEqual(p, design());
  assert.equal(p.questions.length, 200);
  assert.equal(new Set(p.questions.map(q => q.id)).size, 200);
  assert.equal(new Set(p.questions.flatMap(q => q.options)).size, 800);
  assert.equal(spec.questions, '3ec8baddf2006be2975f58270d5432351d7159bcd5999c3ab723e76ebaed95f3');
  assert.equal(spec.answers, 'a31fc01b9699eb95545eba2d29f2ef791b1ef9b570540989931d52caa63372e7');
  assert.notDeepEqual(p.questions.map(q => q.id), scenarios.map(s => s.id));
  const groups = new Map();
  for (const { id } of p.questions) {
    const { expected, family } = p.key[id];
    if (!groups.has(family)) groups.set(family, []);
    groups.get(family).push(expected);
  }
  assert.equal(groups.size, 10);
  for (const group of groups.values()) for (const letter of labels)
    assert.equal(group.filter(x => x === letter).length, 5);
});

test('each request contains the literal prompt and shuffled options without the original checks or grading data', () => {
  const p = design(), spec = protocol(p);
  for (const q of p.questions) {
    const s = scenarios.find(t => t.id === q.id);
    assert.equal(q.prompt, s.prompt);
    assert.equal(q.options.length, 4);
    const displayed = q.options.map((x, i) => labels[i] + '. ' + x).join('\n');
    const req = requestFor(q);
    assert.deepEqual(req, { system: spec.system, text: 'Request: ' + s.prompt + '\nPlans:\n' + displayed });
    for (const value of [s.check, s.source, s.link, s.locator, s.family])
      assert.ok(!req.text.includes(value) && !req.system.includes(value));
    assert.ok(!req.text.includes('expected') || s.id === '077');
  }
});

test('shortcuts are reproducible and ties use displayed order without the answer key', () => {
  const p = design(), counts = {};
  for (const row of p.questions) {
    for (const [k,v] of Object.entries(shortcuts(row))) counts[k] = (counts[k] || 0) + Number(v === p.key[row.id].expected);
  }
  assert.deepEqual(counts, { longest: 46, promptOverlap: 118, promptJaccard: 118, optionCentrality: 46 });
  assert.deepEqual(shortcuts({ prompt:'unrelated', options:['x','y','z','q'] }),
    { longest:'A', promptOverlap:'A', promptJaccard:'A', optionCentrality:'A' });
});

function fixture(p) {
  return p.questions.map((q, i) => {
    const correct = p.key[q.id].expected;
    const letter = labels[(labels.indexOf(correct) + 1) % 4];
    const reply = [' ' + correct + '\n', letter, correct.toLowerCase(), correct + '.', null][i % 5];
    return { n: i + 1, id: q.id, attempt: 1, request: digest(requestFor(q)),
      reply, elapsedMs: i + 1, providerMs: reply ? i + .5 : null, error: reply ? null : 'timeout' };
  });
}
test('errors and malformed text stay in the denominator, never credit task execution', () => {
  const p = design(), result = score(p, fixture(p));
  assert.equal(result.summary.count, 200);
  assert.equal(result.summary.correct, 40);
  assert.equal(result.summary.percent, 20);
  assert.equal(result.summary.wrongLetter, 40);
  assert.equal(result.summary.invalidReplies, 80);
  assert.equal(result.summary.requestErrors, 40);
  assert.deepEqual(result.summary.elapsedMs, { n:200, missing:0, p50:100, p95:190, p99:198 });
  assert.equal(result.summary.providerMs.missing, 40);
  assert.equal(result.language.fourNonEnglishPrompts.count, 4);
  assert.equal(result.dimension.guard.count, 44);
  assert.equal(result.desktopSuccess, null);
  assert.equal(result.pairedComparison, null);
  assert.ok(result.records.every(x => x.executionOutcome === null && !('passAt1' in x)));
  assert.deepEqual(distribution([null, NaN]), { n:0, missing:2, p50:null, p95:null, p99:null });
});

test('an incomplete, reordered, reused or inconsistent report fails verification', () => {
  const plan = design(), rows = fixture(plan);
  assert.throws(() => score(plan, rows.slice(1)));
  assert.throws(() => score(plan, [rows[1], rows[0], ...rows.slice(2)]));
  for (const patch of [{ n: 9 }, { id: rows[1].id }, { attempt: 2 }, { request: 'tampered' },
    { reply: null }, { error: 'invented' }, { elapsedMs: -1 }, { providerMs: 900 }, { providerMs: null }])
    assert.throws(() => score(plan, [{ ...rows[0], ...patch }, ...rows.slice(1)]));
});
