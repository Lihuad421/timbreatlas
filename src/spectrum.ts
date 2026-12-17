import { RATE, MIN, clamp, check } from './domain';

export const FFT = 512,
  HOP = 256,
  MEL = 48;
export const FEATURE_VERSION = 'atlas-logmel-v1';
const CEP = 14;
export const DIM = CEP * 3 + 10;
export type FeatureMap = {
  frames: number;
  spec: Uint8Array;
  cep: Float32Array;
  stats: Float32Array;
  flux: Float32Array;
};
export type Region = { start: number; end: number };
export const hzToMel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
export const melToHz = (mel: number) => 700 * (10 ** (mel / 2595) - 1);
const win = Float64Array.from(
  { length: FFT },
  (_, j) => 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / (FFT - 1)),
);
const reversed = Uint16Array.from({ length: FFT }, (_, n) => {
  let y = 0;
  for (let i = 1; i < FFT; i *= 2) {
    y = y * 2 + (n & 1);
    n >>= 1;
  }
  return y;
});
const cosine = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / FFT));
const sine = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / FFT));
const filters = Array.from({ length: MEL }, (_, j) => {
  const edge = (i: number) => (melToHz((hzToMel(RATE / 2) * i) / (MEL + 1)) * FFT) / RATE;
  const a = edge(j),
    b = edge(j + 1),
    c = edge(j + 2);
  const points: [number, number][] = [];
  for (let x = Math.ceil(a); x < c; x++)
    points.push([x, Math.min((x - a) / (b - a), (c - x) / (c - b))]);
  return points;
});
const dct = Array.from({ length: CEP }, (_, j) =>
  Float64Array.from(
    { length: MEL },
    (_, i) => Math.cos((Math.PI * j * (i + 0.5)) / MEL) * Math.sqrt((j ? 2 : 1) / MEL),
  ),
);

/** Radix-2 decimation in time. Reuse the power buffer and both scratch buffers. */
export function periodogram(
  pcm: Float32Array,
  start: number,
  power: Float64Array,
  re: Float64Array,
  im: Float64Array,
) {
  im.fill(0);
  for (let i = 0; i < FFT; i++) re[reversed[i]] = (pcm[start + i] ?? 0) * win[i];
  for (let half = 1; half < FFT; half *= 2) {
    const step = FFT / (2 * half);
    for (let i = 0; i < FFT; i += half * 2)
      for (let j = 0; j < half; j++) {
        const u = i + j,
          v = u + half,
          k = j * step;
        const r = cosine[k] * re[v] - sine[k] * im[v],
          b = cosine[k] * im[v] + sine[k] * re[v];
        re[v] = re[u] - r;
        im[v] = im[u] - b;
        re[u] += r;
        im[u] += b;
      }
  }
  for (let j = 0; j <= FFT / 2; j++) power[j] = (re[j] * re[j] + im[j] * im[j]) / (FFT * FFT);
}
export function analyze(pcm: Float32Array): FeatureMap {
  check(pcm.length >= MIN, '音轨太短');
  const frames = Math.max(1, Math.ceil((pcm.length - FFT) / HOP) + 1);
  const spec = new Uint8Array(frames * MEL),
    cep = new Float32Array(frames * CEP);
  const flux = new Float32Array(frames),
    stats = new Float32Array(frames * 5);
  const re = new Float64Array(FFT),
    im = new Float64Array(FFT),
    power = new Float64Array(FFT / 2 + 1);
  const prev = new Float64Array(MEL),
    db = new Float64Array(MEL);
  for (let f = 0; f < frames; f++) {
    const i = f * HOP;
    periodogram(pcm, i, power, re, im);
    let mass = 0,
      weighted = 0,
      log = 0,
      energy = 0,
      crossings = 0;
    for (let j = 1; j < power.length; j++) {
      const v = power[j] + 1e-14;
      mass += v;
      weighted += v * j;
      log += Math.log(v);
    }
    for (let j = 0; j < FFT && i + j < pcm.length; j++) {
      const v = pcm[i + j];
      if (j > 0 && v * pcm[i + j - 1] < 0) crossings++;
      energy += v * v;
    }
    let novelty = 0;
    for (let m = 0; m < MEL; m++) {
      let sum = 0;
      for (const [bin, w] of filters[m]) sum += power[bin] * w;
      db[m] = 10 * Math.log10(1e-10 + sum);
      spec[f * MEL + m] = Math.round(255 * clamp((db[m] + 94) / 78));
      const magnitude = Math.sqrt(sum);
      novelty += Math.max(0, magnitude - prev[m]);
      prev[m] = magnitude;
    }
    flux[f] = f ? novelty : 0;
    stats[5 * f] = 10 * Math.log10(1e-10 + energy / FFT);
    stats[5 * f + 1] = weighted / mass / (FFT / 2);
    stats[5 * f + 2] = Math.exp(log / (FFT / 2)) / (mass / (FFT / 2));
    stats[5 * f + 3] = crossings / FFT;
    stats[5 * f + 4] = flux[f];
    for (let k = 0; k < CEP; k++) {
      let v = 0;
      for (let j = 0; j < MEL; j++) v += db[j] * dct[k][j];
      cep[f * CEP + k] = v;
    }
  }
  return { frames, spec, cep, stats, flux };
}

function frameRange(a: FeatureMap, segment: Region): [number, number] {
  // Only pool full frames inside the label. A partial frame is a fallback for the edge case.
  const first = clamp(Math.ceil(segment.start / HOP), 0, a.frames - 1);
  return [first, clamp(Math.floor((segment.end - FFT) / HOP) + 1, first + 1, a.frames)];
}
export function describe(a: FeatureMap, region: Region): number[] {
  const [lo, hi] = frameRange(a, region);
  const features: number[] = [];
  for (let j = 0; j < CEP + 5; j++) {
    let sum = 0,
      sq = 0,
      delta = 0,
      last = 0;
    for (let f = lo; f < hi; f++) {
      const x = j < CEP ? a.cep[f * CEP + j] : a.stats[5 * f + j - CEP];
      sum += x;
      sq += x * x;
      if (f > lo) delta += Math.abs(x - last);
      last = x;
    }
    const mean = sum / (hi - lo);
    features.push(mean, Math.sqrt(Math.max(0, sq / (hi - lo) - mean * mean)));
    if (j < CEP) features.push(delta / Math.max(1, hi - lo - 1));
  }
  return features;
}

function median(xs: number[]) {
  const x = xs.sort((a, b) => a - b);
  return x[x.length >> 1];
}

/** Robust onset boundaries with hard length caps, including continuous ambiences. */
export function segments(a: FeatureMap, length: number, maxSeconds = 3.6): Region[] {
  check(Number.isFinite(maxSeconds) && maxSeconds >= 0.8 && maxSeconds <= 30, '片段长度设置无效');
  const points = [0],
    maxLength = Math.round(maxSeconds * RATE);
  const minLength = Math.min(Math.round(0.65 * RATE), Math.floor(maxLength / 2));
  for (let j = 2; j < a.frames - 2; j++) {
    const v = a.flux[j];
    if (v < 0.008 || v < a.flux[j - 1] || v <= a.flux[j + 1]) continue;
    const env = Array.from(a.flux.subarray(Math.max(0, j - 20), j + 21));
    const center = median(env);
    const mad = median(env.map((x) => Math.abs(x - center)));
    const t = j * HOP;
    if (
      v > center + 5 * Math.max(mad, 0.002) &&
      t - points.at(-1)! >= minLength &&
      length - t >= minLength
    )
      points.push(t);
  }
  points.push(length);
  const out: Region[] = [];
  for (let i = 1; i < points.length; i++) {
    const base = points[i - 1],
      size = points[i] - base;
    const parts = Math.ceil(size / maxLength);
    for (let j = 0; j < parts; j++)
      out.push({
        start: base + Math.round((size * j) / parts),
        end: base + Math.round((size * (j + 1)) / parts),
      });
  }
  return out;
}

export function signature(a: FeatureMap, r: Region, count = 28) {
  const [lo, hi] = frameRange(a, r);
  const m = Math.min(hi - lo, count);
  const out = new Float32Array(m * (CEP - 1));
  for (let i = 0; i < m; i++) {
    const start = lo + Math.floor((i * (hi - lo)) / m),
      end = lo + Math.floor(((i + 1) * (hi - lo)) / m);
    let norm = 0;
    for (let k = 1; k < CEP; k++) {
      let sum = 0;
      for (let f = start; f < end; f++) sum += a.cep[f * CEP + k];
      out[i * (CEP - 1) + k - 1] = sum / (end - start);
      norm += (sum / (end - start)) ** 2;
    }
    for (let k = 0; k < CEP - 1; k++) out[i * (CEP - 1) + k] /= Math.max(1, Math.sqrt(norm));
  }
  return out;
}
/** Symmetric time warping on normalized, gain-independent, short cepstral sequences. */
export function warp(a: Float32Array, b: Float32Array) {
  const dim = CEP - 1,
    n = a.length / dim,
    m = b.length / dim;
  check(n > 0 && m > 0 && Number.isInteger(n) && Number.isInteger(m), '频谱序列无效');
  let prev = new Float64Array(m + 1).fill(Infinity),
    cur = prev.slice();
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur[0] = Infinity;
    for (let j = 1; j <= m; j++) {
      let cost = 0;
      for (let k = 0; k < dim; k++) cost += (a[(i - 1) * dim + k] - b[(j - 1) * dim + k]) ** 2;
      cur[j] = cost + Math.min(prev[j - 1], prev[j] + 0.01, cur[j - 1] + 0.01);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m] / (m + n);
}
