'use strict';
// Synthetic pixels only. The same tracker and corpus as practice/native-vision-bench.py.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {replay} = require('../../../practice/clock-corpus.cjs');
const {decodeRows} = require('../../../app/lib/native-vision.js');
const root = path.resolve(__dirname, '../../..');
const model = path.join(root, 'app/lib/vision-model/nanodet.onnx');

async function run(command, python) {
  const args = python ? ['-I', '-B', '-u', path.join(root, 'tiny/src/vision_cpu.py'), model] : [model];
  const env = process.platform === 'win32' ? {SystemRoot: process.env.SystemRoot} : {};
  const start = performance.now();
  const worker = spawn(path.resolve(command), args, {env, cwd: path.dirname(model), windowsHide: true});
  let pending = null, failed = false, firstMs;
  const records = [];
  function fail(err) {
    failed = true;
    if (pending) pending.reject(err);
    pending = null;
    worker.kill();
  }
  const done = new Promise(resolve => worker.on('close', (code, signal) => {
    if (pending) fail(new Error('Worker exited during inference'));
    resolve({code, signal});
  }));
  worker.on('error', fail);
  worker.stdin.on('error', fail);
  worker.stderr.on('data', () => fail(new Error('Unexpected worker stderr')));
  worker.stdout.on('data', chunk => {
    try {
      assert.ok(pending && pending.buffer.length + chunk.length <= 65540);
      const data = pending.buffer = Buffer.concat([pending.buffer, chunk]);
      if (data.length < 4) return;
      const n = data.readUInt32LE();
      assert.ok(n >= 2 && n <= 65536 && data.length <= n+4);
      if (data.length < n+4) return;
      const rows = JSON.parse(data.subarray(4).toString('ascii'));
      const boxes = decodeRows(rows);
      firstMs ??= performance.now()-start;
      records.push(rows);
      clearTimeout(pending.timer);
      pending.resolve(boxes);
      pending = null;
    } catch (e) { fail(e); }
  });
  const infer = frame => new Promise((resolve, reject) => {
    assert.ok(!failed && !pending && frame.byteLength === 320*180*4);
    const timer = setTimeout(() => fail(new Error('Worker timeout')), 30000);
    timer.unref();
    pending = {resolve, reject, timer, buffer: Buffer.alloc(0)};
    worker.stdin.write(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength));
  });
  try {
    const report = [await replay(infer, false), await replay(infer, true)];
    worker.stdin.end();
    const timer = setTimeout(() => fail(new Error('Worker did not stop on EOF')), 5000);
    timer.unref();
    const status = await done;
    clearTimeout(timer);
    assert.deepEqual(status, {code: 0, signal: null});
    assert.ok(!failed && !pending && records.length === 716);
    return {backend: python ? 'python' : 'native', firstMs, report, responses: records.length,
            rowsSHA256: createHash('sha256').update(JSON.stringify(records)).digest('hex')};
  } finally {
    if (worker.exitCode === null) worker.kill();
  }
}

if (require.main === module) {
  assert.ok(process.argv.length === 3 || (process.argv.length === 4 && process.argv[3] === '--python'));
  run(process.argv[2], process.argv.includes('--python')).then(r => console.log(JSON.stringify(r)));
}
