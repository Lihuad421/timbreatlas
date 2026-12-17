import { validate, type Archive, type Corpus, type Shelf, type Track } from './domain';

type Meta = Omit<Corpus, 'tracks'> & { tracks: Omit<Track, 'pcm'>[]; version: number; updated: number };
const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
function finished(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Error('写入被取消'));
  });
}
export class Conflict extends Error {
  constructor() {
    super('另一窗口已经更新此项目。已暂停本页写入，请先导出备份，再刷新页面。');
  }
}
export async function openShelf() {
  const req = indexedDB.open('timbreatlas-studio', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('meta', { keyPath: 'id' });
    req.result.createObjectStore('samples');
  };
  const db = await request(req);
  db.onversionchange = () => db.close();
  return new Repository(db);
}
/** Metadata CAS and immutable per-track audio share one IndexedDB transaction. */
export class Repository {
  constructor(private db: IDBDatabase) {}
  close() {
    this.db.close();
  }
  async list(): Promise<Shelf[]> {
    const rows: Meta[] = await request(this.db.transaction('meta').objectStore('meta').getAll());
    return rows
      .map(({ id, name, version, updated, tracks }) => ({
        id,
        name,
        version,
        updated,
        count: tracks.length,
      }))
      .sort((a, b) => b.updated - a.updated);
  }
  async read(id: string): Promise<Archive> {
    const tx = this.db.transaction(['meta', 'samples']);
    const rec: Meta = await request(tx.objectStore('meta').get(id));
    if (!rec) throw Error('找不到项目');
    const { version, updated, ...meta } = rec;
    const tracks = await Promise.all(
      meta.tracks.map(async (t) => ({
        ...t,
        pcm: (await request(tx.objectStore('samples').get([id, t.id]))) as Float32Array,
      })),
    );
    return { corpus: validate({ ...meta, tracks }, true), version, updated };
  }
  async commit(c: Corpus, expected: number): Promise<number> {
    validate(c);
    const tx = this.db.transaction(['meta', 'samples'], 'readwrite');
    const projects = tx.objectStore('meta'),
      pcm = tx.objectStore('samples');
    const old: Meta | undefined = await request(projects.get(c.id));
    if ((old?.version ?? 0) !== expected) {
      tx.abort();
      throw new Conflict();
    }
    const next = new Set(c.tracks.map((t) => t.id));
    const existing = new Set(old?.tracks.map((t) => t.id));
    for (const key of existing) if (!next.has(key)) pcm.delete([c.id, key]);
    for (const track of c.tracks) if (!existing.has(track.id)) pcm.add(track.pcm, [c.id, track.id]);
    const meta: Meta = {
      ...c,
      tracks: c.tracks.map(({ id, name, synthetic }) => ({ id, name, synthetic })),
      version: expected + 1,
      updated: Date.now(),
    };
    projects.put(meta);
    await finished(tx);
    return meta.version;
  }
}
