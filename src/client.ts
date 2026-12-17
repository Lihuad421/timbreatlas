import { check, LIMIT, type Corpus } from './domain';
import type { Region } from './spectrum';
import type { Operation, Pass, Result, Match } from './engine';
import { decodeWave, downmix } from './audio';

declare const DSP_WORKER: string;
type Listener = { resolve: (value: Result) => void; reject: (e: Error) => void };
export class Analyzer {
  private pending = new Map<number, Listener>();
  private worker: Worker;
  private next = 0;
  private tracks = new Set<string>();
  private failed = false;
  constructor() {
    const url = URL.createObjectURL(new Blob([DSP_WORKER], { type: 'text/javascript' }));
    this.worker = new Worker(url);
    URL.revokeObjectURL(url);
    this.worker.onmessage = ({ data }) => {
      const task = this.pending.get(data.serial);
      if (!task) return;
      this.pending.delete(data.serial);
      if (data.error) task.reject(Error(data.error));
      else task.resolve(data.result);
    };
    this.worker.onerror = () => this.close();
  }
  private send<T extends Result>(op: Operation) {
    return new Promise<T>((resolve, reject) => {
      if (this.failed) {
        reject(Error('音频线程已停止，请刷新后重试'));
        return;
      }
      const serial = ++this.next;
      this.pending.set(serial, { resolve: (v) => resolve(v as T), reject });
      this.worker.postMessage({ serial, op });
    });
  }
  run(corpus: Corpus) {
    const retained = corpus.tracks.map((t) => t.id);
    const added = corpus.tracks
      .filter((t) => !this.tracks.has(t.id))
      .map(({ id, pcm }) => ({ id, pcm }));
    this.tracks = new Set(retained);
    return this.send<Pass>({ type: 'review', retained, added, clips: corpus.clips, tags: corpus.tags });
  }
  search(clip: string) {
    return this.send<Match[]>({ type: 'match', clip });
  }
  cut(pcm: Float32Array) {
    return this.send<Region[]>({ type: 'cut', pcm });
  }
  close() {
    this.failed = true;
    this.worker.terminate();
    this.pending.forEach(({ reject }) => reject(Error('音频线程已停止')));
    this.pending.clear();
  }
}
export async function decodeFile(file: File) {
  check(file.size > 0 && file.size <= 48 * 1024 * 1024, '请导入 48 MiB 以内的音频文件');
  const data = await file.arrayBuffer();
  const first = String.fromCharCode(...new Uint8Array(data, 0, Math.min(4, data.byteLength)));
  if (first === 'RIFF') return decodeWave(new Uint8Array(data));
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const audio = await ctx.decodeAudioData(data);
  check(audio.duration <= LIMIT.track, '录音超过 180 秒，请先裁剪');
  return downmix(
    Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)),
    audio.sampleRate,
  );
}
export function download(raw: BlobPart, name: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([raw], { type }));
  const a = document.createElement('a');
  a.download = name.replace(/[\\/:*?"<>|]/g, '_');
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
