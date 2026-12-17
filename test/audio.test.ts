import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waveFile, decodeWave, downmix, identical, peaks } from '../src/audio';
import {
  analyze,
  segments,
  describe,
  signature,
  warp,
  FFT,
  DIM,
  periodogram,
  hzToMel,
  melToHz,
} from '../src/spectrum';
import { RATE, MIN } from '../src/domain';

const tone = (hz = 800, rate = RATE, n = rate) =>
  Float32Array.from({ length: n }, (_, i) => 0.72 * Math.sin((2 * Math.PI * hz * i) / rate));
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, a) => s + a * a, 0) / x.length);
test('WAV round trip preserves normalized samples within one LSB', () => {
  const x = tone(),
    a = waveFile(x);
  assert(identical(x, decodeWave(a)));
  assert.equal(a.length, 44 + 2 * RATE);
  assert(!identical(x, tone(200)));
});
test('decoder refuses malformed sizes, bad blocks and incomplete frames', () => {
  const a = waveFile(tone());
  assert.throws(() => decodeWave(a.subarray(8)));
  assert.throws(() => decodeWave(a.subarray(0, a.length - 1)));
  const b = a.slice();
  b[32] = 0;
  assert.throws(() => decodeWave(b));
  const d = a.slice();
  d[40] = 1;
  assert.throws(() => decodeWave(d));
});
test('channel cancellation, nonfinite rejection and anti-aliasing', () => {
  const a = tone(440, 48000);
  const b = downmix([a], 48000);
  assert.equal(b.length, RATE);
  assert(rms(b) > 0.49);
  assert(rms(downmix([tone(12000, 48000)], 48000)) < 0.012);
  assert.equal(rms(downmix([a, a.map((v) => -v)], 48000)), 0);
  a[0] = NaN;
  assert.throws(() => downmix([a], 48000));
});
test('full scale edge values are clamped and peak extraction sees a spike', () => {
  const x = new Float32Array(1600);
  x[299] = 1;
  x[300] = -1;
  const y = decodeWave(waveFile(x));
  assert.equal(y[299], 32767 / 32768);
  assert.equal(y[300], -1);
  assert.equal(Math.max(...peaks(x, 0, x.length, 80)), 1);
});
test('FFT agrees with independent direct DFT including Nyquist', () => {
  const x = tone(873.32);
  const p = new Float64Array(FFT / 2 + 1);
  periodogram(x, 13, p, new Float64Array(FFT), new Float64Array(FFT));
  for (let k = 0; k <= FFT / 2; k++) {
    let r = 0,
      b = 0;
    for (let i = 0; i < FFT; i++) {
      const z = x[13 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT - 1)));
      r += z * Math.cos((i * k * 2 * Math.PI) / FFT);
      b += z * Math.sin((i * k * 2 * Math.PI) / FFT);
    }
    assert(Math.abs(p[k] - (r * r + b * b) / (FFT * FFT)) < 1e-12);
  }
});
test('silence and minimum-size clips give finite descriptors', () => {
  for (const n of [MIN, MIN + 1, 31231]) {
    const data = analyze(new Float32Array(n)),
      r = { start: 0, end: n };
    const v = describe(data, r);
    assert.equal(v.length, DIM);
    assert(v.every(Number.isFinite));
    assert.equal(warp(signature(data, r), signature(data, r)), 0);
  }
  for (const hz of [0, 50, 1200, 7900]) assert(Math.abs(melToHz(hzToMel(hz)) - hz) < 1e-8);
});
test('segmentation exactly partitions a track across quiet tails and impulses', () => {
  for (const n of [MIN, 8000, 16000, 58000, 179125]) {
    const x = tone(220, RATE, n);
    for (let j = 0; j < n; j++) if (j % 9310 < 5500) x[j] = 0;
    const parts = segments(analyze(x), n, 1.25);
    assert.equal(parts[0].start, 0);
    assert.equal(parts.at(-1)?.end, n);
    for (let i = 0; i < parts.length; i++) {
      assert.equal(parts[i].start, parts[i - 1]?.end ?? 0);
      assert(parts[i].end - parts[i].start <= 20000);
      assert(parts[i].end - parts[i].start >= MIN);
    }
  }
});
test('time-warp distance is symmetric and ranks the same tone ahead of a different one', () => {
  const f = (hz: number, n: number) => signature(analyze(tone(hz, RATE, n)), { start: 0, end: n });
  const a = f(520, 8000),
    b = f(520, 15000),
    c = f(3200, 4000);
  assert(warp(a, b) < warp(a, c));
  assert(Math.abs(warp(a, c) - warp(c, a)) < 1e-9);
});
