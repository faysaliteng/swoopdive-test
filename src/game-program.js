'use strict';

// Only platforms with native checks for window identity and sample age.
// Keep chat and continuous sessions on the same rules.
const gamePlatform = platform => platform === 'win32' || platform === 'darwin';

// An X11 client has to be chosen outside the model session. Programs
// remain disabled there. Only the bounded motion compiler can start it.
function linuxGame(platform, env = process.env) {
  if (platform !== 'linux' || env.WAYLAND_DISPLAY ||
      (env.XDG_SESSION_TYPE && env.XDG_SESSION_TYPE.toLowerCase() !== 'x11') ||
      !/^:\d+(?:\.\d+)?$/.test(env.DISPLAY || '')) return false;
  const token = env.SWOOPDIVE_X11_GAME || '';
  if (!/^[1-9]\d{0,9}:[1-9]\d{0,9}$/.test(token)) return false;
  const [pid,id] = token.split(':').map(Number);
  return pid > 1 && pid <= 2147483647 && id > 1 && id <= 4294967295;
}
const motionPlatform = platform => gamePlatform(platform) || linuxGame(platform);
const linuxGuide = 'Only when the user asks to play the selected foreground X11 practice game, look at its visible board and use one react step with when="program" and intent. Never supply program code. Check progress with goes=true or stop with off=true. Stop on any change of focus. Only a client accepting window-specific input can respond.';

function gameStepError(a) {
  if (a.action !== 'react' || a.when !== 'program' ||
      Object.keys(a).some(k => !['action','when','program','ms','off','goes'].includes(k))) {
    return 'Use one react program step without other fields. The current picture is supplied automatically.';
  }
  if (['off','goes'].some(k => a[k] !== undefined && typeof a[k] !== 'boolean') ||
      [a.program !== undefined, a.off === true, a.goes === true].filter(Boolean).length !== 1) {
    return 'Provide one program, off=true or goes=true.';
  }
  const { amiss, LONGEST } = require('./plays');
  if (a.ms !== undefined && (!Number.isInteger(a.ms) || a.ms < 200 || a.ms > LONGEST)) return 'Choose a duration between 200 and 600000 ms.';
  if (a.program === undefined) return '';
  if (typeof a.program !== 'string' || !a.program.trim()) return 'The game program needs source text.';
  const wrong = amiss(a.program);
  if (wrong) return wrong;
  // A single program starts by establishing its foreground game window.
  // Reject nested actions inside the initial coordinates and shadowed calls.
  const root = require('./small-js').parse(a.program).list;
  const first = root[0];
  const call = first?.t === 'do' ? first.e : first?.t === 'names' ? first.list[0]?.e : null;
  const numeric = n => n?.t === 'val' && Number.isFinite(n.v);
  const rows = (n,width,limit) => n?.t === 'arr' && n.list.length<=limit &&
    n.list.every(row => row?.t === 'arr' && row.list.length === width && row.list.every(numeric));
  if (call?.t !== 'call' || call.f.t !== 'id' || call.f.v !== 'gameView' ||
      root.some(n => n.t === 'def' && n.v === 'gameView') ||
      call.args.length < 4 || call.args.length > 9 || !call.args.every((n,i) => i === 4 ? rows(n,2,6) : i === 6 ? rows(n,10,16) : i === 7 ? n?.t === 'val' && typeof n.v === 'string' && n.v.length <= 60 : i === 8 ? n?.t === 'arr' && n.list.length === 2 && n.list.every(numeric) : numeric(n))) {
    return 'Begin with gameView using literal coordinates and optional target pairs, delay, color regions, game title and grid shape.';
  }
  return '';
}
module.exports = {gameStepError, gamePlatform, linuxGame, motionPlatform, linuxGuide};
