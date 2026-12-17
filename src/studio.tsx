import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Check,
  Star,
  AudioLines,
  Headphones,
  Search,
  SlidersHorizontal,
  ArrowDownAZ,
  ArrowDownWideNarrow,
  Plus,
  Trash2,
  Tags,
  Sparkles,
  ScanLine,
  Download,
  ChevronLeft,
  ChevronRight,
  Music2,
  ArrowRight,
  LoaderCircle,
  Timer,
  Clock3,
  ChevronUp,
} from 'lucide-react';
import { clock, RATE, type Corpus, type Track, type Clip, bounds, MIN, clamp } from './domain';
import { MiniWave, Sleeve, Tip, TagIcon } from './art';
import type { Deck } from './playback';
import type { Match } from './engine';
import type { Review } from './model';

export function Player({
  track,
  clip,
  deck,
  index,
  next,
  onSave,
}: {
  track: Track;
  clip?: Clip;
  deck: Deck;
  index: number;
  next: (step: number) => void;
  onSave: () => void;
}) {
  return (
    <section className="transport" aria-label="播放控制">
      <div className="media">
        <Sleeve index={index} size={56} />
        <div className="cut">
          <div className="track-title">
            <h2 title={track.name}>{track.name}</h2>
            {track.synthetic && <span className="badge">合成</span>}
          </div>
          <div className="meta">
            <AudioLines size={14} />
            <b>16 kHz</b>
            <i />
            单声道
            <i />
            {clock(track.pcm.length)}
          </div>
        </div>
      </div>
      <div className="controls">
        <Tip title="上一片段 (←)" onClick={() => next(-1)}>
          <SkipBack fill="currentColor" />
        </Tip>
        <button
          type="button"
          className="play"
          aria-label={deck.playing ? '暂停' : '播放'}
          title="播放或暂停 (空格)"
          onClick={() => (deck.playing ? deck.pause() : deck.play(track, clip, deck.cursor))}
        >
          {deck.playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" style={{ marginLeft: 2 }} />
          )}
        </button>
        <Tip title="下一片段 (→)" onClick={() => next(1)}>
          <SkipForward fill="currentColor" />
        </Tip>
        <Tip title="循环片段 (L)" active={deck.loop} onClick={deck.toggleLoop}>
          <Repeat />
        </Tip>
        <Tip title="从头播放整条录音" onClick={() => deck.play(track)}>
          <Headphones />
        </Tip>
      </div>
      <div className="volume">
        <div className="counter">
          {clock(deck.cursor)}
          <em> / {clock(track.pcm.length)}</em>
        </div>
        <div className="row">
          <Tip
            small
            title={deck.level ? '静音' : '恢复音量'}
            onClick={() => deck.adjust(deck.level ? 0 : 0.76)}
          >
            {deck.level ? <Volume2 /> : <VolumeX />}
          </Tip>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={deck.level}
            aria-label="音量"
            onChange={(e) => deck.adjust(Number(e.target.value))}
          />
          <Tip small title="导出整条 WAV" onClick={onSave}>
            <Download />
          </Tip>
        </div>
      </div>
    </section>
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <div>{icon}</div>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Library({
  c,
  selected,
  choose,
  onImport,
  matches,
  onClip,
  filter,
  clearFilter,
}: {
  c: Corpus;
  selected: string;
  choose: (id: string) => void;
  onImport: () => void;
  matches: Match[];
  onClip: (id: string) => void;
  filter: string;
  clearFilter: () => void;
}) {
  const [sort, order] = useState<'natural' | 'time' | 'name'>('natural');
  const [query, setQuery] = useState('');
  const [similar, toggle] = useState(false);
  const [search, setSearch] = useState(false);
  const [unfinished, limit] = useState(false);
  const rows = useMemo(() => {
    const files = c.tracks
      .map((track, i) => {
        const clips = c.clips.filter((s) => s.track === track.id);
        return { track, i, clips, labeled: clips.filter((s) => s.label).length };
      })
      .filter(({ track, clips, labeled }) => {
        const match = !filter || clips.some((s) => (filter === 'star' ? s.starred : s.label === filter));
        return (
          match &&
          track.name.toLowerCase().includes(query.trim().toLowerCase()) &&
          (!unfinished || labeled < clips.length)
        );
      });
    if (sort === 'time') files.sort((a, b) => b.track.pcm.length - a.track.pcm.length);
    if (sort === 'name') files.sort((a, b) => a.track.name.localeCompare(b.track.name, 'zh'));
    return files;
  }, [sort, c, query, filter, unfinished]);
  useEffect(() => {
    toggle(false);
    setQuery('');
    limit(false);
  }, [filter]);
  return (
    <section className="panel library" id="library">
      <div className="bar">
        <div className="tabs">
          <button className={!similar ? 'active' : ''} onClick={() => toggle(false)}>
            <Music2 />
            录音库 <small>{c.tracks.length}</small>
          </button>
          <button className={similar ? 'active' : ''} onClick={() => toggle(true)}>
            <ScanLine />
            相似片段
          </button>
        </div>
        {!similar && (
          <div className="row">
            <Tip
              title="搜索录音"
              active={search}
              onClick={() => {
                setSearch(!search);
                setQuery('');
              }}
            >
              <Search />
            </Tip>
            <Tip title="只看未完成录音" active={unfinished} onClick={() => limit(!unfinished)}>
              <SlidersHorizontal />
            </Tip>
            <Tip title="导入音频" onClick={onImport}>
              <Plus />
            </Tip>
          </div>
        )}
      </div>
      {!similar && search && (
        <div className="inset">
          <input
            autoFocus
            placeholder="搜索录音名称"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      {filter && !similar && (
        <div className="filter-note">
          正在筛选 · {filter === 'star' ? '含收藏片段' : c.tags.find((t) => t.id === filter)?.name}
          <button onClick={clearFilter}>清除</button>
        </div>
      )}
      {!similar ? (
        <div className="table">
          <div className="file-row legend">
            <button onClick={() => order(sort === 'name' ? 'natural' : 'name')}>
              录音名称 {sort === 'name' ? <ArrowDownAZ /> : <ChevronDown />}
            </button>
            <span>波形预览</span>
            <button onClick={() => order(sort === 'time' ? 'natural' : 'time')}>
              时长 {sort === 'time' ? <ArrowDownWideNarrow /> : <ChevronDown />}
            </button>
            <span>已标注</span>
          </div>
          <div className="tracklist">
            {rows.map(({ track, clips, labeled, i }) => (
              <button
                className={'file-row ' + (selected === track.id ? 'active' : '')}
                key={track.id}
                onClick={() => choose(track.id)}
              >
                <div className="media">
                  <Sleeve index={i} size={34} />
                  <b className="cut" title={track.name}>
                    {track.name}
                  </b>
                  {selected === track.id && <AudioLines size={16} />}
                </div>
                <MiniWave pcm={track.pcm} color={selected === track.id ? '#b4a2ff' : '#67697b'} />
                <code>{clock(track.pcm.length, 0)}</code>
                <span className="progress">
                  <span className="meter">
                    <i style={{ width: (100 * labeled) / (clips.length || 1) + '%' }} />
                  </span>
                  <code>
                    {labeled}/{clips.length}
                  </code>
                </span>
              </button>
            ))}
            {!rows.length && (
              <Empty icon={<Search />} title="没有匹配的录音">
                <button
                  className="quiet"
                  onClick={() => {
                    setQuery('');
                    limit(false);
                    clearFilter();
                  }}
                >
                  清除筛选
                </button>
              </Empty>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="padded muted">
            按倒谱序列的动态时间规整距离排序。距离越小，音色变化越接近。
          </div>
          <div className="tracklist">
            {matches.map(({ id, distance }) => {
              const a = c.clips.find((s) => s.id === id);
              if (!a) return null;
              const i = c.tracks.findIndex((t) => t.id === a.track),
                t = c.tracks[i];
              return (
                <button key={a.id} className="file-row" onClick={() => onClip(id)}>
                  <div className="media">
                    <Sleeve index={i} size={34} />
                    <b className="cut">{t.name}</b>
                  </div>
                  <MiniWave pcm={t.pcm} start={a.start} end={a.end} color="#ac98f5" />
                  <code>{clock(a.start, 1)}</code>
                  <code>{distance.toFixed(3)}</code>
                </button>
              );
            })}
            {!matches.length && (
              <Empty title="选中一个片段并加入更多样本后即可比对" icon={<ScanLine />} />
            )}
          </div>
        </>
      )}
    </section>
  );
}

export const percent = (x: number) => Math.round(x * 100) + '%';
export function Inspector({
  c,
  s,
  review,
  busy,
  onLabel,
  edit,
  remove,
  manage,
  save,
  next,
}: {
  c: Corpus;
  s?: Clip;
  review: Review | null;
  busy: boolean;
  onLabel: (key: string | null) => void;
  edit: (clip: Clip) => void;
  remove: () => void;
  manage: () => void;
  save: () => void;
  next: (d: number) => void;
}) {
  const [adjust, show] = useState(false);
  if (!s)
    return (
      <section className="panel">
        <Empty title="选择一个片段" icon={<ScanLine />}>
          <p>点击波形中的片段。选中空隙后可用「补段」建立标注。</p>
        </Empty>
      </section>
    );
  const [low, high] = bounds(c, s);
  const list = c.clips.filter((t) => t.track === s.track).sort((a, b) => a.start - b.start);
  const i = list.findIndex((t) => t.id === s.id);
  const score = review?.scores[s.id];
  const prediction = c.tags.find((t) => t.id === score?.label);
  const rank = score?.p.length ? Math.max(...score.p) : 0;
  return (
    <section className="panel inspector">
      <div className="bar">
        <h3>
          <Tags />
          片段标注
        </h3>
        <div className="row">
          <Tip
            title={s.starred ? '移出收藏' : '收藏片段'}
            active={s.starred}
            onClick={() => edit({ ...s, starred: !s.starred })}
          >
            <Star fill={s.starred ? 'currentColor' : 'none'} />
          </Tip>
          <Tip title="导出片段 WAV" onClick={save}>
            <Download />
          </Tip>
          <Tip title="移除片段，保留原音轨" onClick={remove}>
            <Trash2 />
          </Tip>
        </div>
      </div>
      <div className="insides">
        <div className="between">
          <div className="row">
            <Tip small title="上一片段" onClick={() => next(-1)}>
              <ChevronLeft />
            </Tip>
            <strong>片段 {String(i + 1).padStart(2, '0')}</strong>
            <Tip small title="下一片段" onClick={() => next(1)}>
              <ChevronRight />
            </Tip>
          </div>
          <button className="timing" onClick={() => show(!adjust)} title="编辑起止时间">
            <Timer size={15} />
            {clock(s.start, 2)} – {clock(s.end, 2)}
            {adjust ? <ChevronUp /> : <ChevronDown />}
          </button>
        </div>
        {adjust && (
          <div className="times" key={s.id + s.start + '-' + s.end}>
            {(['start', 'end'] as const).map((side) => (
              <label key={side}>
                <Clock3 size={14} />
                {side === 'start' ? '起点' : '终点'} (秒)
                <input
                  type="number"
                  defaultValue={s[side] / RATE}
                  step=".01"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    const v = e.target.valueAsNumber;
                    const t = !Number.isFinite(v)
                      ? s[side]
                      : side === 'start'
                        ? clamp(Math.round(v * RATE), low, s.end - MIN)
                        : clamp(Math.round(v * RATE), s.start + MIN, high);
                    e.target.value = String(t / RATE);
                    if (t !== s[side]) edit({ ...s, [side]: t });
                  }}
                />
              </label>
            ))}
          </div>
        )}
        <div className="labels">
          {c.tags.map((t, k) => (
            <button
              key={t.id}
              style={
                s.label === t.id
                  ? { borderColor: t.color + 'a6', background: t.color + '1a', color: t.color }
                  : {}
              }
              aria-pressed={s.label === t.id}
              title={t.name + (k < 9 ? ' (' + (k + 1) + ')' : '')}
              onClick={() => onLabel(t.id === s.label ? null : t.id)}
            >
              <TagIcon tag={t} />
              <span>{t.name}</span>
              {s.label === t.id ? <Check size={14} /> : k < 9 ? <kbd>{k + 1}</kbd> : null}
            </button>
          ))}
          <button onClick={manage} className="tag-add">
            <Plus />
            管理标签
          </button>
        </div>
        <div className="prediction">
          <div className="row">
            {busy ? <LoaderCircle className="spin" /> : <Sparkles />}
            {busy ? (
              '正在更新模型…'
            ) : !prediction ? (
              '标注两类声音后开始学习'
            ) : s.label ? (
              '已人工标注'
            ) : (
              <>
                模型建议 <b style={{ color: prediction.color }}>{prediction.name}</b>{' '}
                <code>{percent(rank)}</code>
              </>
            )}
          </div>
          {!busy && prediction && !s.label ? (
            <button onClick={() => onLabel(prediction.id)}>
              采纳 <Check />
            </button>
          ) : s.label ? (
            <button onClick={() => onLabel(null)}>清除</button>
          ) : (
            <ArrowRight size={15} />
          )}
        </div>
      </div>
    </section>
  );
}
