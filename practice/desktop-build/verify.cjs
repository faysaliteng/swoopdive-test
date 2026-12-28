'use strict';
// Execute in a staged Electron binary with ELECTRON_RUN_AS_NODE=1. No microphone, mouse, display, IPC or service access.
const { strict: assert } = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(process.argv[2]);
const local = rel => require(path.join(root, rel));
const { name, main } = local('package.json');
assert.equal(process.versions.electron, '45.8.2');
assert.equal(name, 'glint-motion-lab');
let verifiedSources;
if (process.platform === 'win32') {
  const { createHash } = require('node:crypto');
  const entries = JSON.parse(fs.readFileSync(path.join(root, 'practice/source-digests.json'), 'utf8'));
  const helper = 'native/computer-helper-win/';
  for (const rel of ['index.js', 'src/plays.js', 'src/game-view.js', 'src/game-vision.js',
    'src/win-helper.js', helper + 'AkronUiaHelper.ps1', helper + 'AkronWinHelper.cs']) {
    assert.ok(Object.hasOwn(entries, rel), 'Missing packaged source ' + rel);
  }
  for (const [rel, digest] of Object.entries(entries)) {
    const file = path.resolve(root, rel);
    assert.ok(file.startsWith(root + path.sep) && !fs.lstatSync(file).isSymbolicLink());
    assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), digest, 'Changed source ' + rel);
  }
  const bridge = local('src/win-helper.js');
  assert.equal(path.resolve(bridge.scriptPath()), path.resolve(root, helper + 'AkronUiaHelper.ps1'));
  verifiedSources = Object.keys(entries).length;
}
assert.equal(typeof local('index.js').createAgent, 'function');
assert.equal(typeof local('src/motion-eye.js').createMotionEye().update, 'function');
assert.equal(typeof local('app/lib/ears.js').createEars, 'function');
assert.equal(typeof local('node_modules/sherpa-onnx-node').OfflineRecognizer, 'function');
if (process.platform === 'linux') {
  const helper = local('src/linux-helper.js').locate({env: {}, resourcesPath: ''});
  assert(helper && helper.startsWith(root + path.sep));
  fs.accessSync(helper, fs.constants.X_OK);
}
for (const rel of [main, 'app/preload.js', 'app/ui/box.html', 'app/ui/index.html', 'app/ui/motion-logo.svg',
                   'app/licenses/sherpa-onnx.txt', 'app/licenses/onnxruntime.txt']) {
  fs.accessSync(path.join(root, rel), fs.constants.R_OK);
}
const ui = path.join(root, 'app/ui');
for (const file of fs.readdirSync(ui).filter(x => x.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(ui, file), 'utf8');
  for (const [, rel] of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"'?#]+)/gi)) {
    fs.accessSync(path.join(ui, rel), fs.constants.R_OK);
  }
}
console.log(JSON.stringify({name, electron:process.versions.electron, node:process.version,
  platform:process.platform, arch:process.arch, startupImportsAndAssets:true, verifiedSources}));
