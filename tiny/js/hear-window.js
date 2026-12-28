'use strict';
/** Stands for app/lib/hear-window.js: what this computer plays comes from Rust (src/sound.rs, crates/sound) instead of a hidden window; the same functions and the same answers. */
const bridge = require('./bridge'); const { oops } = bridge;
function early() {}
/** @param {object} o { onSound(samples), onOver(why) } */
function createHearWindow({ onSound, onOver = () => {} }) {
  let n = 0; let on = false;
  bridge.on('sound', (e, body) => { if (!on || e.n !== n) return; if (e.kind === 'over') { on = false; onOver(String(e.why).slice(0, 200)); } else if (e.kind === 'sound' && body?.length && body.length % 4 === 0 && body.length <= 64000) { const b = new Uint8Array(body); onSound(new Float32Array(b.buffer, 0, b.length >> 2)); } }); // copied: numbers of four bytes have to begin at a multiple of four
  const shut = () => { on = false; return bridge.go('sound.stop', { n: ++n }).catch(oops); };
  return {
    async open(yes) { if (!yes) { await shut(); return { ok: true }; } if (on) return { ok: true }; const mine = ++n; on = true; let v; try { v = (await bridge.go('sound.start', { n: mine })).v; } catch (e) { v = { ok: false, error: `The sound of this computer cannot be heard: ${String((e && e.message) || e).slice(0, 120)}` }; } if (mine !== n || (!on && v.ok)) return { ok: false, error: 'capture stopped' }; if (!v.ok) on = false; return v; },
    close: shut,
  };
}
module.exports = { createHearWindow, early };
