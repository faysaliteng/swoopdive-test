'use strict';
// Rectangular minimum-cost assignment. Rows are detections. Add a private miss
// column per row so a forbidden association is never necessary. O(n²m).
function assign(costs) {
  const n = costs.length;
  if (!n) return [];
  const m = costs[0].length;
  if (m < n || costs.some(row => row.length !== m || !row.every(Number.isFinite))) throw Error('Invalid cost matrix');
  const u = new Float64Array(n + 1), v = new Float64Array(m + 1);
  const owner = new Int32Array(m + 1), back = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    owner[0] = i;
    const best = new Float64Array(m + 1).fill(Infinity);
    const used = new Uint8Array(m + 1);
    let at = 0;
    do {
      used[at] = 1;
      const r = owner[at];
      let next = 0, delta = Infinity;
      for (let j = 1; j <= m; j++) if (!used[j]) {
        const d = costs[r - 1][j - 1] - u[r] - v[j];
        if (d < best[j]) { best[j] = d; back[j] = at; }
        if (best[j] < delta) { next = j; delta = best[j]; }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) { u[owner[j]] += delta; v[j] -= delta; }
        else best[j] -= delta;
      }
      at = next;
    } while (owner[at]);
    do { const prev = back[at]; owner[at] = owner[prev]; at = prev; } while (at);
  }
  const answer = new Array(n);
  for (let j = 1; j <= m; j++) if (owner[j]) answer[owner[j] - 1] = j - 1;
  return answer;
}
if (typeof module !== 'undefined' && module.exports) module.exports = { assign };
else globalThis.SwoopAssignment = { assign };
