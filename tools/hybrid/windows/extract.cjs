'use strict';
// A test-only assembly. Never compile the desktop helper or start its launcher.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(s).digest('hex');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8').replace(/\r\n/g,'\n');
const source=read('../../../native/computer-helper-win/AkronWinHelper.cs');
const template=read('board.cs.in');
const expected='1fe9159e4aa0c99590596037166e3797b039c8144f80155fdd84ee370a13fa33';
const ranges=[
  [38,38],       // HelperError
  [185,194],     // typed fields and clocks
  [946,946], [948,983], // release debts and repayment worker, excluding Shut()
  [1078,1078], [1357,1389], // PAD_ENTER and Combo
  [1857,1857], [1860,1864], // Ms, Mean. Never copy Dots' desktop handle.
  [2229,2239],   // QuickClick
  [2250,2689]    // sampled Eyes, foreground checks, Hand, hold watchdog
];

function extract(original=source, fixture=template) {
  assert.equal(hash(original),expected,'Review the helper and all ranges before updating the hash');
  const lines=original.split('\n');
  const chunks=ranges.map(([first,last])=>lines.slice(first-1,last).join('\n'));
  const marker='  // INSERT AUDITED HELPER METHODS HERE';
  assert.equal(fixture.split(marker).length,2);
  const compiled=fixture.replace(marker,()=>chunks.join('\n'));
  // The one permitted managed reader consumes only the private UTF-8 input pipe.
  const scan=compiled.replace('new System.IO.StreamReader(Console.OpenStandardInput(),new System.Text.UTF8Encoding(false,true))','');
  assert.doesNotMatch(scan,/\b(?:DllImport|LibraryImport|extern|dynamic|SendKeys|SendInput|PostMessage|SendMessage|GetDC|FromHwnd|FromHdc|CopyFromScreen|PrintWindow|BitBlt|GraphicsCapture|Screen|Desktop|Clipboard|Cursor|Process|Activator|Reflection|LoadLibrary|SetWindowsHookEx|SetForegroundWindow|SetCursorPos|SetWindowPos|Application)\b|\.(?:Show|Activate|Focus|BringToFront|Select|ShowDialog)\s*\(|\bSystem\.(?:IO|Net|Diagnostics\.Process)\b/);
  const allowed=['ClientToScreen','DwmFlush','GetAncestor','GetClientRect','GetCursorPos',
    'GetForegroundWindow','GetSystemMetrics','IsIconic','IsWindowVisible','POINT','RECT','VkKeyScan'];
  for(const [,call] of compiled.matchAll(/\bNative\.(\w+)/g))assert.ok(allowed.includes(call),call);
  assert.match(compiled,/class Native\s*{/);
  assert.match(compiled,/class Arena\s*:\s*Form/);
  assert.match(compiled,/DrawToBitmap\(/);
  return {compiled,audit:{helperSHA256:expected,templateSHA256:hash(fixture),ranges,
    extractedSHA256:hash(chunks.join('\n')),assemblySourceSHA256:hash(compiled)}};
}

function verify() {
  assert.throws(()=>extract(source.replace('age <= 120','age <= 1200')),/Review the helper/);
  assert.throws(()=>extract(source,'\n[DllImport("unavailable")]\n'+template));
  assert.throws(()=>extract(source,template.replace('DrawToBitmap(', 'CopyFromScreen(')));
  assert.throws(()=>extract(source,template+'\nNative.Unreviewed();'));
  assert.throws(()=>extract(source,template+'\nSystem.IO.File.ReadAllBytes("not-allowed");'));
  assert.throws(()=>extract(source,template+'\nform.Show();'));
  return extract();
}
module.exports={verify,hash};
