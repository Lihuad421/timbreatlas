import { random, type Tag, clamp } from './domain';
import {
  d2,
  normalizer,
  standard,
  fit,
  evaluate,
  predictor,
  type Prediction,
  type Review,
  type Row,
} from './model';

function graph(xs: number[][]) {
  const d = xs.map(() => new Float64Array(xs.length));
  for (let i = 0; i < xs.length; i++) for (let j = 0; j < i; j++) d[i][j] = d[j][i] = d2(xs[i], xs[j]);
  const neighbors = d.map((ds, i) =>
    Array.from(ds, (_, j) => j)
      .filter((j) => i !== j)
      .sort((a, b) => ds[a] - ds[b]),
  );
  return { d, neighbors };
}
type Graph = ReturnType<typeof graph>;

/**
 * A layout for inspection only. Start with two covariance directions, then
 * contract local edges with rank weights while sampling repulsive pairs.
 * Neither labels nor screen distances are used for classification.
 */
function map2D(rows: Row[], xs: number[][], { neighbors }: Graph) {
  const rand = random(2026),
    n = xs.length;
  const directions: number[][] = [];
  for (let k = 0; k < 2; k++) {
    let w = xs[0].map(() => rand() - 0.5);
    for (let step = 0; step < 25; step++) {
      const z = w.map(() => 0);
      for (const x of xs) {
        const q = x.reduce((v, t, j) => v + t * w[j], 0);
        for (let j = 0; j < z.length; j++) z[j] += x[j] * q;
      }
      for (const basis of directions) {
        const dot = basis.reduce((v, t, j) => v + t * z[j], 0);
        for (let j = 0; j < z.length; j++) z[j] -= dot * basis[j];
      }
      const length = Math.hypot(...z) || 1;
      w = z.map((t) => t / length);
    }
    directions.push(w);
  }
  const points = xs.map((x) =>
    directions.map((w) => x.reduce((v, t, j) => v + t * w[j], 0) * 3 + 0.09 * (rand() - 0.5)),
  );
  function move(i: number, j: number, rate: number, attract: boolean) {
    if (i === j) return;
    const p = points[i],
      q = points[j];
    const dx = q[0] - p[0],
      dy = q[1] - p[1],
      norm = dx * dx + dy * dy;
    const speed = attract ? rate / (1 + norm) : (-rate * 0.22) / ((0.06 + norm) * (1 + norm));
    p[0] += dx * speed;
    p[1] += dy * speed;
    q[0] -= dx * speed;
    q[1] -= dy * speed;
  }
  if (n > 2)
    for (let step = 0; step < 100; step++) {
      const rate = 0.18 * (1 - step / 108);
      for (let i = 0; i < n; i++) {
        const k = Math.floor(rand() ** 2 * Math.min(7, n - 1));
        move(i, neighbors[i][k], rate, true);
        for (let s = 0; s < 4; s++) move(i, Math.floor(rand() * n), rate, false);
      }
    }
  for (let j = 0; j < 2; j++) {
    const vals = points.map((p) => p[j]),
      min = Math.min(...vals),
      span = Math.max(...vals) - min;
    for (const p of points) p[j] = span > 1e-9 ? (p[j] - min) / span : 0.5;
  }
  return Object.fromEntries(rows.map((r, i) => [r.id, points[i] as [number, number]]));
}

function reviewOrder(rows: Row[], scores: Record<string, Prediction>, g: Graph): Review['queue'] {
  const tagged = rows.map((_, i) => i).filter((i) => rows[i].label);
  const remaining = new Set(rows.map((_, i) => i).filter((i) => !rows[i].label));
  const distance = rows.map((_, i) => Math.min(4, ...tagged.map((j) => g.d[i][j])));
  const list: Review['queue'] = [];
  const last: string[] = [];
  while (remaining.size) {
    let best = -1,
      max = -Infinity;
    for (const i of remaining) {
      const s = scores[rows[i].id];
      const diversity = 1 - Math.exp(-distance[i]);
      const margin = s.label?.length ? Math.min(1, s.disagreement * 8) : 0;
      const recent = last.includes(rows[i].track);
      const value = 0.47 * s.entropy + 0.16 * margin + 0.37 * diversity - (recent ? 0.12 : 0);
      if (value > max) {
        best = i;
        max = value;
      }
    }
    remaining.delete(best);
    list.push({ id: rows[best].id, value: clamp(max), distance: Math.sqrt(distance[best]) });
    last.unshift(rows[best].track);
    last.splice(2);
    for (const i of remaining) distance[i] = Math.min(distance[i], g.d[best][i]);
  }
  return list;
}

export function discover(rows: Row[], tags: Tag[]): Review {
  if (!rows.length)
    return { points: {}, scores: {}, queue: [], model: null, validation: null, conflicts: [] };
  const scale = normalizer(rows),
    xs = rows.map((r) => standard(r.x, scale));
  const g = graph(xs);
  const model = fit(rows, tags);
  const predict = model ? predictor(model) : null;
  const scores: Record<string, Prediction> = Object.fromEntries(
    rows.map((r) => [
      r.id,
      predict ? predict(r.x) : { p: [], label: null, entropy: 0, disagreement: 0 },
    ]),
  );
  const conflicts: Review['conflicts'] = [];
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].label) continue;
    const j = g.neighbors[i].find((k) => rows[k].label && rows[k].track !== rows[i].track);
    if (
      j !== undefined &&
      rows[j].label !== rows[i].label &&
      g.d[i][j] < 0.4 &&
      !conflicts.some((t) => t.id === rows[j].id && t.other === rows[i].id)
    )
      conflicts.push({ id: rows[i].id, other: rows[j].id });
  }
  return {
    points: map2D(rows, xs, g),
    scores,
    queue: reviewOrder(rows, scores, g),
    model,
    validation: model ? evaluate(rows, model.classes) : null,
    conflicts,
  };
}
