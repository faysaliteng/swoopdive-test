'use strict';
const fields = ['actor','app','recipient','content','amount','action'];
function preview(intent) {
  if (!intent || intent.secret || intent.action === 'enter-secret') throw Error('Secret entry stays with the user');
  if (!['shortcut','model','policy'].includes(intent.actor)) throw Error('untrusted actor');
  if (Object.keys(intent).some(k => !fields.includes(k)) || fields.some(k => typeof intent[k] !== 'string' || intent[k].length > 8192) ||
      !intent.app.trim() || !intent.action.trim()) throw Error('incomplete action');
  return Object.freeze(Object.fromEntries(fields.map(k => [k,intent[k]])));
}
// Host-only admission for an explicitly registered adapter. This is deliberately
// separate from the desktop app's existing per-app questions.
function supervised({ confirm, apply, clock = () => performance.now(), ttl = 20000 }) {
  if (![confirm,apply].every(f => typeof f === 'function') || !Number.isFinite(ttl) || ttl <= 0 || ttl > 60000) throw Error('invalid supervised adapter');
  let generation = 0;
  return Object.freeze({
    profile: 'Supervised',
    cancel() { generation++; },
    async run(intent) {
      const frozen = preview(intent); const expires = clock() + ttl;
      const ticket = ++generation;
      const accepted = await confirm(Object.freeze({...frozen, expires}));
      if (ticket !== generation) throw Error('approval canceled');
      generation++;
      if (accepted !== true) throw Error('approval refused');
      if (!(clock() < expires)) throw Error('approval expired');
      const current = preview(intent);
      if (fields.some(k => current[k] !== frozen[k])) throw Error('destination or action changed');
      return apply(frozen);
    },
  });
}
// Local inference accepts literal loopback endpoints only. No DNS names, LAN
// services or redirects. The caller must also trust its local model process.
function loopback(base) {
  try {
    const u = new URL(base);
    return ['http:','https:'].includes(u.protocol) && ['127.0.0.1','[::1]'].includes(u.hostname) && !u.username && !u.password;
  } catch { return false; }
}
function requireLocal(base) {
  if (!loopback(base)) throw Error('offline session requires a literal loopback endpoint');
}
/**
 * @typedef {object} Capability
 * @property {string} model
 * @property {boolean} local
 * @property {boolean} text
 * @property {boolean} image
 * @property {boolean} audio
 * @property {boolean|null} toolStreaming
 * @property {boolean|null} cancellation
 * @property {string|null} geometry
 * @property {number|null} price
 * @property {number|null} firstCorrectMs
 */
/** @returns {Capability} Advertised support only. Unknown measurements stay null. */
function capabilities({ model, local = false, image = false, audio = false, geometry = null }) {
  return Object.freeze({ model:String(model || ''), local, text:true, image:!!image, audio:!!audio,
    toolStreaming:null, cancellation:null, geometry:image ? geometry : null, price:null, firstCorrectMs:null });
}
function chooseRoute(routes, { localOnly = false, visual = false, audio = false, hasControls = false } = {}) {
  const available = routes.filter(r => r.text && (!localOnly || r.local === true) && (!audio || r.audio));
  const route = available.find(r => !visual || r.image);
  if (route) return { route, mode:visual ? 'image' : 'text' };
  return available.length && hasControls ? { route:available[0], mode:'controls' } : null;
}
// A stream adapter receives a synthetic question and an AbortSignal. No screenshot,
// provider key or microphone is involved. Chunks need not end on JSON boundaries.
async function probe(stream, timeoutMs = 1000) {
  const controller = new AbortController();
  const start = performance.now(); let timer; let chunks = 0;
  const question = { text:'Select the blue control', controls:{A:'red',B:'blue'} };
  const failed = reason => ({correct:false,reason,chunks,firstCorrectMs:null});
  const read = async () => {
    let text = '';
    for await (const chunk of stream(question,controller.signal)) {
      if (controller.signal.aborted) return failed('timeout');
      if (typeof chunk !== 'string' || ++chunks > 256 || text.length + chunk.length > 8192) return failed('malformed');
      text += chunk;
    }
    let result;
    try { result = JSON.parse(text); } catch { return failed('malformed'); }
    if (result?.refusal) return failed('refused');
    if (result?.control !== 'B' || Object.keys(result).length !== 1) return failed('incorrect');
    return {correct:true,chunks,firstCorrectMs:performance.now() - start};
  };
  try {
    return await Promise.race([read(),new Promise(resolve => {
      timer = setTimeout(() => { resolve(failed('timeout')); controller.abort(); },timeoutMs);
    })]);
  } catch { return failed('lost'); }
  finally { clearTimeout(timer); controller.abort(); }
}
module.exports = { supervised, capabilities, chooseRoute, requireLocal, loopback, probe };
