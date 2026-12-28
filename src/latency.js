'use strict';
const { randomUUID } = require('node:crypto');
const stages = ['onset', 'partial', 'final', 'observe', 'plan', 'validate', 'dispatch', 'ack', 'effect', 'cancel', 'release'];
const pairs = [['onset','partial'], ['onset','final'], ['observe','plan'], ['plan','validate'],
  ['validate','dispatch'], ['dispatch','ack'], ['ack','effect'], ['cancel','release']];
function distribution(samples) {
  const values = samples.filter(Number.isFinite).sort((a,b) => a - b);
  const p = n => values.length ? Math.round(values[Math.ceil(values.length * n / 100) - 1] * 1000) / 1000 : null;
  return { n: values.length, missing: samples.length - values.length, p50: p(50), p95: p(95), p99: p(99) };
}
// Local, bounded, and allowlisted. No call arguments, user identifiers or media are accepted.
function createLatency({ clock = () => performance.now(), limit = 256 } = {}) {
  const rows = []; const id = randomUUID();
  function begin(provider) {
    const backend = ['voice','openai','gemini','caller','chat','local','practice','realtime'].includes(provider) ? provider : 'other';
    const row = { backend, times: Object.create(null) };
    rows.push(row); if (rows.length > limit) rows.shift();
    return stage => {
      if (stages.includes(stage) && row.times[stage] === undefined) row.times[stage] = clock();
    };
  }
  function report() {
    const groups = {};
    for (const backend of new Set(rows.map(r => r.backend))) {
      const group = rows.filter(r => r.backend === backend);
      groups[backend] = Object.fromEntries(pairs.map(([a,b]) => [a + '_' + b, distribution(group.map(({times:t}) =>
        t[b] >= t[a] ? t[b] - t[a] : null))]));
    }
    return { id, units: 'ms', groups };
  }
  return { begin, report, clear: () => { rows.length = 0; } };
}

// Track the first accepted dispatch from each game sample. All stage stamps
// come from one local clock. Unobserved outcomes remain explicitly missing.
function createGameTiming({clock = () => performance.now(), limit = 256} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 4096) throw RangeError('Invalid sample limit');
  const rows = [], names = ['start','pixels','inferred','dispatch','ack','visible'];
  const metrics = ['capture','inference','decision','dispatch','visibleOutcome'];
  let count = 0;
  function begin() {
    const times = [clock()];
    if (rows.length < limit) rows.push(times);
    else rows[count % limit] = times;
    count++;
    return name => {
      if (name !== names[times.length] || times.length >= names.length) return false;
      const at = clock();
      if (!Number.isFinite(at) || !(at >= times[times.length - 1])) return false;
      times.push(at);
      return true;
    };
  }
  function report() {
    const stages = {};
    for (const [i, name] of metrics.entries()) {
      stages[name] = distribution(rows.map(t => t[i + 1] - t[i]));
    }
    return { units: 'ms', started: count, retained: rows.length, stages };
  }
  return {begin, report};
}
module.exports = { createLatency, distribution, createGameTiming };
