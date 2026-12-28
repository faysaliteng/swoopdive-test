'use strict';
// Exercise the installed launcher's compile/load path with its built-in version
// mode. Never start its input server, monitor, capture or badge.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const bridge = require('../src/win-helper.js');

assert.equal(process.platform, 'win32');
assert.equal(process.arch, 'x64');
const root = path.resolve(__dirname, '..');
const launcher = path.resolve(root, 'native/computer-helper-win/AkronUiaHelper.ps1');
assert.equal(path.resolve(bridge.scriptPath()), launcher);
const source = fs.readFileSync(path.join(path.dirname(launcher), 'AkronWinHelper.cs'), 'utf8');
const version = /public\s+const\s+string\s+VERSION\s*=\s*"([0-9.]+)";/.exec(source);
assert.ok(version, 'No version in the installed Windows helper source');
const began = Date.now();
// Respect the user's Windows policy. All arguments go straight to the process.
// Standard input closes immediately and no device or action request is sent.
const result = spawnSync(bridge.powershell(), [
  '-NoLogo', '-NoProfile', '-NonInteractive', '-File', launcher, '--version'
], {
  cwd:root, input:'', encoding:'utf8', shell:false, windowsHide:true, timeout:60000, maxBuffer:128 * 1024
});
if (result.error) throw result.error;
if (result.status !== 0) {
  const reason = String(result.stderr || result.stdout || 'no output').trim().slice(0, 1200);
  throw Error('Windows helper launch failed with code ' + result.status + '. ' + reason);
}
assert.equal(result.stdout.trim(), version[1], 'Unexpected helper version response');
console.log(JSON.stringify({ok:true, platform:process.platform, mode:'version',
  helperVersion:version[1], elapsedMs:Date.now()-began, capture:false, actions:0}));
