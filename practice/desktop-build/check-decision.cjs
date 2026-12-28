'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPlay } = require(path.basename(__dirname) === 'desktop-build' ? '../../src/plays' : '../src/plays');

const width = 300, height = 160;
function generatedFrame(cx, nativeImage) {
  // Electron's 32-bit Windows bitmap format uses BGRA. Keep alpha opaque.
  const bytes = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const hit = Math.abs(x - cx) <= 8 && Math.abs(y - 80) <= 8;
    bytes.writeUInt32LE(hit ? 0xff31d9f2 : 0xff071a29, (y * width + x) * 4);
  }
  let pixels = bytes;
  if (nativeImage) {
    const image = nativeImage.createFromBitmap(bytes, { width, height, scaleFactor: 1 });
    const decoded = nativeImage.createFromBuffer(image.toPNG());
    assert.deepEqual(decoded.getSize(), { width, height });
    pixels = decoded.toBitmap({ scaleFactor: 1 });
    assert.ok(pixels.equals(bytes), 'Native PNG round trip changed the synthetic frame');
  }
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    rgb[i] = pixels[j + 2]; rgb[i + 1] = pixels[j + 1]; rgb[i + 2] = pixels[j];
  }
  return rgb.toString('base64');
}

// No helper, devices, credentials or OS input. Both callbacks are private test doubles.
async function trial(nativeImage) {
  let time = 1000, frame = 0;
  const moves = [];
  const play = createPlay({
    source: 'let a = gameView(0,0,299,159,[[50,80]],40); for(let i=0;i<9;i++){a=gameView(); if(a.targets[0].state==="aim")move(a.targets[0].px,a.targets[0].py)} return a.targets[0].state',
    ms: 2500, now: () => time, toPoint: (x, y) => ({x, y}), toSeen: ({x, y}) => ({x, y}),
    eyes: async ({ ask, after }) => {
      const { part } = ask[0];
      assert.deepEqual([part.x, part.y, part.w, part.h, part.sampleW, part.sampleH], [0,0,width,height,width,height]);
      if (frame) assert.equal(after, frame);
      const rgb = generatedFrame(50 + frame * 3, nativeImage);
      time += 16;
      return { ok: true, frame: ++frame, at: time, saw: [{ ...part, rgb }] };
    },
    hand: async (action, valid) => {
      if (action.do === 'off') return {ok:true};
      assert.equal(action.do, 'move');
      assert.ok(valid());
      const { x, y } = action;
      assert.ok(x >= 0 && x < width && y >= 0 && y < height);
      moves.push({ frame, x, y });
      return {ok:true};
    }
  });
  const result = await play.run;
  assert.ok(result.ok, result.why);
  assert.equal(frame, 10);
  assert.equal(result.why, 'it gave back aim');
  assert.ok(moves.length >= 2 && moves.at(-1).x > moves[0].x, 'Expected rightward movement');
  const last = moves.at(-1);
  assert.equal(last.frame, frame);
  assert.ok(Math.abs(last.y - 80) <= 5 && Math.abs(last.x - 84.5) <= 8, 'Prediction missed the moving square');
  let unsafeMoves = 0;
  const stale = createPlay({
    source: 'gameView(0,0,299,159,[[50,80]],40); move(50,80)',
    ms: 2500, now: () => time, toPoint: (x, y) => ({x, y}), toSeen: ({x, y}) => ({x, y}),
    eyes: async ({ask}) => ({
      ok:true, frame:1, at:time - 500, saw:[{...ask[0].part, rgb:generatedFrame(50, nativeImage)}]
    }),
    hand: async action => {
      if (action.do !== 'off') unsafeMoves++;
      return {ok:true};
    }
  });
  const rejected = await stale.run;
  assert.equal(rejected.ok, false);
  assert.match(rejected.why, /stale game frame/i);
  assert.equal(unsafeMoves, 0);
  return {ok:true, platform:process.platform, source:'synthetic', nativePng:!!nativeImage,
    simulatedFrameMs:16, delayMs:40, frames:frame, simulatedMoves:moves.length, last, staleFrameBlocked:true };
}

function launch() {
  const { app, nativeImage } = require('electron');
  const temp = app.getPath('temp');
  const profile = fs.mkdtempSync(path.join(temp, 'Glint-decision-check-'));
  for (const name of ['userData','sessionData','crashDumps']) app.setPath(name, profile);
  setTimeout(() => app.exit(63), 25000);
  app.whenReady().then(async () => {
    assert.ok(nativeImage, 'Electron nativeImage unavailable');
    const metrics = await trial(nativeImage);
    const id = process.env.GLINT_DIAGNOSTIC_ID;
    if (id) {
      assert.match(id, /^[0-9a-f]{32}$/);
      const dir = path.join(temp, 'Glint-r6-report-' + id);
      const stat = fs.lstatSync(dir);
      assert.ok(stat.isDirectory() && !stat.isSymbolicLink());
      fs.writeFileSync(path.join(dir, 'decision-result.json'), JSON.stringify(metrics), {flag:'wx'});
    }
    console.log(JSON.stringify(metrics));
    app.exit(0);
  }).catch(error => {
    console.error(error.message);
    app.exit(61);
  });
}

module.exports = { trial, launch };
