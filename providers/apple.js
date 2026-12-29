'use strict';
// Local text proposals only. The host decides whether to act on a proposal.
// The Swift helper starts a separate on-device session for every request.
const { ProviderError } = require('./base');
const MODEL = 'apple-on-device';
const LINE = 16384, SYSTEM = 3072, TEXT = 8192, LIMIT = 3;
const failures = new Set(['invalid_request', 'request_too_large', 'unavailable',
  'generation_failed', 'cancelled', 'empty_response', 'response_too_large']);
const host = typeof process !== 'undefined' && process.platform === 'darwin' ? process.execPath : null;
const now = () => performance.now();
const fault = code => new ProviderError('Apple on-device text request failed (' + code + ')', { code });
function duration(n) {
  if (!Number.isFinite(n) || n < 1) throw fault('invalid_request');
  return Math.min(30000, Math.ceil(n));
}
function checked(value, limit, required = false) {
  if (typeof value !== 'string') throw fault('invalid_request');
  if (value.length > limit || new TextEncoder().encode(value).length > limit) throw fault('request_too_large');
  if ((required && !value.trim()) || /[\u0000\uD800-\uDFFF]/u.test(value)) throw fault('invalid_request');
  return value;
}
function textOnly(opts) {
  if (!opts || typeof opts !== 'object') throw fault('invalid_request');
  if ((opts.tools != null && (!Array.isArray(opts.tools) || opts.tools.length)) ||
      ['images', 'image', 'image_url', 'input_image', 'audio', 'attachments', 'tool_calls'].some(k => opts[k] != null))
    throw fault('unsupported');
}
function content(value, limit) {
  if (typeof value === 'string') return checked(value, limit);
  if (!Array.isArray(value) || value.length > 16) throw fault('unsupported');
  let result = '';
  for (const part of value) {
    if (!part || part.type !== 'text' || Object.keys(part).some(k => k !== 'type' && k !== 'text')) throw fault('unsupported');
    result = checked(result + (result ? '\n' : '') + checked(part.text, limit), limit);
  }
  return result;
}
function chat(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 16) throw fault('invalid_request');
  let system = '', size = 0;
  const turns = [];
  for (const message of messages) {
    textOnly(message);
    const { role } = message;
    if (role === 'system' && !turns.length) {
      system = checked(system + (system ? '\n\n' : '') + content(message.content, SYSTEM), SYSTEM);
    } else {
      if (role !== 'user' && role !== 'assistant') throw fault('unsupported');
      const text = checked(content(message.content, TEXT), TEXT, true);
      size += text.length;
      if (size > TEXT) throw fault('request_too_large');
      turns.push({ role, text });
    }
  }
  if (!turns.length || turns[turns.length - 1].role !== 'user') throw fault('invalid_request');
  // A prior model answer must never be promoted into system instructions.
  return { system, text: turns.length === 1 ? turns[0].text : JSON.stringify(turns) };
}

function launch() {
  const path = require('node:path');
  if (!host || !path.isAbsolute(host)) throw fault('unavailable');
  const dir = path.dirname(host), file = path.join(dir, 'glint-apple');
  if (!require('node:fs').lstatSync(file).isFile()) throw fault('unavailable');
  return require('node:child_process').spawn(file, [], {
    cwd: dir, env: {}, shell: false, stdio: ['pipe', 'pipe', 'ignore'],
  });
}

function createApple({ timeoutMs = 12000 } = {}) {
  const timeout = duration(timeoutMs);
  const waiting = [];
  let worker = null, active = null, closed = false, serial = 0, generation = 0;

  function finish(task, code, output) {
    if (task.done) return;
    task.done = true;
    clearTimeout(task.timer);
    if (task.signal) task.signal.removeEventListener('abort', task.abort);
    task.wire = '';
    if (code) task.reject(fault(code));
    else task.resolve(output);
  }
  function stopChild(w, force) {
    if (!w || w !== worker || w.stopping) return;
    w.stopping = true;
    clearTimeout(w.idle);
    w.buffer.fill(0);
    const kill = () => {
      if (worker === w) try { w.child.kill('SIGKILL'); } catch (_) {}
    };
    if (force) kill();
    else w.killTimer = setTimeout(kill, 200);
    try { w.child.stdin.end(); } catch (_) {}
  }
  function expire(task, code) {
    if (task.done) return;
    if (active === task) {
      active = null;
      stopChild(worker, true);
    } else {
      const index = waiting.indexOf(task);
      if (index >= 0) waiting.splice(index, 1);
    }
    finish(task, code);
  }
  function fail(w, code) {
    if (w !== worker || w.stopping) return;
    const task = active;
    active = null;
    stopChild(w, true);
    if (task) finish(task, code);
    for (const pending of waiting.splice(0)) finish(pending, code);
  }
  function receive(w, bytes) {
    if (w !== worker || w.stopping) return;
    const task = active;
    if (!task || !ArrayBuffer.isView(bytes) || bytes.byteLength > LINE + 1 - w.used)
      return fail(w, 'protocol');
    if (task.signal?.aborted || now() >= task.deadline)
      return expire(task, task.signal?.aborted ? 'aborted' : 'timeout');
    const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = data.indexOf(10);
    if ((end === -1 && w.used + data.length > LINE) || (end >= 0 && end !== data.length - 1))
      return fail(w, 'protocol');
    w.buffer.set(end < 0 ? data : data.subarray(0, end), w.used);
    w.used += end < 0 ? data.length : end;
    if (end < 0) return;
    let reply;
    try {
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      reply = JSON.parse(decoder.decode(w.buffer.subarray(0, w.used)));
      if (!reply || !Object.hasOwn(reply, 'id') || reply.id !== task.id || Object.keys(reply).length !== 2) throw fault('protocol');
      if (Object.hasOwn(reply, 'error')) {
        if (!failures.has(reply.error)) throw fault('protocol');
      } else if (task.check) {
        if (!Object.hasOwn(reply, 'available') || typeof reply.available !== 'boolean') throw fault('protocol');
      } else {
        if (!Object.hasOwn(reply, 'text')) throw fault('protocol');
        checked(reply.text, TEXT, true);
      }
    } catch (_) { return fail(w, 'protocol'); }
    w.buffer.fill(0, 0, w.used);
    w.used = 0;
    active = null;
    if (reply.error === 'cancelled') stopChild(w, true);
    finish(task, reply.error === 'cancelled' ? 'aborted' : reply.error, task.check ? reply.available : reply.text);
    // The Rust host may deliver bytes synchronously inside stdin.write().
    queueMicrotask(pump);
  }
  function start() {
    const child = launch();
    const w = worker = { child, buffer: new Uint8Array(LINE), used: 0 };
    w.exited = new Promise(resolve => {
      child.once('close', () => {
        clearTimeout(w.idle);
        clearTimeout(w.killTimer);
        w.buffer.fill(0);
        if (worker === w) {
          worker = null;
          if (!w.stopping) {
            if (active) finish(active, 'unavailable');
            active = null;
            for (const task of waiting.splice(0)) finish(task, 'unavailable');
          }
        }
        resolve(true);
        queueMicrotask(pump);
      });
    });
    const lost = () => fail(w, 'unavailable');
    child.on('error', lost);
    child.stdin.on('error', lost);
    child.stdout.on('error', lost);
    child.stdout.on('end', lost);
    child.stdout.on('data', data => receive(w, data));
    return w;
  }
  function pump() {
    if (closed || active || worker?.stopping) return;
    if (!waiting.length) {
      const w = worker;
      if (w && !w.idle) {
        w.idle = setTimeout(() => stopChild(w, false), 30000);
        w.idle.unref?.();
      }
      return;
    }
    const task = active = waiting.shift();
    try {
      const w = worker || start();
      clearTimeout(w.idle);
      w.idle = null;
      if (task.signal?.aborted || now() >= task.deadline)
        return expire(task, task.signal?.aborted ? 'aborted' : 'timeout');
      w.child.stdin.write(task.wire);
      task.wire = '';
    } catch (_) {
      if (worker) fail(worker, 'unavailable');
      else {
        active = null;
        finish(task, 'unavailable');
        for (const pending of waiting.splice(0)) finish(pending, 'unavailable');
      }
    }
  }
  function request(body, { signal = null, timeoutMs = timeout } = {}) {
    if (closed) throw fault('closed');
    if (signal != null && (typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function'))
      throw fault('invalid_request');
    if (signal?.aborted) throw fault('aborted');
    if (waiting.length + Number(!!active) >= LIMIT) throw fault('busy');
    const id = ++serial, ms = duration(timeoutMs);
    const wire = checked(JSON.stringify({ id, ...body }), LINE) + '\n';
    return new Promise((resolve, reject) => {
      const task = { id, wire, check: body.check, signal, resolve, reject, deadline: now() + ms };
      task.abort = () => expire(task, 'aborted');
      if (signal) signal.addEventListener('abort', task.abort, { once: true });
      task.timer = setTimeout(() => expire(task, 'timeout'), ms);
      waiting.push(task);
      pump();
    });
  }
  async function available(options = {}) {
    const epoch = generation;
    try {
      const result = await request({ check: true }, options);
      if (epoch !== generation || options.signal?.aborted) throw fault('aborted');
      return result;
    }
    catch (e) { if (e.code === 'unavailable') return false; throw e; }
  }
  async function ask(options = {}) {
    const start = now(), epoch = generation;
    textOnly(options);
    const { system = '', text, onDelta } = options;
    const answer = await request({ system: checked(system, SYSTEM), text: checked(text, TEXT, true) }, options);
    if (epoch !== generation || options.signal?.aborted) throw fault('aborted');
    const ms = now() - start;
    if (typeof onDelta === 'function') try { onDelta(answer); } catch (_) {}
    return { text: answer, toolCalls: [], usage: null, ms, model: MODEL, finish: 'stop' };
  }
  async function complete(options = {}) {
    textOnly(options);
    const { signal, timeoutMs, onDelta } = options;
    return ask({ ...chat(options.messages), signal, timeoutMs, onDelta });
  }
  async function cancel() {
    generation++;
    const w = worker, task = active;
    active = null;
    if (task) finish(task, 'aborted');
    for (const pending of waiting.splice(0)) finish(pending, 'aborted');
    if (!w) return true;
    stopChild(w, !!task);
    // Keep ownership even when the OS is slow. No replacement can run until close.
    let timer;
    try {
      return await Promise.race([w.exited, new Promise(resolve => { timer = setTimeout(() => resolve(false), 1500); })]);
    } finally { clearTimeout(timer); }
  }
  function close() { closed = true; return cancel(); }
  return { id: 'apple', kind: 'apple', model: MODEL, complete, ask, available, cancel, close,
    streams: false, supportsTools: false, supportsImages: false };
}

module.exports = { createApple };
