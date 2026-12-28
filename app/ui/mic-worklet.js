'use strict';
/**
 * Send mono 16 kHz audio in 32 ms frames. Usually the browser does the rate
 * conversion. Some hosts only support a context at the hardware rate.
 * A phase table of windowed sinc filters suppresses frequencies above the
 * output Nyquist limit before decimation. Keep phase across render quanta.
 */
const TARGET = 16000;
const PHASES = 64;
function kernel(rate, phase) {
  const cutoff = 0.45 * Math.min(1, TARGET / rate);
  const coeff = new Float32Array(63);
  let total = 0;
  for (let j = 0; j < coeff.length; j++) {
    const a = Math.PI * (j - 31 - phase / PHASES);
    const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / 62);
    coeff[j] = window * (a ? Math.sin(2 * cutoff * a) / a : 2 * cutoff);
    total += coeff[j];
  }
  for (let j = 0; j < coeff.length; j++) coeff[j] /= total;
  return coeff;
}
class Samples extends AudioWorkletProcessor {
  constructor() {
    super();
    this.b = new Float32Array(512);
    this.n = 0;
    this.rate = typeof sampleRate === 'number' && sampleRate > 0 ? sampleRate : TARGET;
    if (this.rate !== TARGET) {
      this.filters = Array.from({ length: PHASES }, (_, i) => kernel(this.rate, i));
      this.ring = new Float32Array(64);
      this.pos = 0;
      this.until = 0;
    }
  }
  push(value) {
    this.b[this.n++] = value;
    if (this.n === this.b.length) {
      this.port.postMessage(this.b, [this.b.buffer]);
      this.b = new Float32Array(512);
      this.n = 0;
    }
  }
  process([input]) {
    const x = input && input[0];
    if (!x) return true;
    for (let i = 0; i < x.length; i++) {
      const s = Number.isFinite(x[i]) ? x[i] : 0;
      if (!this.filters) { this.push(s); continue; }
      this.ring[this.pos] = s;
      while (this.until <= 0) {
        const coeff = this.filters[Math.floor(-this.until * PHASES / TARGET)];
        let y = 0;
        for (let j = 0; j < coeff.length; j++) y += coeff[j] * this.ring[(this.pos - j) & 63];
        this.push(y);
        this.until += this.rate;
      }
      this.until -= TARGET;
      this.pos = (this.pos + 1) & 63;
    }
    return true;
  }
}
registerProcessor('samples', Samples);
