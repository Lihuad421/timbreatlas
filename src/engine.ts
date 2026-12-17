import { type Clip, type Tag, check } from './domain';
import { analyze, describe, segments, signature, warp, type FeatureMap, type Region } from './spectrum';
import { discover } from './discovery';
import type { Review } from './model';

export type Image = { frames: number; spec: Uint8Array };
export type Match = { id: string; distance: number };
export type Pass = { images: Record<string, Image>; review: Review };
export type Operation =
  | {
      type: 'review';
      clips: Clip[];
      tags: Tag[];
      retained: string[];
      added: { id: string; pcm: Float32Array }[];
    }
  | { type: 'match'; clip: string }
  | { type: 'cut'; pcm: Float32Array };
export type Result = Pass | Match[] | Region[];

export class Engine {
  private features = new Map<string, FeatureMap>();
  private fingerprints = new Map<string, Float32Array>();
  run(op: Operation): Result {
    if (op.type === 'cut') return segments(analyze(op.pcm), op.pcm.length);
    if (op.type === 'match') {
      const query = this.fingerprints.get(op.clip);
      if (!query) return [];
      return [...this.fingerprints]
        .filter(([id]) => id !== op.clip)
        .map(([id, value]) => ({ id, distance: warp(query, value) }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 12);
    }
    for (const key of this.features.keys()) if (!op.retained.includes(key)) this.features.delete(key);
    const images: Record<string, Image> = {};
    for (const t of op.added) {
      const audio = analyze(t.pcm);
      this.features.set(t.id, audio);
      images[t.id] = { frames: audio.frames, spec: audio.spec };
    }
    this.fingerprints.clear();
    const rows = op.clips.map((c) => {
      const data = this.features.get(c.track);
      check(data, '轨道未加载');
      this.fingerprints.set(c.id, signature(data, c));
      return { id: c.id, label: c.label, track: c.track, x: describe(data, c) };
    });
    return { images, review: discover(rows, op.tags) };
  }
}
