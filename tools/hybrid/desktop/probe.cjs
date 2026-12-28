'use strict';
// Runs inside staged Electron in Node mode. No renderer, capture, credentials or physical inputs.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { Worker } = require('node:worker_threads');
const root = path.resolve(process.argv[2]);
const local = name => require(path.join(root, name));
assert.equal(process.versions.electron, '45.8.2');
assert.equal(process.arch, 'x64');
assert.equal(require('node:crypto').createHash('sha256')
    .update(fs.readFileSync(path.join(root, 'app/lib/vision-model/nanodet.onnx'))).digest('hex'),
  '4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186');

async function probe() {
  // Run separately from Sherpa's DLLs, as the app does.
  assert.equal(local('node_modules/onnxruntime-node/package.json').version, '1.22.0');
  const { createVisionHost } = local('app/lib/vision-host.js');
  let workerError;
  const host = createVisionHost(() => {
    const worker = new Worker(path.join(root,'app/lib/vision-worker.js'));
    worker.on('error', err => {workerError = err;});
    return worker;
  });
  const timings = [];
  try {
    for (let i = 0; i < 3; i++) {
      const frame = new Uint8ClampedArray(320 * 180 * 4);
      frame.fill(255);
      for (let y = 85; y < 95; y++) for (let x = 60 + i * 12; x < 70 + i * 12; x++) {
        const p = (y * 320 + x) * 4;
        frame[p + 1] = frame[p + 2] = 0;
      }
      const start = performance.now();
      const result = await host.detect(frame);
      if (workerError) throw workerError;
      assert.equal(result.ok, true, 'Staged vision worker failed or timed out');
      assert.ok(Array.isArray(result.boxes));
      timings.push(Math.round(performance.now()-start));
    }
  } finally { host.stop(); }
  const result = await local('practice/check-decision.cjs').trial();
  assert.equal(result.frames,10);
  assert.equal(result.staleFrameBlocked,true);
  assert.ok(result.simulatedMoves > 0);
  console.log(JSON.stringify({nanoDetCpuMs:timings, syntheticDecision:result,
    scope:'Model inference on generated pixels. Separate gameplay test with simulated input. No accuracy or device claim.'}));
}
probe().catch(e => { console.error(e); process.exitCode = 1; });
