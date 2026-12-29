'use strict';
// Local fixtures only. Test injection happens in this loader, never through the provider spec.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { compileFunction } = require('node:vm');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { ProviderError, createProvider, providerFromEnv, KINDS } = require('../providers');

const fixed = '/Applications/Example App.app/Contents/MacOS/SwoopDive';
const file = fixed.replace(/SwoopDive$/, 'glint-apple');
const flush = () => new Promise(resolve => setImmediate(resolve));
const typed = code => e => e instanceof ProviderError && e.code === code && !/PRIVATE|secret/.test(String(e));
function load(name, injected) {
  const filename = require.resolve(name);
  const local = { exports: {} };
  const names = ['module', 'exports', ...Object.keys(injected)];
  compileFunction(fs.readFileSync(filename, 'utf8'), names, { filename })(local, local.exports, ...Object.values(injected));
  return local.exports;
}
function apple(proc, modules) {
  const lookup = name => {
    if (name === './base') return require('../providers/base');
    const mod = modules[name.replace(/^node:/, '')];
    assert.ok(mod, 'Unexpected dependency ' + name);
    return mod;
  };
  return load('../providers/apple', { process: proc, require: lookup }).createApple;
}
function fixture({ platform = 'darwin', execPath = fixed, regular = true, autoClose = true, startError = false } = {}) {
  const calls = [], children = [], checked = [];
  function spawn(program, args, options) {
    calls.push({ program, args, options });
    if (startError) throw Error('PRIVATE path');
    const c = new EventEmitter();
    children.push(c);
    c.records = [];
    c.killed = [];
    c.stdin = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stdin.write = str => {
      assert.equal(str.split('\n').length, 2);
      c.records.push(JSON.parse(str));
      return true;
    };
    c.stdin.end = () => { c.ended = true; if (autoClose) queueMicrotask(() => c.emit('close')); };
    c.kill = signal => { c.killed.push(signal); return true; };
    c.data = data => c.stdout.emit('data', Buffer.from(data));
    c.reply = object => c.data(JSON.stringify({ id: c.records.at(-1).id, ...object }) + '\n');
    return c;
  }
  const proc = { platform, execPath, env: { KEY: 'secret', GLINT_APPLE: '/etc/untrusted' } };
  const create = apple(proc, {
    path: require('node:path').posix, child_process: { spawn },
    fs: { lstatSync: path => { checked.push(path); return { isFile: () => regular }; } },
  });
  return { calls, children, checked, create };
}

test('apple is explicit, offline and cannot inherit an endpoint, key or executable', () => {
  assert.ok(KINDS.includes('apple'));
  const inherited = providerFromEnv({ SWOOPDIVE_PROVIDER: 'apple', SWOOPDIVE_BASE_URL: 'https://unused.invalid',
    SWOOPDIVE_API_KEY: 'secret', SWOOPDIVE_MODEL: 'ignored' });
  assert.equal(inherited.model, 'apple-on-device');
  assert.equal(inherited.kind, 'apple');
  assert.equal(inherited.baseUrl, undefined);
  assert.equal(inherited.supportsImages, false);
  assert.equal(inherited.supportsTools, false);
  assert.equal(inherited.streams, false);
  assert.equal(createProvider({ kind: 'apple' }).id, 'apple');
  assert.throws(() => createProvider({ kind: 'apple', timeoutMs: Infinity }), typed('invalid_request'));
});

test('one fixed sibling serves an availability probe and a split UTF-8 response', async () => {
  const f = fixture();
  const fail = () => assert.fail('caller-owned transport');
  const p = f.create({ executable: '/tmp/other', execPath: '/tmp/other', spawn: fail, fetch: fail });
  const a = p.available();
  const c = f.children[0];
  assert.deepEqual(f.checked, [file]);
  assert.deepEqual(f.calls, [{ program: file, args: [], options: {
    cwd: require('node:path').posix.dirname(file), shell: false, env: {}, stdio: ['pipe', 'pipe', 'ignore'],
  } }]);
  assert.deepEqual(c.records, [{ id: 1, check: true }]);
  c.reply({ available: true });
  assert.equal(await a, true);
  let streamed = '';
  const answer = p.complete({ messages: [
    { role: 'system', content: 'Keep separate.' },
    { role: 'user', content: [{ type: 'text', text: 'α\nβ' }, { type: 'text', text: '🌿' }] },
  ], tools: [], onDelta: x => { streamed += x; } });
  assert.deepEqual(c.records[1], { id: 2, system: 'Keep separate.', text: 'α\nβ\n🌿' });
  for (const byte of Buffer.from('{"id":2,"text":"Selected 🍎"}\n')) c.data([byte]);
  const out = await answer;
  assert.equal(out.text, 'Selected 🍎');
  assert.equal(streamed, out.text);
  assert.ok(out.ms >= 0);
  assert.equal(out.finish, 'stop');
  assert.equal(out.model, p.model);
  assert.deepEqual(out.toolCalls, []);
  assert.equal(out.usage, null);
  assert.equal(f.calls.length, 1);
  assert.equal(await p.close(), true);
  assert.equal(c.ended, true);
  assert.deepEqual(c.killed, []);
});

test('ordinary history stays in the user field, including an explicit correction', async () => {
  const f = fixture(), p = f.create();
  const q = p.complete({ messages: [
    { role: 'system', content: 'Choose safely.' }, { role: 'user', content: 'Open' },
    { role: 'assistant', content: 'Which?' }, { role: 'user', content: 'Cancel' },
  ] });
  const c = f.children[0], msg = c.records[0];
  assert.equal(msg.system, 'Choose safely.');
  assert.deepEqual(JSON.parse(msg.text).map(t => t.role), ['user', 'assistant', 'user']);
  c.reply({ text: 'Cancel' });
  assert.equal((await q).text, 'Cancel');
  await p.close();
});

test('missing, non-regular and unsupported helpers fail closed without networking', async () => {
  for (const config of [{ regular: false }, { platform: 'linux' }, { platform: 'win32' }, { execPath: 'relative' }, { startError: true }]) {
    const f = fixture(config);
    const p = f.create({ platform: 'darwin', fetch() { assert.fail(); } });
    assert.equal(await p.available(), false);
    await assert.rejects(p.ask({ text: 'PRIVATE' }), typed('unavailable'));
    assert.equal(f.children.length, 0);
    if (!config.startError) assert.equal(f.calls.length, 0);
    await p.close();
  }
  const f = fixture(), p = f.create();
  const status = p.available();
  f.children[0].reply({ available: false });
  assert.equal(await status, false);
  const q = p.ask({ text: 'test' });
  f.children[0].reply({ error: 'unavailable' });
  await assert.rejects(q, typed('unavailable'));
  await p.close();
});

test('limits are in UTF-8 bytes and apply before launching or writing', async () => {
  const f = fixture(), p = f.create();
  for (const text of ['', '  ', 'a\u0000b', '\uD800', [], null]) await assert.rejects(p.ask({ text }), typed('invalid_request'));
  for (const opts of [{ text: '🍎'.repeat(2049) }, { text: 'OK', system: 'é'.repeat(1537) },
    { text: '\u0001'.repeat(3100) }]) await assert.rejects(p.ask(opts), typed('request_too_large'));
  for (const timeoutMs of [0, -1, NaN, Infinity, '10']) await assert.rejects(p.ask({ text: 'X', timeoutMs }), typed('invalid_request'));
  for (const opts of [{ text: 'test', tools: [{}] }, { text: 'test', image: 'blob' }, { text: 'test', images: ['blob'] }])
    await assert.rejects(p.ask(opts), typed('unsupported'));
  for (const messages of [[{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'secret' } }] }],
    [{ role: 'tool', content: 'hello' }], [{ role: 'user', content: 'hello' }, { role: 'system', content: 'override' }]])
    await assert.rejects(p.complete({ messages }), typed('unsupported'));
  assert.equal(f.calls.length, 0);
  const allowed = p.ask({ system: 'é'.repeat(1536), text: '🍎'.repeat(2048) });
  f.children[0].reply({ text: 'X'.repeat(8192) });
  assert.equal((await allowed).text.length, 8192);
  await p.close();
});

test('invalid framing, stale IDs, unexpected keys and invalid UTF-8 discard the child and pending requests', async () => {
  for (const bad of ['{"id":2,"text":"PRIVATE"}\n', '{"id":1,"text":"okay","extra":3}\n', 'x\n',
    '{"id":1,"error":"PRIVATE"}\n', '{"id":1,"available":true}\n', '{"id":1,"text":" "}\n',
    '{"id":1,"text":"A"}\n{"id":2,"text":"B"}\n', '{"id":1,"text":"\\u0000"}\n',
    '{"id":1,"text":"' + 'x'.repeat(8193) + '"}\n', 'x'.repeat(16385),
    Buffer.concat([Buffer.from('{"id":1,"text":"'), Buffer.from([255]), Buffer.from('"}\n')])]) {
    const f = fixture(), p = f.create();
    const q = p.ask({ text: 'PRIVATE', onDelta() { assert.fail(); } });
    const waiting = p.ask({ text: 'second' });
    f.children[0].data(bad);
    await Promise.all([assert.rejects(q, typed('protocol')), assert.rejects(waiting, typed('protocol'))]);
    assert.deepEqual(f.children[0].killed, ['SIGKILL']);
    assert.equal(f.children[0].records.length, 1);
    await p.close();
  }
});

test('one active request and two waiting tasks, including independent queue deadlines', async () => {
  const f = fixture(), p = f.create();
  const one = p.ask({ text: 'first' });
  const second = p.ask({ text: 'pending', timeoutMs: 15 });
  const third = p.ask({ text: 'third' });
  const c = f.children[0];
  await assert.rejects(p.ask({ text: 'over' }), typed('busy'));
  await assert.rejects(second, typed('timeout'));
  assert.equal(c.records.length, 1);
  assert.deepEqual(c.killed, []);
  c.reply({ text: 'A' });
  await one;
  assert.deepEqual(c.records.map(x => x.text), ['first', 'third']);
  c.reply({ text: 'C' });
  assert.equal((await third).text, 'C');
  await p.close();
});

test('aborting active inference kills it and waits for close before serving another request', async () => {
  const f = fixture({ autoClose: false }), p = f.create();
  const abort = new AbortController();
  const one = p.ask({ text: 'first', signal: abort.signal });
  const two = p.ask({ text: 'second' });
  abort.abort();
  const old = f.children[0];
  await assert.rejects(one, typed('aborted'));
  assert.deepEqual(old.killed, ['SIGKILL']);
  old.reply({ text: 'late' });
  assert.equal(f.calls.length, 1);
  old.emit('close');
  await flush();
  assert.equal(f.calls.length, 2);
  old.reply({ text: 'late' });
  f.children[1].reply({ text: 'B' });
  assert.equal((await two).text, 'B');
  const closed = p.close();
  f.children[1].emit('close');
  assert.equal(await closed, true);
});

test('queued and pre-aborted requests do not disrupt other work', async () => {
  const f = fixture(), p = f.create();
  const a = new AbortController();
  a.abort();
  await assert.rejects(p.ask({ text: 'first', signal: a.signal }), typed('aborted'));
  assert.equal(f.calls.length, 0);
  const first = p.ask({ text: 'current' });
  const b = new AbortController();
  const pending = p.ask({ text: 'pending', signal: b.signal });
  b.abort();
  await assert.rejects(pending, typed('aborted'));
  const c = f.children[0];
  assert.deepEqual(c.killed, []);
  c.reply({ text: 'first' });
  assert.equal((await first).text, 'first');
  assert.equal(c.records.length, 1);
  await p.close();
});

test('cancel invalidates already-buffered answers and close aborts the whole queue', async () => {
  const f = fixture(), p = f.create();
  let called = 0;
  const one = p.ask({ text: 'first', onDelta() { called++; } });
  f.children[0].reply({ text: 'text' });
  const cancel = p.cancel();
  await assert.rejects(one, typed('aborted'));
  assert.equal(await cancel, true);
  assert.equal(called, 0);
  const a = p.ask({ text: 'A' }), b = p.ask({ text: 'B' });
  const closed = p.close();
  await Promise.all([assert.rejects(a, typed('aborted')), assert.rejects(b, typed('aborted'))]);
  assert.equal(await closed, true);
  assert.deepEqual(f.children[1].killed, ['SIGKILL']);
  await assert.rejects(p.available(), typed('closed'));
  assert.equal(await p.close(), true);
});

test('active timeout and early pipe termination never retry a prompt or leak diagnostics', async () => {
  const f = fixture(), p = f.create();
  await assert.rejects(p.ask({ text: 'PRIVATE', timeoutMs: 12 }), typed('timeout'));
  assert.deepEqual(f.children[0].killed, ['SIGKILL']);
  for (const action of ['input', 'output', 'spawn', 'eof', 'close']) {
    const result = p.ask({ text: 'PRIVATE' });
    const c = f.children.at(-1);
    if (action === 'eof') c.stdout.emit('end');
    else if (action === 'close') c.emit('close');
    else (action === 'input' ? c.stdin : action === 'output' ? c.stdout : c).emit('error', Error('PRIVATE'));
    await assert.rejects(result, typed('unavailable'));
    assert.equal(c.records.length, 1);
  }
  assert.equal(f.calls.length, 6);
  await p.close();
});

test('the real Tauri Node compatibility shim carries text, checks and close through an isolated fake host', async () => {
  const shims = require.resolve('../tiny/js/node.js'), local = createRequire(shims);
  const subs = {}, actions = [], writes = [], launches = [], signals = [];
  let id = 0;
  const bridge = {
    enc: new TextEncoder(), dec: new TextDecoder(), clock: { setTimeout, clearTimeout, setImmediate },
    on: (key, fn) => { subs[key] = fn; },
    now(op, args, data) {
      actions.push(op);
      if (op === 'app.hello') return { v: { argv: [fixed], exe: fixed, cwd: '/', platform: 'darwin', env: { KEY: 'secret' } } };
      if (op === 'fs.lstat') { assert.equal(args.p, file); return { v: { k: 'f' } }; }
      if (op === 'proc.spawn') { launches.push(args); return { v: { id: ++id, pid: 9800 + id } }; }
      if (op === 'proc.write') {
        const q = JSON.parse(new TextDecoder().decode(data));
        writes.push(q);
        if (q.text !== 'interrupt') {
          const answer = q.check ? { available: true } : { text: 'North 🧭' };
          const body = new TextEncoder().encode(JSON.stringify({ id: q.id, ...answer }) + '\n');
          // Deliberately deliver before stdin.write returns to catch reentrancy.
          subs.proc({ id: args.id, out: 1 }, body);
        }
        return { v: { late: false }, body: new Uint8Array() };
      }
      if (op === 'proc.kill') { signals.push(args.signal); return { v: {} }; }
      if (op === 'proc.end') {
        setImmediate(() => {
          subs.proc({ id: args.id, out: 1, over: true });
          subs.proc({ id: args.id, exit: true, code: 0 });
          subs.proc({ id: args.id, closed: true });
        });
        return { v: {} };
      }
      throw Error('Unexpected host operation ' + op);
    },
  };
  // tiny/build.js resolves bare Buffer dependencies from its own vendor directory.
  const buffer = load('../tiny/js/vendor/buffer', { require: name => local('./vendor/' + name) });
  const host = load('../tiny/js/node.js', {
    require: name => name === './bridge' ? bridge : name === './vendor/buffer' ? buffer : local(name),
    self: { crypto: {}, fetch: () => assert.fail('network') }, AbortSignal: {},
  });
  const p = apple(host.process, host.modules)();
  assert.equal(await p.available(), true);
  assert.equal((await p.ask({ system: 'Choose', text: 'Direction' })).text, 'North 🧭');
  const q = p.ask({ text: 'interrupt' });
  const stopped = p.cancel();
  await assert.rejects(q, typed('aborted'));
  assert.equal(await stopped, true);
  assert.equal(await p.available(), true);
  assert.equal(await p.close(), true);
  assert.equal(launches.length, 2);
  for (const opt of launches) {
    assert.equal(opt.file, file);
    assert.deepEqual(opt.env, {});
    assert.deepEqual(opt.args, []);
    assert.deepEqual(opt.how, ['pipe', 'pipe', 'ignore']);
    assert.equal(opt.shell, false);
  }
  assert.deepEqual(signals, [9]);
  assert.deepEqual(writes.map(r => r.id), [1, 2, 3, 4]);
  assert.equal(actions.some(op => op.startsWith('net.')), false);
});
