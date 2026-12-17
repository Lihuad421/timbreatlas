/** Persisted positions are integer sample offsets. All intervals are half-open. */
export const RATE = 16000;
export const MIN = 1280;
export const LIMIT = { seconds: 600, track: 180, files: 48, clips: 640, tags: 12 };
export const PALETTE = [
  '#8f85ff',
  '#5edcc2',
  '#ffb561',
  '#f288b9',
  '#76bdfd',
  '#c9e47a',
  '#dda4ff',
  '#fc8166',
  '#68d4ed',
  '#dfba84',
  '#e8db70',
  '#bdbec9',
];

export type Tag = { id: string; name: string; color: string };
export type Track = { id: string; name: string; pcm: Float32Array; synthetic: boolean };
export type Clip = {
  id: string;
  track: string;
  start: number;
  end: number;
  label: string | null;
  starred?: boolean;
};
export type Corpus = { id: string; name: string; tracks: Track[]; tags: Tag[]; clips: Clip[] };
export type Archive = { corpus: Corpus; version: number; updated: number };
export type Shelf = Omit<Archive, 'corpus'> & { id: string; name: string; count: number };
export const id = (): string => crypto.randomUUID();
export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
export function clock(samples: number, precision = 2) {
  const unit = 10 ** precision;
  const t = Math.round((samples / RATE) * unit);
  const s = (t % (unit * 60)) / unit;
  return `${String(Math.floor(t / (unit * 60))).padStart(2, '0')}:${s.toFixed(precision).padStart(precision ? 3 + precision : 2, '0')}`;
}
export function random(seed: number) {
  let x = seed | 0;
  return () => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const goodId = (v: unknown) =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(v) && !Object.hasOwn(Object.prototype, v);
const goodName = (s: unknown) =>
  typeof s === 'string' && s.trim() && s.length <= 100 && !/[\u0000-\u001f]/.test(s);
function uniques(arr: { id: string }[]) {
  check(
    arr.every((x) => goodId(x.id)) && new Set(arr.map((x) => x.id)).size === arr.length,
    '无效或重复的标识符',
  );
}
export function validate(c: Corpus, deep = false) {
  check(c && goodName(c.name) && goodId(c.id), '项目名称或标识符无效');
  check(Array.isArray(c.tracks) && Array.isArray(c.tags) && Array.isArray(c.clips), '项目结构不完整');
  check(
    c.tracks.length <= LIMIT.files && c.clips.length <= LIMIT.clips,
    '项目最多放 48 条录音和 640 个片段',
  );
  check(c.tags.length > 0 && c.tags.length <= LIMIT.tags, '请保留 1 至 12 个标签');
  uniques(c.tracks);
  uniques(c.tags);
  uniques(c.clips);
  const names = new Set<string>();
  for (const t of c.tags) {
    check(goodName(t.name) && t.name.length <= 20 && /^#[\da-f]{6}$/i.test(t.color), '标签格式错误');
    const name = t.name.trim().normalize().toLocaleLowerCase('en');
    check(!names.has(name), '标签名称重复');
    names.add(name);
  }
  const labels = new Set(c.tags.map((t) => t.id));
  const sizes = new Map<string, number>();
  let total = 0;
  for (const t of c.tracks) {
    check(
      goodName(t.name) && typeof t.synthetic === 'boolean' && t.pcm instanceof Float32Array,
      '音轨格式错误',
    );
    check(t.pcm.length >= MIN && t.pcm.length <= RATE * LIMIT.track, '每条音轨需要 0.08 至 180 秒');
    total += t.pcm.length;
    check(total <= RATE * LIMIT.seconds, '项目音频总时长上限为 10 分钟');
    if (deep) for (const v of t.pcm) check(Number.isFinite(v) && Math.abs(v) <= 1, '采样值不在合法范围');
    sizes.set(t.id, t.pcm.length);
  }
  const previous = new Map<string, number>();
  for (const s of [...c.clips].sort((a, b) => a.start - b.start)) {
    check(
      sizes.has(s.track) &&
        Number.isInteger(s.start) &&
        Number.isInteger(s.end) &&
        s.start >= 0 &&
        s.end <= sizes.get(s.track)! &&
        s.end - s.start >= MIN,
      '片段越界或短于 80 毫秒',
    );
    check(s.start >= (previous.get(s.track) ?? 0), '同一音轨内的片段不能重叠');
    check(s.label === null || labels.has(s.label), '片段引用了未知标签');
    check(s.starred === undefined || typeof s.starred === 'boolean', '收藏状态错误');
    previous.set(s.track, s.end);
  }
  return c;
}
export function blank(name: string): Corpus {
  return {
    id: id(),
    name: name.trim(),
    tracks: [],
    clips: [],
    tags: ['目标声音', '背景'].map((name, i) => ({ id: id(), name, color: PALETTE[i] })),
  };
}
export function replaceClip(c: Corpus, clip: Clip) {
  check(
    c.clips.some((s) => s.id === clip.id),
    '片段已经删除',
  );
  return validate({ ...c, clips: c.clips.map((s) => (s.id === clip.id ? clip : s)) });
}
export function split(c: Corpus, clip: Clip, at: number, nextId = id()) {
  check(
    Number.isInteger(at) && at - clip.start >= MIN && clip.end - at >= MIN,
    '在片段内部放置播放头，两侧至少保留 80 毫秒',
  );
  check(
    c.clips.some((s) => s.id === clip.id),
    '片段已经删除',
  );
  return validate({
    ...c,
    clips: c.clips.flatMap((s) =>
      s.id !== clip.id
        ? [s]
        : [
            { ...s, end: at },
            { ...s, id: nextId, start: at, label: null, starred: false },
          ],
    ),
  });
}
export function bounds(c: Corpus, clip: Clip): [number, number] {
  let left = 0,
    right = c.tracks.find((t) => t.id === clip.track)!.pcm.length;
  for (const x of c.clips)
    if (x.track === clip.track && x.id !== clip.id) {
      if (x.end <= clip.start) left = Math.max(left, x.end);
      if (x.start >= clip.end) right = Math.min(right, x.start);
    }
  return [left, right];
}
export function combine(c: Corpus, clip: Clip) {
  const n = c.clips
    .filter((s) => s.track === clip.track && s.start >= clip.end)
    .sort((a, b) => a.start - b.start)[0];
  check(n, '已经是最后一段');
  const end = n.end;
  return validate({
    ...c,
    clips: c.clips
      .filter((s) => s.id !== n.id)
      .map((s) =>
        s.id !== clip.id
          ? s
          : {
              ...s,
              end,
              label: s.label === n.label ? s.label : null,
              starred: !!(s.starred || n.starred),
            },
      ),
  });
}
export function newRegion(c: Corpus, track: string, start: number, end: number, uid = id()) {
  const clip = { id: uid, track, start, end, label: null };
  return validate({ ...c, clips: [...c.clips, clip] });
}
export function removeTrack(c: Corpus, key: string) {
  return validate({
    ...c,
    tracks: c.tracks.filter((t) => t.id !== key),
    clips: c.clips.filter((s) => s.track !== key),
  });
}
export function addTag(c: Corpus, name: string, uid = id()) {
  const color = PALETTE.find((x) => !c.tags.some((t) => t.color === x)) ?? PALETTE[c.tags.length];
  return validate({ ...c, tags: [...c.tags, { id: uid, name: name.trim(), color }] });
}
export function removeTag(c: Corpus, key: string) {
  check(!c.clips.some((s) => s.label === key), '请先移除使用该标签的标注');
  return validate({ ...c, tags: c.tags.filter((t) => t.id !== key) });
}
/** Keep at most 30 edits and 96 MiB of unique PCM reachable from undo. */
export function undoWindow(history: Corpus[], before: Corpus, after: Corpus, budget = 96 * 1024 * 1024) {
  const keep = [...history.slice(-29), before];
  const seen = new Set<Float32Array>();
  const add = (c: Corpus) => {
    for (const { pcm } of c.tracks)
      if (!seen.has(pcm)) {
        budget -= pcm.byteLength;
        seen.add(pcm);
      }
  };
  add(after);
  for (let i = keep.length - 1; i >= 0; i--) {
    add(keep[i]);
    if (budget < 0) return keep.slice(i + 1);
  }
  return keep;
}
