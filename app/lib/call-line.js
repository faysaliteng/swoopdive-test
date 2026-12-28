'use strict';
/**
 * The way of SwoopDive's voice into a call. Programs that make calls take everything that comes out of a loudspeaker out of their microphone again, so the voice
 * goes past the room: into "SwoopDive Voice", a microphone made of software (native/voice-mac), which is the microphone of the computer while the call goes on.
 * Where there is none, `open` says so, and the loudspeaker is used as before.
 * @param {Function} native () → the helper: { line({ do, … }) }; without `line` this computer has no such way
 */
const NAME = 'SwoopDive Voice';
function createCallLine({ native, usb = () => false }) {
  const OPEN = () => ({ do: 'open', usb: usb() === true }); // `usb`: the user has ticked that the microphone calls itself one with a USB plug; without that some programs do not list it
  // Invalidate a sentence before retrying a failed transport. A late
  // response after hush or close does not authorize repeating its PCM.
  let life = 0, audio = 0;
  const canceled = () => ({ok:false,canceled:true});
  let on = false; const ask = async (x) => { try { const n = native(); return n && n.line ? (await n.line(x)) || { ok: false } : { ok: false }; } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) }; } };
  const pcm = (s) => { const b = Buffer.alloc(s.samples.length * 2); for (let i = 0; i < s.samples.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s.samples[i])) * 32767), i * 2); return b.toString('base64'); };
  return {
    on: () => on,
    /** { there, mic, uses }: whether it is installed, the computer's microphone, and those the program with this pid has open. */
    state: (pid = 0) => ask({ do: 'state', pid }),
    async open() {
      const mine = ++life;
      audio++;
      const r = await ask(OPEN());
      if (mine !== life) {
        if (!on && r.ok) await ask({do:'close'});
        return canceled();
      }
      on = r.ok === true;
      return {ok:on,there:r.there === true,error:r.error || ''};
    },
    async say(s) {
      if (!on) return canceled();
      const mine = audio;
      const x = {do:'say',pcm:pcm(s),rate:s.rate};
      const r = await ask(x);
      if (!on || mine !== audio) return canceled();
      if (r.ok) return r;
      const b = await ask(OPEN());
      if (!on && b.ok) await ask({do:'close'});
      if (!on || mine !== audio) return canceled();
      if (!b.ok) return r;
      const retry = await ask(x);
      return on && mine === audio ? retry : canceled();
    },
    async keep() {
      if (!on) return true;
      const mine = life;
      const s = await ask({do:'state'});
      if (mine !== life || !on || (s.ok && s.on)) return true;
      const r = await ask(OPEN());
      if (!on && r.ok) await ask({do:'close'});
      return mine !== life || r.ok === true;
    },
    hush() { audio++; if (on) ask({do:'hush'}); },
    /** Before anything is dialled. A program that was started before the microphone was installed does not know it: when it is named in `text` and not in a call, it is started anew. → { restarted: [names] } */
    async ahead(text, speaks = true) { const mine = life; const f = await ask({ do: 'fresh', text: String(text || '').slice(0, 4000) }); if (speaks && mine === life) await this.open(); return { ok: on, restarted: Array.isArray(f.restarted) ? f.restarted : [] }; },
    /** Has this program been running since before the microphone was installed? */
    async older(pid) { return pid ? (await ask({ do: 'state', pid })).older === true : false; },
    /** The tick was changed, or the computer has been started: told at once, so that a program that is opened later lists it. */
    dress: () => ask({ do: 'dress', usb: usb() === true }),
    async close() { life++; audio++; if (!on) return; on = false; await ask({ do: 'close' }); },
    /** Does the program of the call listen to it? true, or the name of the microphone it has open instead; null when that cannot be told. */
    async taken(pid) { if (!on || !pid) return null; const { uses } = await ask({ do: 'state', pid }); return !Array.isArray(uses) || !uses.length ? null : uses.some((n) => n.includes(NAME)) ? true : uses[0]; },
  };
}
module.exports = { createCallLine, NAME };
