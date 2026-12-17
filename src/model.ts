import { clamp, check, random, type Tag } from './domain';
import { DIM, FEATURE_VERSION } from './spectrum';

export type Row = { id: string; track: string; label: string | null; x: number[] };
export type Normalizer = { mu: number[]; inv: number[] };
type Member = { seed: number; bandwidth: number; w: number[][] };
export type AtlasModel = {
  format: 'timbreatlas-1';
  features: string;
  classes: Tag[];
  scale: Normalizer;
  members: Member[];
};
export type Prediction = { label: string | null; p: number[]; entropy: number; disagreement: number };
export type Metrics = {
  heldOut: { id: string; actual: number; predicted: number; winner: number; fold: number }[];
  accuracy: number;
  macroF1: number;
  confusion: number[][];
  perClass: { support: number; precision: number; recall: number; f1: number }[];
  folds: number;
  count: number;
  missing: number;
  brier: number;
  unsupported: number;
};
export type Review = {
  points: Record<string, [number, number]>;
  scores: Record<string, Prediction>;
  queue: { id: string; value: number; distance: number }[];
  model: AtlasModel | null;
  validation: Metrics | null;
  conflicts: { id: string; other: string }[];
};

export const RFF = 64;
const MEMBERS = 3,
  P = DIM + RFF + 1;
const zeros = (n: number) => Array<number>(n).fill(0);
const softmax = (logits: number[]) => {
  const peak = Math.max(...logits);
  const a = logits.map((x) => Math.exp(x - peak)),
    z = a.reduce((s, t) => s + t, 0);
  return a.map((x) => x / z);
};
const argmax = (p: number[]) => p.indexOf(Math.max(...p));
function entropy(p: number[]) {
  return p.reduce((s, x) => s - (x > 0 ? x * Math.log(x) : 0), 0) / Math.log(Math.max(2, p.length));
}
export function normalizer(rows: Row[]): Normalizer {
  check(rows.length, '训练样本不足');
  const mu = zeros(DIM),
    squares = zeros(DIM);
  let n = 0;
  for (const r of rows) {
    n++;
    check(r.x.length === DIM && r.x.every(Number.isFinite), '特征向量错误');
    for (let j = 0; j < DIM; j++) {
      const d = r.x[j] - mu[j];
      mu[j] += d / n;
      squares[j] += d * (r.x[j] - mu[j]);
    }
  }
  return { mu, inv: squares.map((v) => 1 / Math.max(1e-5, Math.sqrt(Math.max(0, v / n)))) };
}
export function standard(x: number[], s: Normalizer) {
  return x.map((v, j) => clamp((v - s.mu[j]) * s.inv[j], -4, 4) / Math.sqrt(DIM));
}
function inner(a: number[], b: number[]) {
  let v = 0;
  for (let i = 0; i < a.length; i++) v += a[i] * b[i];
  return v;
}
export function d2(a: number[], b: number[]) {
  let sum = 0;
  for (let j = 0; j < a.length; j++) sum += (a[j] - b[j]) ** 2;
  return sum;
}
function projection(member: Member) {
  const rand = random(member.seed);
  const base = Array.from({ length: RFF }, () => ({
    dir: Array.from(
      { length: DIM },
      () => (Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())) / member.bandwidth,
    ),
    phase: 2 * Math.PI * rand(),
  }));
  return (x: number[]) => [
    ...x.map((v) => v * 0.8),
    ...base.map((p) => Math.cos(inner(p.dir, x) + p.phase) * Math.sqrt(2 / RFF)),
    0.55,
  ];
}
function shuffle<T>(a: T[], rand: () => number) {
  for (let j = a.length - 1; j > 0; j--) {
    const k = Math.floor(rand() * (j + 1));
    [a[j], a[k]] = [a[k], a[j]];
  }
  return a;
}

/** Seeded random Fourier features + linear skip; balanced stochastic cross entropy. */
export function fit(samples: Row[], tags: Tag[]): AtlasModel | null {
  const rows = samples.filter((r) => r.label !== null);
  const classes = tags.filter((t) => rows.some((r) => r.label === t.id));
  if (classes.length < 2) return null;
  const scale = normalizer(rows);
  const xs = rows.map((r) => standard(r.x, scale)),
    ys = rows.map((r) => classes.findIndex((t) => t.id === r.label));
  const counts = zeros(classes.length);
  for (const y of ys) {
    check(y >= 0, '未知训练标签');
    counts[y]++;
  }
  const members: Member[] = Array.from({ length: MEMBERS }, (_, m) => {
    const member = {
      seed: 12347 + m * 83,
      bandwidth: [0.55, 0.92, 1.55][m],
      w: classes.map(() => zeros(P)),
    };
    const z = xs.map(projection(member)),
      rand = random(821 + m);
    const order = z.map((_, i) => i);
    for (let epoch = 0; epoch < 18; epoch++) {
      const rate = 0.5 / (1 + epoch * 0.13) / Math.max(1, Math.sqrt(rows.length / 80));
      for (const i of shuffle(order, rand)) {
        const p = softmax(member.w.map((w) => inner(w, z[i])));
        const lr = rate * Math.sqrt(rows.length / (counts[ys[i]] * classes.length));
        for (let k = 0; k < member.w.length; k++) {
          const delta = lr * ((k === ys[i] ? 1 : 0) - p[k]);
          const w = member.w[k];
          for (let j = 0; j < P; j++) w[j] += delta * z[i][j] - 0.0004 * rate * w[j];
        }
      }
    }
    return member;
  });
  return { format: 'timbreatlas-1', features: FEATURE_VERSION, classes, scale, members };
}

export function predictor(model: AtlasModel): (x: number[]) => Prediction {
  const projections = model.members.map(projection);
  return (x) => {
    const v = standard(x, model.scale);
    const p = zeros(model.classes.length);
    let expected = 0;
    for (let i = 0; i < model.members.length; i++) {
      const z = projections[i](v);
      const pk = softmax(model.members[i].w.map((w) => inner(w, z)));
      expected += entropy(pk);
      pk.forEach((val, j) => (p[j] += val / model.members.length));
    }
    const h = entropy(p);
    return {
      label: model.classes[argmax(p)].id,
      p,
      entropy: h,
      disagreement: Math.max(0, h - expected / model.members.length),
    };
  };
}
export function readModel(raw: unknown): AtlasModel {
  const m = raw as AtlasModel;
  const valid = (a: number[], n: number) =>
    Array.isArray(a) && a.length === n && a.every((x) => Number.isFinite(x) && Math.abs(x) < 1e8);
  check(m?.format === 'timbreatlas-1' && m.features === FEATURE_VERSION, '不支持的模型版本');
  check(
    Array.isArray(m.classes) &&
      m.classes.length >= 2 &&
      m.classes.length <= 12 &&
      m.classes.every(
        (c) =>
          c &&
          typeof c.id === 'string' &&
          typeof c.name === 'string' &&
          c.name.length <= 20 &&
          typeof c.color === 'string',
      ) &&
      new Set(m.classes.map((c) => c.id)).size === m.classes.length,
    '无效类别',
  );
  check(
    m.scale && valid(m.scale.mu, DIM) && valid(m.scale.inv, DIM) && m.scale.inv.every((x) => x > 0),
    '无效归一化参数',
  );
  check(
    Array.isArray(m.members) &&
      m.members.length === MEMBERS &&
      m.members.every(
        (s) =>
          s &&
          Number.isSafeInteger(s.seed) &&
          Number.isFinite(s.bandwidth) &&
          s.bandwidth > 0.01 &&
          s.bandwidth < 100 &&
          Array.isArray(s.w) &&
          s.w.length === m.classes.length &&
          s.w.every((w) => valid(w, P)),
      ),
    '模型参数错误',
  );
  return m;
}

/** Every clip from a recording stays together, including its preprocessing statistics. */
export function groupedFolds(rows: Row[], n = 4) {
  const groups = new Map<string, Row[]>();
  for (const row of rows)
    if (row.label !== null) {
      const bucket = groups.get(row.track) ?? [];
      bucket.push(row);
      groups.set(row.track, bucket);
    }
  const folds: Row[][] = Array.from({ length: Math.min(n, groups.size) }, () => []);
  const ordered = shuffle([...groups.values()], random(591)).sort((a, b) => b.length - a.length);
  for (const group of ordered) folds.reduce((a, b) => (a.length <= b.length ? a : b)).push(...group);
  return folds;
}
export function evaluate(rows: Row[], classes: Tag[]): Metrics | null {
  const folds = groupedFolds(rows);
  if (folds.length < 2 || classes.length < 2) return null;
  let correct = 0,
    total = 0,
    missing = 0,
    brier = 0,
    unsupported = 0;
  const heldOut: Metrics['heldOut'] = [];
  const mat = classes.map(() => zeros(classes.length));
  const index = new Map(classes.map((t, j) => [t.id, j]));
  folds.forEach((test, i) => {
    const model = fit(folds.filter((_, j) => i !== j).flat(), classes);
    if (!model) {
      missing += test.length;
      return;
    }
    const predict = predictor(model);
    for (const r of test) {
      const y = index.get(r.label!)!,
        out = predict(r.x),
        j = index.get(out.label!)!;
      if (!model.classes.some((t) => t.id === r.label)) unsupported++;
      const p = zeros(classes.length);
      model.classes.forEach((t, k) => (p[index.get(t.id)!] = out.p[k]));
      p.forEach((v, k) => (brier += (v - (y === k ? 1 : 0)) ** 2));
      total++;
      mat[y][j]++;
      heldOut.push({ id: r.id, actual: y, predicted: j, winner: p[j], fold: i + 1 });
      if (y === j) correct++;
    }
  });
  if (!total) return null;
  const perClass = mat.map((row, i) => {
    const support = row.reduce((s, v) => s + v, 0);
    const predicted = mat.reduce((n, r) => n + r[i], 0);
    const precision = row[i] / (predicted || 1),
      recall = row[i] / (support || 1);
    return { support, precision, recall, f1: (2 * precision * recall) / (precision + recall || 1) };
  });
  return {
    accuracy: correct / total,
    macroF1: perClass.reduce((s, t) => s + t.f1, 0) / classes.length,
    heldOut,
    confusion: mat,
    perClass,
    folds: folds.length,
    count: total,
    missing,
    unsupported,
    brier: brier / total,
  };
}
