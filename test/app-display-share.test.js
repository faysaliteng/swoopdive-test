'use strict';
require('./helpers/seal');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { EventEmitter } = require('node:events');
const { installDisplayShare } = require('../app/lib/display-share');

const page = pathToFileURL(path.join(__dirname, '..', 'app', 'ui', 'index.html')).href + '?os=linux&glass=solid';
const tick = () => new Promise((resolve) => setImmediate(resolve));

function setup(timeoutMs = 2000) {
  const frame = { url: page };
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: frame, getURL: () => frame.url, isDestroyed: () => false,
  });
  const win = Object.assign(new EventEmitter(), {
    webContents: contents, isVisible: () => true, isFocused: () => true,
    isDestroyed: () => false, getMediaSourceId: () => 'window:1:0',
  });
  const app = {
    win, contents, current: win, menus: [], dialogs: [], scans: [],
    request: { frame, userGesture: true, securityOrigin: 'file:///', videoRequested: true, audioRequested: false },
    sources: [
      { name: 'Settings', id: 'window:1:0' }, { name: 'Bar', id: 'window:2:0' },
      { name: 'Full display', id: 'screen:0:0' }, { name: 'Jump & Run\n\u202e', id: 'window:3:0' },
    ],
    confirm: async () => ({ response: 1 }),
  };
  const electron = {
    session: { defaultSession: { setDisplayMediaRequestHandler(fn, opts) { app.handler = fn; app.opts = opts; } } },
    BrowserWindow: { getAllWindows: () => [win, { getMediaSourceId: () => 'window:2:0' }] },
    desktopCapturer: { async getSources(opts) { app.scans.push(opts); return app.sources; } },
    Menu: { buildFromTemplate(items) {
      return {
        popup(opts) {
          app.menus.push({ items, ...opts });
          if (app.select !== undefined) { items[app.select].click(); opts.callback(); }
        },
        closePopup() { app.menus.at(-1).callback(); },
      };
    } },
    dialog: { showMessageBox(owner, opts) { app.dialogs.push({ owner, ...opts }); return app.confirm(); } },
  };
  app.preflight = installDisplayShare({ electron, currentWindow: () => app.current, timeoutMs });
  app.open = (patch = {}) => new Promise((resolve) => app.handler({ ...app.request, ...patch }, resolve));
  return app;
}

test('display share allows preflight only for screen video on the trusted main page', () => {
  const { preflight, contents, win } = setup();
  const details = { requestingUrl: page, isMainFrame: true };
  assert.equal(preflight(contents, 'display-capture', details), true);
  assert.equal(preflight(contents, 'display-capture', { securityOrigin: 'file:///' }, 'file://'), true);
  for (const permission of ['media', 'camera', 'microphone', 'notifications']) {
    assert.equal(preflight(contents, permission, details), false);
  }
  for (const wrong of [null, {}, { ...contents }]) {
    assert.equal(preflight(wrong, 'display-capture', details), false);
  }
  assert.equal(preflight(contents, 'display-capture', null), false);
  assert.equal(preflight(contents, 'display-capture', {}), false);
  for (const wrong of [{ isMainFrame: false }, { requestingUrl: page.replace('index.html', 'box.html') },
    { requestingUrl: 'https://example.com' }, { securityOrigin: 'file://elsewhere/' },
    { mediaType: 'audio' }, { mediaTypes: ['audio', 'video'] }]) {
    assert.equal(preflight(contents, 'display-capture', { ...details, ...wrong }), false);
  }
  assert.equal(preflight(contents, 'display-capture', details, 'https://example.com'), false);
  win.isVisible = () => false;
  assert.equal(preflight(contents, 'display-capture', details), false);
  const unsupported = installDisplayShare({ electron: { session: { defaultSession: {} } }, currentWindow: () => win });
  assert.equal(unsupported(contents, 'display-capture', details), false);
});

test('display share grants only the explicitly chosen video after native confirmation', async () => {
  const a = setup();
  assert.deepEqual(a.opts, { useSystemPicker: false });
  a.select = 3; // Cancel, separator, display, game
  assert.deepEqual(await a.open(), { video: a.sources[3] });
  assert.deepEqual(a.scans, [{ types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false }]);
  assert.equal(a.menus[0].window, a.win);
  assert.equal(a.menus[0].items.length, 4);
  assert.match(a.menus[0].items[3].label, /Jump && Run$/);
  assert.equal(a.dialogs[0].owner, a.win);
  assert.equal(a.dialogs[0].defaultId, 0);
  assert.equal(a.dialogs[0].cancelId, 0);
  assert.match(a.dialogs[0].detail, /Jump & Run/);
  assert.doesNotMatch(a.dialogs[0].detail, /\u202e/);
  assert.deepEqual(a.contents.eventNames(), []);
  assert.deepEqual(a.win.eventNames(), []);
  a.confirm = async () => ({ response: 0 });
  assert.deepEqual(await a.open(), {});
  assert.equal(a.dialogs.length, 2, 'no persistent grant');
});

test('display share rejects other frames, missing gestures, untrusted origins and audio before enumeration', async () => {
  const a = setup();
  for (const patch of [{ frame: null }, { frame: { url: page } }, { securityOrigin: 'https://example.com' },
    { securityOrigin: undefined }, { videoRequested: false }, { userGesture: false },
    { userGesture: undefined }, { audioRequested: true }, { audioRequested: undefined }]) {
    assert.deepEqual(await a.open(patch), {});
  }
  a.request.frame.url = page.replace('index.html', 'box.html');
  assert.deepEqual(await a.open(), {});
  a.request.frame.url = page;
  a.win.isFocused = () => false;
  assert.deepEqual(await a.open(), {});
  a.current = null;
  assert.deepEqual(await a.open(), {});
  assert.equal(a.scans.length, 0);
});

test('a sole portal source still requires a choice and overlapping requests cannot use it', async () => {
  const a = setup();
  a.sources = [a.sources[2]];
  const opening = a.open();
  await tick();
  assert.equal(a.menus.length, 1);
  assert.equal(a.dialogs.length, 0);
  assert.deepEqual(await a.open(), {});
  assert.equal(a.scans.length, 1);
  a.menus[0].callback(); // dismissed with Escape
  assert.deepEqual(await opening, {});
  a.select = 0;
  assert.deepEqual(await a.open(), {});
  assert.equal(a.dialogs.length, 0);
  a.select = 2;
  assert.deepEqual(await a.open(), { video: a.sources[0] });
});

test('display share cancels on navigation, hide, shutdown, crash or frame replacement during selection', async () => {
  for (const event of ['did-start-navigation', 'hide', 'closed', 'render-process-gone', 'destroyed']) {
    const a = setup();
    const replies = [];
    const running = a.handler(a.request, (r) => replies.push(r));
    await tick();
    (['hide', 'closed'].includes(event) ? a.win : a.contents).emit(event);
    a.menus[0].items[2].click();
    await running;
    assert.deepEqual(replies, [{}]);
    assert.equal(a.dialogs.length, 0);
    assert.deepEqual(a.contents.eventNames(), []);
    assert.deepEqual(a.win.eventNames(), []);
  }
  const a = setup();
  a.select = 2;
  a.confirm = async () => {
    a.contents.mainFrame = { url: page };
    return { response: 1 };
  };
  assert.deepEqual(await a.open(), {});
});

test('display share denies empty, invalid or failed enumeration, dialog errors and timed out prompts', async () => {
  const a = setup();
  a.select = 2;
  const good = a.sources;
  a.sources = [null, { id: 'camera:0' }, ...good.slice(0, 2)];
  assert.deepEqual(await a.open(), {});
  a.sources = Promise.reject(new Error('permission denied'));
  assert.deepEqual(await a.open(), {});
  assert.equal(a.menus.length, 0);
  a.sources = good;
  a.confirm = async () => { throw new Error('window destroyed'); };
  assert.deepEqual(await a.open(), {});
  const b = setup(20);
  assert.deepEqual(await b.open(), {});
  b.select = 2;
  assert.deepEqual(await b.open(), { video: b.sources[2] });
});
