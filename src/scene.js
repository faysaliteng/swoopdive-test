'use strict';
// A crop origin is already in desktop points. Remove padding in pixels,
// undo clockwise rotation, then scale each axis into desktop points.
function toScreen(x, y, m, coords = 'px') {
  const { width, height, originX = 0, originY = 0, rotation = 0, pad = {}, scale = 1 } = m;
  const { left = 0, top = 0, right = 0, bottom = 0 } = pad;
  if (![width,height,originX,originY,scale,left,top,right,bottom].every(Number.isFinite) ||
      Math.min(left,right,top,bottom) < 0 || !(width > left + right && height > top + bottom && scale > 0)) return null;
  const w = width - left - right, h = height - top - bottom;
  let u = (Number(x) * (coords === 'k1000' ? width / 1000 : 1) - left) / w;
  let v = (Number(y) * (coords === 'k1000' ? height / 1000 : 1) - top) / h;
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
  if (rotation === 90) [u,v] = [v,1-u];
  else if (rotation === 180) [u,v] = [1-u,1-v];
  else if (rotation === 270) [u,v] = [1-v,u];
  else if (rotation !== 0) return null;
  const pw = m.pointsWidth || (rotation % 180 ? h : w) / scale;
  const ph = m.pointsHeight || (rotation % 180 ? w : h) / scale;
  if (![pw,ph].every(n => Number.isFinite(n) && n > 0)) return null;
  return {x:Math.round(originX + u * pw), y:Math.round(originY + v * ph)};
}
const validRect = f => f && [f.x,f.y,f.w,f.h].every(Number.isFinite) && f.w > 0 && f.h > 0;
const contains = (f,x,y) => x >= f.x && y >= f.y && x < f.x + f.w && y < f.y + f.h;
const rect = ({x,y,w,h}) => ({x,y,w,h});
const sensitive = e => e.secure || /password|secure/i.test(e.role || e.kind || '');
function buildScene(id, time, snap = {}, observations = []) {
  const elements = (snap.elements || []).slice(0,256);
  const controls = [];
  for (const [i,e] of elements.entries()) {
    if (!validRect(e.frame) || sensitive(e) || e.off || e.enabled === false || e.windowIndex > 0) continue;
    const frame = rect(e.frame);
    let label = String(e.label || '').trim();
    if (!label) {
      // Only enrich an existing control. OCR or vision may never create an action.
      const votes = observations.filter(o => o.frameId === id && validRect(o) && !sensitive(o) &&
        contains(frame,o.x + o.w/2,o.y + o.h/2) && !elements.some(s => sensitive(s) && validRect(s.frame) &&
          contains(s.frame,o.x + o.w/2,o.y + o.h/2)));
      const names = new Set(votes.map(o => String(o.text || '').trim()).filter(Boolean));
      if (names.size === 1) label = [...names][0];
    }
    if (!label || label.length > 160) continue;
    controls.push({ id: String(id) + '/' + i, label, frame, role: String(e.role || e.kind || '') });
  }
  const scope = JSON.stringify([snap.displayId ?? null, snap.app?.pid, snap.app?.name, snap.windowId,
    snap.focusedWindow, validRect(snap.windowFrame) ? rect(snap.windowFrame) : null]);
  return { id, time, scope, focus: snap.focus?.id ?? null, controls,
    at(x,y) {
      const hits = controls.filter(c => contains(c.frame,x,y));
      return hits.length === 1 ? hits[0] : null;
    } };
}
const reference = /^(?:that one|the second one|the one i just hovered)$/i;
function createTimeline({ ttl = 6000, limit = 48 } = {}) {
  const scenes = [], points = [];
  const keep = (items,item) => {
    if (!Number.isFinite(item.time) || items.at(-1)?.time > item.time) return;
    items.push(item);
    while (items.length > limit || items[0].time < item.time - ttl) items.shift();
  };
  return {
    clear() { scenes.length = points.length = 0; },
    observe(id,time,snap,labels) { keep(scenes,buildScene(id,time,snap,labels)); },
    point(time,x,y) { if ([x,y].every(Number.isFinite)) keep(points,{time,x,y}); },
    resolve(name,onset,snap,now,uncertainty = 50) {
      const ask = { why:'The reference is ambiguous or has expired. Ask the user to name the control or point again.' };
      if (!reference.test(name) || !snap || ![onset,now,uncertainty].every(Number.isFinite) ||
          uncertainty < 0 || now < onset || now - onset > ttl) return ask;
      const lo = onset - uncertainty, hi = onset + uncertainty;
      const scene = scenes.findLast(s => s.time <= lo);
      if (!scene || now - scene.time > ttl || !snap.app || !(snap.windowId || snap.focusedWindow || validRect(snap.windowFrame))) return ask;
      const current = buildScene(-1,now,snap);
      if (scene.scope !== current.scope || scenes.some(s => s.time > lo && s.time <= hi)) return ask;
      let item;
      if (/second/i.test(name)) item = scene.controls[1];
      else {
        const point = points.findLast(p => p.time <= lo);
        if (!point || onset - point.time > 1600 || point.time < scene.time || points.some(p => p.time > lo && p.time <= hi)) return ask;
        item = scene.at(point.x,point.y);
      }
      if (!item) return ask;
      const same = c => c.label === item.label && c.role === item.role;
      const hits = current.controls.filter(same);
      if (hits.length !== 1 || scene.controls.filter(same).length !== 1) return ask;
      const f = hits[0].frame;
      const pt = {x:Math.round(f.x + f.w/2),y:Math.round(f.y + f.h/2)};
      if (current.at(pt.x,pt.y) !== hits[0]) return ask;
      return {pt, of:hits[0], state:null};
    },
  };
}
module.exports = { toScreen, buildScene, createTimeline, reference };
