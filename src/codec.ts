import { LIMIT, RATE, check, id, validate, type Corpus, type Track } from './domain';
import { identical } from './audio';

function encode(pcm: Float32Array) {
  const bytes = new Uint8Array(4 * pcm.length);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < pcm.length; i++) view.setFloat32(i * 4, pcm[i], true);
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 16384)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  return btoa(parts.join(''));
}
export function pack(c: Corpus) {
  validate(c, true);
  return JSON.stringify({
    format: 'atlas-project-v1',
    rate: RATE,
    project: { ...c, tracks: c.tracks.map(({ pcm, ...track }) => ({ ...track, pcm: encode(pcm) })) },
  });
}
export function unpack(text: string, next = id()): Corpus {
  check(text.length <= 55 * 1024 * 1024, '项目文件太大');
  const { format, rate, project } = JSON.parse(text);
  check(
    format === 'atlas-project-v1' &&
      rate === RATE &&
      Array.isArray(project?.tracks) &&
      project.tracks.length <= LIMIT.files &&
      Array.isArray(project?.clips) &&
      project.clips.length <= LIMIT.clips &&
      Array.isArray(project?.tags) &&
      project.tags.length <= LIMIT.tags,
    '不支持此项目格式',
  );
  const tracks: Track[] = [];
  for (const raw of project.tracks) {
    check(
      typeof raw.pcm === 'string' && raw.pcm.length <= 4 * Math.ceil((LIMIT.track * RATE * 4) / 3),
      '无法读取音频',
    );
    const bin = atob(raw.pcm);
    check(bin.length % 4 === 0, '项目内采样数据已损坏');
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0)),
      d = new DataView(bytes.buffer);
    const pcm = Float32Array.from({ length: bytes.length / 4 }, (_, i) => d.getFloat32(i * 4, true));
    check(!tracks.some((t) => identical(t.pcm, pcm)), '请移除完全重复的音轨');
    tracks.push({ id: raw.id, name: raw.name, synthetic: raw.synthetic, pcm });
  }
  const pick = (keys: string[], arr: Record<string, unknown>[]) =>
    arr.map((entry) =>
      Object.fromEntries(keys.filter((k) => Object.hasOwn(entry, k)).map((k) => [k, entry[k]])),
    );
  return validate(
    {
      id: next,
      name: project.name,
      tracks,
      tags: pick(['id', 'name', 'color'], project.tags),
      clips: pick(['id', 'track', 'start', 'end', 'label', 'starred'], project.clips),
    } as Corpus,
    true,
  );
}
const cell = (value: string) => {
  const safe = /^\s*[-@+=]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
};
export function csv(c: Corpus) {
  const lines = [
    'track_id,track,synthetic,clip_id,start_sample,end_sample,start_sec,end_sec,label,starred',
  ];
  for (const t of c.tracks)
    for (const s of c.clips.filter((s) => s.track === t.id).sort((a, b) => a.start - b.start)) {
      lines.push(
        [
          cell(t.id),
          cell(t.name),
          Number(t.synthetic),
          cell(s.id),
          s.start,
          s.end,
          s.start / RATE,
          s.end / RATE,
          cell(c.tags.find((t) => t.id === s.label)?.name ?? ''),
          Number(!!s.starred),
        ].join(','),
      );
    }
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}
export function labelsText(c: Corpus, track: string) {
  return (
    c.clips
      .filter((s) => s.track === track && s.label)
      .sort((a, b) => a.start - b.start)
      .map((s) => [s.start / RATE, s.end / RATE, c.tags.find((t) => s.label === t.id)!.name].join('\t'))
      .join('\n') + '\n'
  );
}
