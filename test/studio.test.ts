import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { openShelf, Conflict } from '../src/storage';
import { pack, unpack, csv, labelsText } from '../src/codec';
import {
  undoWindow,
  validate,
  combine,
  split,
  bounds,
  removeTag,
  addTag,
  removeTrack,
  replaceClip,
  newRegion,
  blank,
  type Corpus,
} from '../src/domain';
import { example } from '../src/synthesis';
import { analyze, describe, DIM } from '../src/spectrum';
import { discover } from '../src/discovery';
import { spread } from '../src/layout';
import { Engine, type Pass, type Match } from '../src/engine';
import { fit, readModel, predictor, groupedFolds, evaluate, type Row } from '../src/model';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waveFile } from '../src/audio';

function tiny() {
  const c = blank('studio');
  c.tracks = [{ id: 'x', name: 'Tape', synthetic: false, pcm: new Float32Array(8192) }];
  return newRegion(c, 'x', 0, 8192, 's');
}
test('edits are immutable, half-open, and constrained to each track', () => {
  const before = tiny();
  const c = split(before, before.clips[0], 4096, 'm');
  assert.equal(before.clips.length, 1);
  assert.deepEqual(bounds(c, c.clips[0]), [0, 4096]);
  assert.throws(() => replaceClip(c, { ...c.clips[0], end: 4100 }));
  assert.throws(() => newRegion(c, 'x', 10, 3000));
  assert.throws(() => split(c, c.clips[0], 100));
  assert.deepEqual(
    combine(c, c.clips[0]).clips.map((x) => x.end),
    [8192],
  );
  assert.equal(removeTrack(c, 'x').clips.length, 0);
});
test('used tags are protected, canonical duplicates fail and names cannot inject cells', () => {
  let c = addTag(tiny(), 'é');
  assert.throws(() => addTag(c, 'e\u0301'));
  c = replaceClip(c, { ...c.clips[0], label: c.tags[0].id });
  assert.throws(() => removeTag(c, c.tags[0].id));
  c.tracks[0].name = '  =X("x")';
  assert(csv(c).includes('"\'  =X(""x"")"'));
  assert(labelsText(c, 'x').includes(c.tags[0].name));
});
test('backups preserve floats exactly, import to new IDs and enforce structural limits', () => {
  const c = tiny();
  c.tracks[0].pcm.set([0.12, -0.88, 1]);
  const a = unpack(pack(c), 'new');
  assert.deepEqual(a, { ...c, id: 'new' });
  const raw = JSON.parse(pack(c));
  raw.project.clips[0].id = '__proto__';
  assert.throws(() => unpack(JSON.stringify(raw)));
  raw.project.clips[0].id = 'ok';
  raw.project.tracks[0].pcm = 'AAAA';
  assert.throws(() => unpack(JSON.stringify(raw)));
  c.tracks[0].pcm[0] = Infinity;
  assert.throws(() => validate(c, true));
});
test('database commits serialize edits and reject an outdated writer', async () => {
  const c = tiny(),
    a = await openShelf(),
    b = await openShelf();
  assert.equal(await a.commit(c, 0), 1);
  const outcomes = await Promise.allSettled([
    a.commit({ ...c, name: 'left' }, 1),
    b.commit({ ...c, name: 'right' }, 1),
  ]);
  assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1);
  assert(outcomes.some((r) => r.status === 'rejected' && r.reason instanceof Conflict));
  const read = await b.read(c.id);
  assert.equal(read.version, 2);
  assert.deepEqual(read.corpus.tracks, c.tracks);
  await a.commit(removeTrack(c, 'x'), 2);
  assert.equal((await a.read(c.id)).corpus.tracks.length, 0);
  await b.commit(c, 3);
  assert.deepEqual((await b.read(c.id)).corpus, c);
  assert((await a.list()).some((x) => x.id === c.id && x.version === 4));
  a.close();
  b.close();
});
function examples(c: Corpus) {
  const maps = new Map(c.tracks.map((t) => [t.id, analyze(t.pcm)]));
  return c.clips.map((s) => ({
    id: s.id,
    track: s.track,
    label: s.label,
    x: describe(maps.get(s.track)!, s),
  }));
}
test('undo budget counts shared PCM once and trims old detached tracks', () => {
  const c = tiny(),
    next = { ...c, name: 'renamed' },
    other = tiny();
  assert.equal(undoWindow([c], next, next, 8192 * 4).length, 2);
  assert.equal(undoWindow([other], c, next, 8192 * 4).length, 1);
  assert.equal(undoWindow(Array(80).fill(c), c, next).length, 30);
});
test('screen relaxation separates two identical points without changing analysis data', () => {
  const xy: Record<string, [number, number]> = { a: [0.2, 0.5], b: [0.2, 0.5] };
  const layout = spread(xy, 600, 400);
  assert.notDeepEqual(layout.a, layout.b);
  assert.deepEqual(xy.a, xy.b);
  for (const p of Object.values(layout)) assert(p.every((v) => v >= 0 && v <= 100));
});
const demo = example(),
  rows = examples(demo);
test('synthetic catalog is deterministic and never disguised as a field recording', () => {
  assert.equal(demo.tracks.length, 16);
  assert(demo.tracks.every((t) => t.synthetic));
  assert.deepEqual(example().tracks[2].pcm, demo.tracks[2].pcm);
});
test('each recording is assigned to one fold only', () => {
  const folds = groupedFolds(rows);
  assert.equal(folds.length, 4);
  assert.equal(folds.flat().length, rows.filter((r) => r.label).length);
  for (const f of demo.tracks) {
    assert.equal(folds.filter((xs) => xs.some((r) => r.track === f.id)).length, 1);
  }
  assert.equal(
    evaluate(
      rows.filter((r) => r.track === 'field0'),
      demo.tags,
    ),
    null,
  );
});
test('grouped evaluation reports support and covers the confusion matrix', () => {
  const metrics = evaluate(rows, demo.tags)!;
  assert.equal(metrics.count + metrics.missing, rows.filter((r) => r.label).length);
  assert.equal(metrics.count, metrics.heldOut.length);
  assert.equal(new Set(metrics.heldOut.map((x) => x.id)).size, metrics.count);
  const folds = groupedFolds(rows);
  for (const v of metrics.heldOut) {
    assert(folds[v.fold - 1].some((r) => r.id === v.id));
    assert(metrics.confusion[v.actual][v.predicted] > 0);
    assert(v.winner > 0 && v.winner <= 1);
  }
  assert.equal(
    metrics.confusion.flat().reduce((a, b) => a + b, 0),
    metrics.count,
  );
  assert.equal(
    metrics.perClass.reduce((s, r) => s + r.support, 0),
    metrics.count,
  );
  assert(metrics.brier >= 0 && metrics.brier <= 2);
  assert(metrics.macroF1 > 0.65);
});
test('a missing class in one training fold is counted, not silently dropped', () => {
  const few = rows.slice(0, 3).map((r, i) => ({ ...r, track: 'g' + i, label: demo.tags[i].id }));
  const report = evaluate(few, demo.tags.slice(0, 3))!;
  assert.equal(report.unsupported, 3);
  assert.equal(report.accuracy, 0);
});
test('model round trips deterministically, ignores unlabelled training samples and rejects invalid weights', () => {
  const m = fit(rows, demo.tags)!;
  const restored = readModel(JSON.parse(JSON.stringify(m)));
  assert.deepEqual(predictor(m)(rows[1].x), predictor(restored)(rows[1].x));
  assert.deepEqual(
    fit(
      rows.filter((r) => r.label),
      demo.tags,
    ),
    m,
  );
  restored.members[0].w[2][0] = Infinity;
  assert.throws(() => readModel(restored));
});
test('discovery covers the unlabeled pool exactly once, with no invalid probabilities', () => {
  const review = discover(rows, demo.tags);
  assert.equal(review.queue.length, rows.filter((r) => !r.label).length);
  assert.equal(new Set(review.queue.map((r) => r.id)).size, review.queue.length);
  for (const r of rows) {
    const p = review.scores[r.id];
    assert(Math.abs(p.p.reduce((a, b) => a + b, 0) - 1) < 1e-8);
    assert(p.disagreement >= 0 && p.entropy >= 0 && p.entropy <= 1 + 1e-9);
    assert(review.points[r.id].every((x) => x >= 0 && x <= 1));
  }
});
test('cold start, duplicate features and empty pools do not invent predictions', () => {
  const data: Row[] = [0, 1, 2].map((i) => ({
    id: String(i),
    track: 'x',
    label: null,
    x: Array(DIM).fill(0),
  }));
  const out = discover(data, demo.tags);
  assert.equal(out.model, null);
  assert.equal(out.queue.length, 3);
  assert([...Object.values(out.points).flat()].every(Number.isFinite));
  assert.deepEqual(discover([], demo.tags).points, {});
});
test('worker reuses immutable tracks, removes missing clips and excludes the query itself', () => {
  const e = new Engine();
  const c = tiny(),
    d = split(c, c.clips[0], 4000, 'r');
  const op = { type: 'review' as const, retained: ['x'], added: c.tracks, clips: d.clips, tags: c.tags };
  assert.equal(Object.keys((e.run(op) as Pass).images).length, 1);
  const near = e.run({ type: 'match', clip: 'r' }) as Match[];
  assert.deepEqual(
    near.map((x) => x.id),
    ['s'],
  );
  assert.deepEqual((e.run({ ...op, added: [], clips: c.clips }) as Pass).images, {});
  assert.deepEqual(e.run({ type: 'match', clip: 'r' }), []);
});
test('exported model performs headless WAV inference in another process', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ta-test-'));
  try {
    const model = join(dir, 'model.json'),
      wav = join(dir, 'audio.wav');
    writeFileSync(model, JSON.stringify(fit(rows, demo.tags)));
    writeFileSync(wav, waveFile(demo.tracks[0].pcm));
    const output = execFileSync(process.execPath, ['dist/classify.mjs', model, wav], {
      encoding: 'utf8',
    });
    const result = JSON.parse(output);
    assert(result.events.length > 1);
    assert.equal(result.events.at(-1).end, demo.tracks[0].pcm.length / 16000);
    assert.equal(result.events[0].scores.length, 5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
