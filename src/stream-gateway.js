'use strict';
const { randomUUID } = require('node:crypto');
const { distribution } = require('./latency');

// Opt-in, in-process scheduling for an already-open adapter. The returned object
// is the only handle for this session. No listening socket or global lookup.
function createGateway({ clock = () => performance.now(), maxSessions = 100, unitCost = 0 } = {}) {
  const active = new Set();
  if (!Number.isInteger(maxSessions) || maxSessions < 1 || !Number.isFinite(unitCost) || unitCost < 0) throw Error('invalid limits');
  function open({ adapter, ttl = 60000, budget = 100, image = true, audio = false, auto = false } = {}) {
    if (active.size >= maxSessions) throw Error('gateway at capacity');
    if (!adapter || active.has(adapter) || !['sendText','interrupt','close'].every(k => typeof adapter[k] === 'function') ||
        !Number.isFinite(ttl) || ttl <= 0 || ttl > 3600000 || !Number.isFinite(budget) || budget < 0) throw Error('invalid session');
    active.add(adapter);
    const id = randomUUID(), started = clock(), expires = started + ttl;
    let closed = false, dropped = 0, cost = 0, draining = null, canceled = 0, generation = 0;
    const queue = [], delays = [];
    const live = () => !closed && clock() < expires;
    const expiry = setTimeout(close,ttl); expiry.unref?.();
    function interrupt() {
      if (closed) return;
      generation++; dropped += queue.length; queue.length = 0; canceled++;
      adapter.interrupt();
    }
    function close() {
      if (closed) return;
      closed = true; generation++; clearTimeout(expiry); active.delete(adapter);
      dropped += queue.length; queue.length = 0; adapter.close();
    }
    function enqueue(kind, args, priority = false) {
      if (!live() || typeof adapter[kind] !== 'function' || (kind === 'sendFrame' && !image) ||
          (kind === 'sendAudio' && !audio)) { dropped++; return false; }
      // Keep at most one passive frame. Explicit events and tool results are never
      // coalesced. Backpressure is reported directly to the submitting adapter.
      const size = args.reduce((n,x) => n + (ArrayBuffer.isView(x) ? x.byteLength :
        Buffer.byteLength(typeof x === 'string' ? x : JSON.stringify(x ?? null))),0);
      if (size > (kind === 'sendFrame' ? 2097152 : 65536)) { dropped++; return false; }
      if (kind === 'sendFrame') {
        const old = queue.findIndex(q => q.kind === kind);
        if (old >= 0) { queue.splice(old,1); dropped++; }
      }
      // Keep two places free for corrections even under continuous load.
      if (queue.length >= (priority ? 32 : 30)) { dropped++; return false; }
      const rank = priority ? 0 : kind === 'sendFrame' ? 2 : 1;
      const at = queue.findIndex(q => q.rank > rank);
      queue.splice(at < 0 ? queue.length : at,0,{ kind, args, rank, time:clock(), generation });
      if (auto) queueMicrotask(() => flush().catch(close));
      return true;
    }
    async function drain() {
      while (queue.length && live()) {
        const q = queue.shift();
        if (q.generation !== generation || cost + unitCost > budget || clock() - q.time > 2000) { dropped++; continue; }
        delays.push(clock() - q.time); if (delays.length > 256) delays.shift();
        cost += unitCost;
        await adapter[q.kind](...q.args);
      }
    }
    function flush() {
      if (!draining) draining = drain().catch(err => {
        close(); throw err;
      }).finally(() => {
        draining = null;
        if (auto && queue.length && live()) queueMicrotask(() => flush().catch(close));
      });
      return draining;
    }
    return Object.freeze({ id, started, interrupt, close, flush,
      correct: t => enqueue('sendText',[t],true), sendFrame:(...a) => enqueue('sendFrame',a),
      sendAudio:(...a) => enqueue('sendAudio',a), sendText:(...a) => enqueue('sendText',a),
      sendToolResult:(...a) => enqueue('sendToolResult',a),
      stats: () => ({ cost, dropped, canceled, pending:queue.length, delay:distribution(delays) }) });
  }
  return { open, size:() => active.size };
}
module.exports = { createGateway };
