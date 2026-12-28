'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PAGE = pathToFileURL(path.join(__dirname, '..', 'ui', 'index.html')).href;
// The settings page carries platform, theme and accessibility settings in its query.
const settingsPage = (url) => typeof url === 'string' && url.split(/[?#]/, 1)[0] === PAGE;
const localOrigin = (url) => url === 'file://' || url === 'file:///' || settingsPage(url);

function trusted(win, contents) {
  return !!win && !win.isDestroyed() && win.isVisible() && !!contents &&
    win.webContents === contents && !contents.isDestroyed() &&
    settingsPage(contents.getURL()) && settingsPage(contents.mainFrame.url);
}

// The window title comes from another program. Keep it on one line and out of
// the menu mnemonic, accelerator and text direction syntax.
function title(source, index) {
  const type = source.id.startsWith('screen:') ? 'Screen' : 'Window';
  const name = String(source.name || '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
  const label = name.length > 90 ? name.slice(0, 89) + '…' : name;
  return `${type} ${index + 1}${label ? ' — ' + label : ''}`;
}

/** Bind once to the default session. The separate system sound session stays isolated.
 * The returned function only allows Chromium's permission preflight. Every stream
 * still needs a matching main frame, a gesture, a selection and a confirmation.
 */
function installDisplayShare({ electron, currentWindow, timeoutMs = 90000 }) {
  const { session, desktopCapturer, Menu, dialog } = electron;
  const own = session.defaultSession;
  if (typeof own.setDisplayMediaRequestHandler !== 'function') return () => false;
  let pending = false;

  own.setDisplayMediaRequestHandler(async (request, callback) => {
    // A navigating or destroyed frame can invalidate Electron's callback.
    const reply = (choice) => { try { callback(choice); } catch { /* frame gone */ } };
    if (pending) return reply({});
    pending = true;
    let done = false;
    let timer, menu, win, contents;
    const abort = new AbortController();
    const finish = (video) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      win?.removeListener('hide', cancel);
      win?.removeListener('closed', cancel);
      contents?.removeListener('did-start-navigation', cancel);
      contents?.removeListener('render-process-gone', cancel);
      contents?.removeListener('destroyed', cancel);
      abort.abort();
      try { if (menu) menu.closePopup(win); } catch { /* owner gone */ }
      pending = false;
      reply(video ? { video } : {});
    };
    const cancel = () => finish(null);
    const valid = () => !done && currentWindow() === win && trusted(win, contents) &&
      request.frame === contents.mainFrame && localOrigin(request.securityOrigin);
    try {
      win = currentWindow();
      contents = win?.webContents;
      if (!request || request.userGesture !== true || request.videoRequested !== true ||
          request.audioRequested !== false || !valid() || !win.isFocused()) return cancel();

      win.once('hide', cancel);
      win.once('closed', cancel);
      contents.once('did-start-navigation', cancel);
      contents.once('render-process-gone', cancel);
      contents.once('destroyed', cancel);
      timer = setTimeout(cancel, timeoutMs);

      // No thumbnails or source IDs cross into the renderer. On PipeWire the
      // portal can return one source. It still requires an explicit choice.
      const sources = await desktopCapturer.getSources({
        types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false,
      });
      if (!valid()) return cancel();
      const appWindows = new Set(electron.BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId()));
      const choices = sources.filter((s) => s && typeof s.id === 'string' &&
        /^(screen|window):.+/.test(s.id) && !appWindows.has(s.id));
      if (!choices.length) return cancel();
      const picked = await new Promise((resolve) => {
        menu = Menu.buildFromTemplate([
          { label: 'Cancel', click: () => resolve(null) },
          { type: 'separator' },
          ...choices.map((source, index) => {
            const label = title(source, index);
            return { label: label.replace(/&/g, '&&'), click: () => resolve({ source, label }) };
          }),
        ]);
        // Some native menus notify close before dispatching the selected item.
        menu.popup({ window: win, callback: () => setImmediate(() => resolve(null)) });
      });
      menu = null;
      if (!picked || !valid()) return cancel();
      const result = await dialog.showMessageBox(win, {
        type: 'question', title: 'SwoopDive', message: 'Share live video with SwoopDive?',
        detail: `${picked.label}\n\nEverything visible in this source can be read. No audio will be shared.`,
        buttons: ['Cancel', 'Share video'], cancelId: 0, defaultId: 0, noLink: true, signal: abort.signal,
      });
      if (result.response !== 1 || !valid()) return cancel();
      finish(picked.source);
    } catch { cancel(); }
  }, { useSystemPicker: false });

  return (contents, permission, details, origin) => {
    try {
      if (permission !== 'display-capture' || !details || details.isMainFrame === false ||
          !trusted(currentWindow(), contents)) return false;
      if (origin !== undefined && !localOrigin(origin)) return false;
      if (details.securityOrigin !== undefined && !localOrigin(details.securityOrigin)) return false;
      if (details.requestingUrl !== undefined && !settingsPage(details.requestingUrl)) return false;
      if (details.mediaType && details.mediaType !== 'video') return false;
      if (details.mediaTypes && !details.mediaTypes.every((kind) => kind === 'video')) return false;
      return origin !== undefined || details.securityOrigin !== undefined || details.requestingUrl !== undefined;
    } catch { return false; }
  };
}

module.exports = { installDisplayShare };
