import { memo, useState, useRef, useEffect, useLayoutEffect, useMemo, type PointerEvent } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize,
  AudioLines,
  ChartSpline as _Spectrogram,
  ChartNoAxesColumn,
  Scissors,
  Combine,
  Redo2,
  Undo2,
  Focus,
  Plus,
  GripVertical,
} from 'lucide-react';
import { peaks } from './audio';
import { MIN, RATE, bounds, clamp, clock, type Corpus, type Clip, type Track } from './domain';
import type { Image } from './engine';
import { hzToMel, HOP, MEL } from './spectrum';
import type { Deck } from './playback';
import { Tip } from './art';

const stops = [
  [0, 11, 13, 25],
  [0.18, 27, 27, 59],
  [0.38, 61, 45, 125],
  [0.54, 130, 67, 175],
  [0.7, 221, 86, 145],
  [0.84, 254, 160, 103],
  [1, 255, 237, 168],
];
const palette = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255,
    a = stops.findIndex((p) => p[0] >= v),
    right = stops[Math.max(a, 1)],
    left = stops[Math.max(0, a - 1)];
  const t = (v - left[0]) / (right[0] - left[0]);
  return left.slice(1).map((x, j) => Math.round(x + (right[j + 1] - x) * t));
});
const Spectrum = memo(function Spectrum({ image }: { image: Image }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const map = ctx.createImageData(image.frames, MEL);
    for (let j = 0; j < MEL; j++)
      for (let i = 0; i < image.frames; i++) {
        const n = ((MEL - j - 1) * image.frames + i) * 4;
        const rgb = palette[image.spec[MEL * i + j]];
        map.data[n] = rgb[0];
        map.data[n + 1] = rgb[1];
        map.data[n + 2] = rgb[2];
        map.data[n + 3] = 255;
      }
    ctx.putImageData(map, 0, 0);
  }, [image]);
  return (
    <canvas aria-label="梅尔频谱，色彩越亮代表能量越大" ref={ref} width={image.frames} height={MEL} />
  );
});
const Wave = memo(function Wave({
  pcm,
  left,
  span,
  width,
}: {
  pcm: Float32Array;
  left: number;
  span: number;
  width: number;
}) {
  const n = Math.max(36, Math.floor(width / 2.65));
  const data = peaks(pcm, left, left + span, n);
  const max = Math.max(0.001, ...data);
  return (
    <svg className="wave" viewBox={`0 0 ${n * 3} 100`} preserveAspectRatio="none" aria-label="振幅波形">
      <defs>
        <linearGradient id="waveInk" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#b4a1ff" />
          <stop offset=".46" stopColor="#9788f5" />
          <stop offset=".52" stopColor="#a997ff" />
          <stop offset="1" stopColor="#7668cc" />
        </linearGradient>
      </defs>
      <path
        d={Array.from(data, (v, i) => {
          const a = 0.75 + 45 * Math.pow(v / max, 0.68);
          return `M${i * 3 + 1.5} ${50 - a}v${2 * a}`;
        }).join('')}
        fill="none"
        stroke="url(#waveInk)"
        strokeWidth="1.92"
        strokeLinecap="round"
      />
    </svg>
  );
});

type Props = {
  c: Corpus;
  track: Track;
  clip?: Clip;
  deck: Deck;
  image?: Image;
  onPick: (id: string, position: number) => void;
  onEdit: (s: Clip) => void;
  onAdd: (a: number, b: number) => void;
  onSplit: () => void;
  onCombine: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
};

export function Timeline({
  c,
  track,
  clip,
  deck,
  image,
  onPick,
  onEdit,
  onAdd,
  onCombine,
  onSplit,
  undo,
  redo,
  canRedo,
  canUndo,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(880);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState(0);
  const [mode, setMode] = useState<'wave' | 'both' | 'mel'>('both');
  const frames = track.pcm.length;
  const span = frames / scale;
  const left = clamp(offset, 0, frames - span);
  const [draft, setDraft] = useState<Clip | null>(null);
  const drag = useRef<'start' | 'end' | null>(null);
  const current = draft ?? clip;
  const list = useMemo(
    () => c.clips.filter((s) => s.track === track.id).sort((a, b) => a.start - b.start),
    [c.clips, track.id],
  );
  const pct = (n: number) => ((n - left) / span) * 100 + '%';
  useLayoutEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver((changes) => setWidth(changes[0].contentRect.width));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (clip && (clip.end <= left || clip.start >= left + span))
      setOffset(clamp(clip.start - span / 5, 0, frames - span));
  }, [clip?.id]);
  useEffect(() => {
    if (deck.playing && (deck.cursor > left + span || deck.cursor < left))
      setOffset(clamp(deck.cursor - span * 0.08, 0, frames - span));
  }, [deck.cursor, deck.playing, left, span, frames]);
  function point(e: PointerEvent) {
    const r = ref.current!.getBoundingClientRect();
    return Math.round(clamp(left + ((e.clientX - r.left) / r.width) * span, 0, frames));
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const side = (e.target as HTMLElement).closest<HTMLElement>('[data-side]')?.dataset.side;
    if (side && clip) {
      e.preventDefault();
      deck.pause();
      drag.current = side === 'start' ? 'start' : 'end';
      setDraft(clip);
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      const at = point(e),
        chosen = list.find((s) => at >= s.start && at < s.end);
      onPick(chosen?.id ?? '', at);
    }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !clip) return;
    const [lo, hi] = bounds(c, clip),
      at = point(e);
    setDraft({
      ...clip,
      [drag.current]:
        drag.current === 'start' ? clamp(at, lo, clip.end - MIN) : clamp(at, clip.start + MIN, hi),
    });
  }
  function finish(accept: boolean) {
    if (
      accept &&
      draft &&
      drag.current &&
      clip &&
      (draft.start !== clip.start || draft.end !== clip.end)
    )
      onEdit(draft);
    drag.current = null;
    setDraft(null);
  }
  function zoom(factor: number, at = deck.cursor) {
    const next = clamp(factor, 1, Math.max(1, Math.min(40, frames / (MIN * 2))));
    setScale(next);
    setOffset(clamp(at - frames / next / 2, 0, frames - frames / next));
  }
  const tickOptions = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  const ticks = tickOptions.find((t) => ((t * RATE) / span) * width > 72) ?? 120;
  const marks: number[] = [];
  for (let s = Math.ceil(left / (RATE * ticks)) * ticks; s <= (left + span) / RATE; s += ticks)
    marks.push(s);
  const gapStart = Math.max(0, ...list.filter((s) => s.end <= deck.cursor).map((s) => s.end));
  const gapEnd = Math.min(frames, ...list.filter((s) => s.start >= deck.cursor).map((s) => s.start));
  const gap =
    !list.some((s) => s.start <= deck.cursor && s.end > deck.cursor) && gapEnd - gapStart >= MIN;
  return (
    <div className="stage">
      <div className="tools">
        <div className="toolset">
          <Tip title="撤销 (Ctrl+Z)" disabled={!canUndo} onClick={undo}>
            <Undo2 />
          </Tip>
          <Tip title="重做 (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>
            <Redo2 />
          </Tip>
          <i />
          <button
            className="inline-tool"
            disabled={!clip}
            onClick={onSplit}
            title="在播放头位置切分 (S)"
          >
            <Scissors />
            <span>切分</span>
          </button>
          <button
            className="inline-tool"
            title="与下一段合并，不同标签将清空"
            disabled={!clip || list.at(-1)?.id === clip.id}
            onClick={onCombine}
          >
            <Combine />
            <span>合并</span>
          </button>
          {gap && (
            <button
              className="inline-tool"
              title="在当前空隙添加片段"
              onClick={() => onAdd(gapStart, gapEnd)}
            >
              <Plus />
              补段
            </button>
          )}
        </div>
        <div className="toolset">
          <div className="seg">
            <Tip title="仅波形" active={mode === 'wave'} onClick={() => setMode('wave')}>
              <AudioLines />
            </Tip>
            <Tip title="波形与频谱" active={mode === 'both'} onClick={() => setMode('both')}>
              <ChartNoAxesColumn />
            </Tip>
            <Tip title="仅频谱" active={mode === 'mel'} onClick={() => setMode('mel')}>
              <_Spectrogram />
            </Tip>
          </div>
          <i />
          <Tip title="缩小" disabled={scale <= 1} onClick={() => zoom(scale / 1.65)}>
            <ZoomOut />
          </Tip>
          <Tip
            title="放大"
            disabled={scale >= Math.min(40, frames / (MIN * 2))}
            onClick={() => zoom(scale * 1.65)}
          >
            <ZoomIn />
          </Tip>
          <Tip
            title="聚焦当前片段"
            disabled={!clip}
            onClick={() =>
              clip && zoom(frames / (clip.end - clip.start) / 1.35, (clip.start + clip.end) / 2)
            }
          >
            <Focus />
          </Tip>
          <Tip title="显示整条音轨" onClick={() => zoom(1)}>
            <Maximize />
          </Tip>
        </div>
      </div>
      <div
        className={'timeline ' + mode}
        ref={ref}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => finish(true)}
        onPointerCancel={() => finish(false)}
      >
        <div className="ruler">
          {marks.map((s) => (
            <span key={s} style={{ left: pct(s * RATE) }}>
              {clock(s * RATE, ticks < 1 ? 2 : 0)}
            </span>
          ))}
        </div>
        {mode !== 'mel' && (
          <div className="amplitude">
            <Wave pcm={track.pcm} left={left} span={span} width={width} />
          </div>
        )}
        {mode !== 'wave' && (
          <div className="heat">
            {image ? (
              <div
                className="maprow"
                style={{
                  left: pct(0),
                  width: (Math.max(frames, image.frames * HOP) / span) * 100 + '%',
                }}
              >
                <Spectrum image={image} />
              </div>
            ) : (
              <div className="shimmer" />
            )}
            {[1000, 3000, 6000].map((v) => (
              <small key={v} style={{ bottom: (hzToMel(v) / hzToMel(8000)) * 100 + '%' }}>
                {v / 1000}k
              </small>
            ))}
          </div>
        )}
        <div className="lane">
          {list.map((s, i) => {
            const t = c.tags.find((t) => t.id === s.label);
            const real = current?.id === s.id ? current : s;
            const px = ((real.end - real.start) / span) * width;
            return (
              <span
                key={s.id}
                style={{
                  left: pct(real.start),
                  width: ((real.end - real.start) / span) * 100 + '%',
                  background: t ? t.color + '2e' : '',
                  color: t?.color,
                }}
                className={(s.id === current?.id ? 'chosen ' : '') + (t ? '' : 'pending')}
              >
                {px > 64 && <em>{String(i + 1).padStart(2, '0')}</em>}
                {px > 40 ? (t?.name ?? '待标注') : ''}
              </span>
            );
          })}
        </div>
        {marks.map((s) => (
          <i className="gridline" key={s} style={{ left: pct(s * RATE) }} />
        ))}
        {current && (
          <div
            className="selection"
            style={{
              left: pct(current.start),
              width: ((current.end - current.start) / span) * 100 + '%',
            }}
          >
            {(['start', 'end'] as const).map((x) => (
              <div key={x} data-side={x} title="拖动边界以裁剪">
                <GripVertical size={14} />
              </div>
            ))}
            {draft && <b>{clock(draft.end - draft.start)}</b>}
          </div>
        )}
        <div className="playhead" style={{ left: pct(deck.cursor) }} />
      </div>
      {scale > 1 && (
        <input
          type="range"
          aria-label="拖动可视时间范围"
          className="pan"
          min="0"
          max={Math.round(frames - span)}
          value={Math.round(left)}
          onChange={(e) => setOffset(Number(e.target.value))}
        />
      )}
      <div className="cut-strip" role="group" aria-label="当前录音的片段">
        {list.map((s, i) => {
          const t = c.tags.find((t) => t.id === s.label);
          return (
            <button
              key={s.id}
              className={s.id === clip?.id ? 'current' : ''}
              onClick={() => onPick(s.id, s.start)}
              title={clock(s.start) + ' – ' + clock(s.end)}
            >
              <span style={{ background: t?.color ?? '#717582' }} /> {String(i + 1).padStart(2, '0')}{' '}
              {t?.name ?? '待标注'}
            </button>
          );
        })}
      </div>
    </div>
  );
}
