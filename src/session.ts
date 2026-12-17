import { useEffect, useMemo, useRef, useState } from 'react';
import { type Archive, type Corpus, undoWindow, validate } from './domain';
import { Analyzer } from './client';
import type { Review } from './model';
import type { Image, Match } from './engine';
import { Conflict, type Repository } from './storage';

function errorText(e: unknown) {
  return e instanceof Error ? e.message : '未知错误';
}
export type Saved = 'saved' | 'busy' | 'memory' | 'blocked';
export type Session = ReturnType<typeof useSession>;

/** One serialized save queue per open project. A stale tab must never auto-retry a write. */
export function useSession(
  initial: Archive,
  repo: Repository | null,
  report: (message: string) => void,
) {
  const [c, set] = useState(initial.corpus);
  const current = useRef(initial.corpus);
  const [saved, status] = useState<Saved>(repo ? 'saved' : 'memory');
  const first = useRef(initial.version);
  const tail = useRef(Promise.resolve()),
    queued = useRef(0),
    blocked = useRef(false);
  const [past, setPast] = useState<Corpus[]>([]),
    [future, setFuture] = useState<Corpus[]>([]);
  function store(next: Corpus) {
    current.current = next;
    set(next);
    if (!repo || blocked.current) return;
    status('busy');
    const request = ++queued.current;
    tail.current = tail.current.then(async () => {
      if (blocked.current) return;
      try {
        first.current = await repo.commit(next, first.current);
        if (request === queued.current) status('saved');
      } catch (e) {
        blocked.current = true;
        status('blocked');
        report(e instanceof Conflict ? e.message : '无法保存，请导出备份后再离开。' + errorText(e));
      }
    });
  }
  function edit(next: Corpus) {
    validate(next);
    if (next === current.current) return;
    setPast(undoWindow(past, current.current, next));
    setFuture([]);
    store(next);
  }
  function undo() {
    if (!past.length) return;
    setFuture([...future, current.current]);
    setPast(past.slice(0, -1));
    store(past.at(-1)!);
  }
  function redo() {
    if (!future.length) return;
    setPast([...past, current.current]);
    setFuture(future.slice(0, -1));
    store(future.at(-1)!);
  }
  async function flush() {
    await tail.current;
    if (blocked.current) throw new Conflict();
  }
  useEffect(() => {
    if (saved === 'saved') return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saved]);
  return { c, edit, undo, redo, saved, flush, canUndo: past.length > 0, canRedo: future.length > 0 };
}
export function useAnalysis(c: Corpus, clip: string, error: (message: string) => void) {
  const engine = useMemo(() => new Analyzer(), []);
  const [review, setReview] = useState<Review | null>(null);
  const [images, setImages] = useState<Record<string, Image>>({});
  const [matches, setMatches] = useState<Match[]>([]);
  const [busy, working] = useState(true);
  const buffer = useRef<Record<string, Image>>({});
  useEffect(() => () => engine.close(), [engine]);
  useEffect(() => {
    let stale = false;
    working(true);
    const timer = setTimeout(() => {
      engine
        .run(c)
        .then((result) => {
          // A newer metadata edit may be pending; don't lose its predecessor's newly decoded audio.
          const updated = { ...buffer.current, ...result.images };
          buffer.current = Object.fromEntries(
            c.tracks.filter((t) => updated[t.id]).map((t) => [t.id, updated[t.id]]),
          );
          if (!stale) {
            setImages(buffer.current);
            setReview(result.review);
            working(false);
          }
        })
        .catch((e) => {
          if (!stale) {
            setReview(null);
            working(false);
            error(errorText(e));
          }
        });
    }, 50);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [c, engine]);
  useEffect(() => {
    let stale = false;
    setMatches([]);
    if (review && clip)
      engine
        .search(clip)
        .then((ms) => {
          if (!stale) setMatches(ms);
        })
        .catch((e) => {
          if (!stale) error(errorText(e));
        });
    return () => {
      stale = true;
    };
  }, [clip, review, engine]);
  return { review, images, matches, busy, engine };
}
