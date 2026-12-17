import { useState, useRef, useEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines,
  AudioWaveform,
  ChartScatter,
  ListChecks,
  ChartNoAxesCombined,
  ChevronsUpDown,
  ChevronRight,
  Check,
  CircleAlert,
  HardDrive,
  Menu,
  Plus,
  FileDown,
  Search,
  Keyboard,
  LoaderCircle,
  PanelsTopLeft,
  Star,
  X,
  Settings2,
  FolderInput,
  Headphones,
  CloudOff,
  Trash2,
} from 'lucide-react';
import {
  blank,
  check,
  combine,
  id,
  newRegion,
  removeTrack,
  replaceClip,
  split,
  validate,
  RATE,
  type Archive,
  type Clip,
  type Corpus,
  type Track,
  type Shelf,
} from './domain';
import { example } from './synthesis';
import { openShelf, type Repository } from './storage';
import { Mark, Sleeve, TagIcon, Tip } from './art';
import { useSession, useAnalysis } from './session';
import { useDeck } from './playback';
import { Timeline } from './timeline';
import { Empty, Library, Inspector, Player } from './studio';
import { Atlas, Evaluation, Queue } from './insights';
import { AudioImport, Exporter, Finder, Guide, Modal, Projects, TagManager } from './dialogs';
import { decodeFile, download } from './client';
import { waveFile, identical } from './audio';
import { unpack } from './codec';

type RootData = { archive: Archive; store: Repository | null; warning?: string };
type Panel = 'project' | 'tags' | 'import' | 'export' | 'find' | 'guide' | 'remove' | 'file' | null;
const pages = [
  { key: 'edit', name: '片段工作台', icon: AudioWaveform },
  { key: 'map', name: '声音地图', icon: ChartScatter },
  { key: 'review', name: '智能复核', icon: ListChecks },
  { key: 'metrics', name: '模型评估', icon: ChartNoAxesCombined },
] as const;
type Page = (typeof pages)[number]['key'];
const errorText = (e: unknown) => (e instanceof Error ? e.message : '无法处理此操作');

async function boot(): Promise<RootData> {
  try {
    const store = await openShelf();
    const list = await store.list();
    if (list.length) {
      const key = localStorage.getItem('ta.current');
      return { archive: await store.read(list.find((t) => t.id === key)?.id ?? list[0].id), store };
    }
    const corpus = example();
    const version = await store.commit(corpus, 0);
    return { archive: { corpus, version, updated: Date.now() }, store };
  } catch (e) {
    return {
      archive: { corpus: example(), version: 0, updated: Date.now() },
      store: null,
      warning: '本地存储不可用，当前使用临时模式。请导出备份。' + errorText(e),
    };
  }
}

function Studio({ initial, switchTo }: { initial: RootData; switchTo: (data: RootData) => void }) {
  const [message, notify] = useState(initial.warning ?? '');
  const [page, go] = useState<Page>('edit');
  const [dialog, open] = useState<Panel>(null);
  const [drawer, toggle] = useState(false);
  const [loading, wait] = useState(false);
  const [issue, fail] = useState('');
  const [shelf, list] = useState<Shelf[]>([]);
  const [filter, setFilter] = useState('');
  const session = useSession(initial.archive, initial.store, notify);
  const { c } = session;
  const [location, pick] = useState({
    track: c.tracks[0]?.id ?? '',
    clip: c.id === 'demo-port' ? 'c0_1' : (c.clips[0]?.id ?? ''),
  });
  const track = c.tracks.find((t) => t.id === location.track) ?? c.tracks[0];
  const clips = useMemo(
    () => c.clips.filter((s) => s.track === track?.id).sort((a, b) => a.start - b.start),
    [c.clips, track],
  );
  const clip =
    location.clip === '' ? undefined : (clips.find((s) => s.id === location.clip) ?? clips[0]);
  const { review, images, matches, busy, engine } = useAnalysis(c, clip?.id ?? '', notify);
  const deck = useDeck(notify);
  const main = useRef<HTMLElement>(null);
  const initialized = useRef(false);
  const total = c.tracks.reduce((x, t) => x + t.pcm.length / RATE, 0);
  const done = c.clips.filter((s) => s.label).length;
  const state = { saved: '本机已保存', memory: '临时项目', busy: '正在保存', blocked: '保存已暂停' }[
    session.saved
  ];
  useEffect(() => {
    if (!initialized.current) {
      initialized.current = true;
      deck.seek(clip?.start ?? 0);
    }
    try {
      localStorage.setItem('ta.current', c.id);
    } catch {}
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(''), 4400);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    fail('');
    toggle(false);
  }, [dialog]);
  useEffect(() => {
    if (dialog === 'project')
      void session
        .flush()
        .then(() => initial.store?.list())
        .then((x) => list(x ?? []))
        .catch((e) => fail(errorText(e)));
  }, [dialog, c.name]);
  function close() {
    if (!loading) {
      open(null);
      fail('');
    }
  }
  function safe(fn: () => void) {
    try {
      fn();
    } catch (e) {
      notify(errorText(e));
    }
  }
  function nav(to: Page) {
    notify('');
    deck.seek(clip?.start ?? 0);
    toggle(false);
    go(to);
    main.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }
  function jump(s: Clip | undefined, t: Track = track, at = s?.start ?? 0) {
    deck.seek(at);
    pick({ track: s?.track ?? t?.id ?? '', clip: s?.id ?? '' });
  }
  function activate(key: string, scroll = true) {
    const s = c.clips.find((x) => x.id === key);
    if (!s) return;
    if (scroll) nav('edit');
    jump(s);
  }
  function choose(key: string) {
    const t = c.tracks.find((f) => f.id === key);
    if (!t) return;
    const list = c.clips.filter((s) => s.track === key).sort((a, b) => a.start - b.start);
    nav('edit');
    jump(
      list.find((s) => (filter === 'star' ? s.starred : filter ? s.label === filter : !s.label)) ??
        list[0],
      t,
    );
    close();
  }
  function next(step: number) {
    if (clips.length) {
      const i = clip ? clips.indexOf(clip) : step === 1 ? -1 : 0;
      jump(clips[(i + step + clips.length) % clips.length]);
    }
  }
  function revise(s: Clip) {
    safe(() => {
      session.edit(replaceClip(c, s));
      if (clip && s.id === clip.id && (deck.cursor < s.start || deck.cursor >= s.end)) jump(s);
    });
  }
  function label(s: Clip, key: string | null) {
    revise({ ...s, label: key });
    const name = c.tags.find((t) => t.id === key)?.name;
    notify(name ? '已标注为「' + name + '」' : '已移除标签');
  }
  function cut() {
    if (!clip) return;
    safe(() => {
      const replacement = id();
      const next = split(c, clip, deck.cursor, replacement);
      session.edit(next);
      jump(next.clips.find((x) => x.id === replacement));
    });
  }
  function join() {
    if (!clip) return;
    safe(() => {
      const next = combine(c, clip);
      session.edit(next);
      jump(next.clips.find((x) => x.id === clip.id));
    });
  }
  function back(redo = false) {
    deck.seek(0);
    notify(redo ? '已重做' : '已撤销');
    if (redo) session.redo();
    else session.undo();
  }
  function showFilter(key: string) {
    setFilter(key === filter ? '' : key);
    nav('edit');
    requestAnimationFrame(() =>
      document.getElementById('library')?.scrollIntoView({ block: 'nearest' }),
    );
  }
  function discard() {
    if (dialog === 'file' && track) {
      const next = removeTrack(c, track.id);
      session.edit(next);
      jump(
        next.clips.find((s) => s.track === next.tracks[0]?.id),
        next.tracks[0],
      );
    } else if (dialog === 'remove' && clip) {
      session.edit({ ...c, clips: c.clips.filter((s) => s.id !== clip.id) });
      jump(undefined, track, clip.start);
    }
    close();
    notify('已移除，可以撤销');
  }
  async function ingest(files: File[]) {
    if (loading || !files.length) return;
    fail('');
    wait(true);
    try {
      check(files.length + c.tracks.length <= 48, '录音总数不能超过 48');
      const next = { ...c, tracks: [...c.tracks], clips: [...c.clips] };
      let first: Clip | undefined;
      for (const file of files) {
        const pcm = await decodeFile(file);
        check(!next.tracks.some((t) => identical(t.pcm, pcm)), '录音重复 · ' + file.name);
        const key = id();
        const regions = await engine.cut(pcm);
        const added = regions.map((r) => ({ ...r, id: id(), track: key, label: null }));
        next.tracks.push({ id: key, name: file.name.slice(0, 100), pcm, synthetic: false });
        next.clips.push(...added);
        validate(next);
        first ??= added[0];
      }
      session.edit(next);
      nav('edit');
      jump(first);
      setFilter('');
      open(null);
      notify(`已导入 ${files.length} 条录音`);
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  async function switchBook(action: string | Corpus | File) {
    if (loading) return;
    wait(true);
    try {
      await session.flush();
      const store = initial.store;
      if (!store) throw Error('临时模式无法切换项目，请在允许本地存储的浏览器中打开');
      let archive: Archive;
      if (typeof action === 'string') {
        if (action === c.id) {
          open(null);
          return;
        }
        archive = await store.read(action);
      } else {
        if (action instanceof File) check(action.size < 55 * 1024 * 1024, '备份超过 55 MiB');
        const corpus = action instanceof File ? unpack(await action.text()) : action;
        const version = await store.commit(corpus, 0);
        archive = { corpus, version, updated: Date.now() };
      }
      switchTo({ archive, store });
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  function saveWave(single: boolean) {
    if (!track) return;
    const region = single ? clip : undefined;
    const pcm = region ? track.pcm.slice(region.start, region.end) : track.pcm;
    download(waveFile(pcm), track.name + (region ? '-' + region.start : '') + '.wav', 'audio/wav');
  }
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (
        dialog ||
        e.altKey ||
        e.isComposing ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      const cmd = e.metaKey || e.ctrlKey,
        key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        toggle(false);
        return;
      }
      if (cmd && key === 'k') {
        e.preventDefault();
        open('find');
        return;
      }
      if (cmd && key === 'z') {
        e.preventDefault();
        back(e.shiftKey);
        return;
      }
      if (key === '?') {
        open('guide');
        return;
      }
      if (page !== 'edit' || !track || cmd || drawer) return;
      if (e.key === ' ' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))
        return;
      if (key === ' ') {
        e.preventDefault();
        if (deck.playing) deck.pause();
        else void deck.play(track, clip, deck.cursor);
      }
      if (key === 'l') deck.toggleLoop();
      if (/^([1-9])$/.test(key) && clip && c.tags[Number(key) - 1])
        label(clip, c.tags[Number(key) - 1].id);
      if (key === 'arrowleft' || key === 'arrowright') {
        e.preventDefault();
        next(key === 'arrowright' ? 1 : -1);
      }
      if (key === 's') cut();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  });
  const current = pages.find((p) => p.key === page)!;
  const Icon = current.icon;
  return (
    <div className="shell">
      {drawer && <button className="scrim" onClick={() => toggle(false)} aria-label="关闭侧栏" />}
      <aside className={'sidebar ' + (drawer ? 'shown' : '')}>
        <div className="identity">
          <Mark />
          <b>TimbreAtlas</b>
          <button className="mobile" aria-label="收起导航" onClick={() => toggle(false)}>
            <X />
          </button>
        </div>
        <button className="project" onClick={() => open('project')} title="切换或创建项目">
          <Sleeve index={c.id === 'demo-port' ? 0 : 3} size={33} />
          <div className="cut">
            <b className="cut">{c.name}</b>
            <small>{c.tracks.length} 条录音</small>
          </div>
          <ChevronsUpDown size={16} />
        </button>
        <div className="navscroll">
          <p className="eyebrow">工作区</p>
          <nav>
            {pages.map(({ key, name, icon: Item }) => (
              <button key={key} className={page === key ? 'selected' : ''} onClick={() => nav(key)}>
                <Item />
                {name}
                {key === 'review' && <small>{c.clips.length - done}</small>}
              </button>
            ))}
            <button onClick={() => open('export')}>
              <FileDown />
              导出中心
            </button>
          </nav>
          <div className="between">
            <p className="eyebrow">标签库</p>
            <Tip small title="管理标签" onClick={() => open('tags')}>
              <Settings2 />
            </Tip>
          </div>
          <div className="taglist">
            {c.tags.map((t) => (
              <button
                key={t.id}
                className={filter === t.id ? 'selected' : ''}
                onClick={() => showFilter(t.id)}
                title={'筛选包含 ' + t.name + ' 的录音'}
              >
                <TagIcon tag={t} />
                <b className="cut">{t.name}</b>
                <code>{c.clips.filter((s) => s.label === t.id).length}</code>
              </button>
            ))}
            <button onClick={() => showFilter('star')} className={filter === 'star' ? 'selected' : ''}>
              <Star size={16} />
              收藏片段<code>{c.clips.filter((s) => s.starred).length}</code>
            </button>
          </div>
        </div>
        <div className="sidefoot">
          <div className="between">
            <span>
              <AudioLines /> 标注进度
            </span>
            <b>{Math.round((100 * done) / (c.clips.length || 1))}%</b>
          </div>
          <div className="meter">
            <i style={{ width: (100 * done) / (c.clips.length || 1) + '%' }} />
          </div>
          <small>
            已完成 {done} / {c.clips.length} 个片段
          </small>
          <button className="help" onClick={() => open('guide')}>
            <Keyboard />
            快捷键与帮助<kbd>?</kbd>
          </button>
        </div>
      </aside>
      <div className="body">
        <header>
          <button className="mobile" onClick={() => toggle(true)} title="展开导航" aria-label="展开导航">
            <Menu />
          </button>
          <div className="crumb">
            <PanelsTopLeft />
            <span>工作区</span>
            <ChevronRight />
            <b>
              <Icon />
              {current.name}
            </b>
          </div>
          <div className="header-actions">
            <div className={'save-state ' + session.saved} title="仅保存在当前浏览器">
              {session.saved === 'saved' ? (
                <Check />
              ) : session.saved === 'busy' ? (
                <LoaderCircle className="spin" />
              ) : (
                <CloudOff />
              )}
              <span>{state}</span>
            </div>
            <button className="find" aria-label="查找录音" onClick={() => open('find')}>
              <Search />
              <span>搜索</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button className="primary" onClick={() => open('import')}>
              <Plus />
              导入音频
            </button>
          </div>
        </header>
        <main ref={main}>
          {(session.saved === 'blocked' || session.saved === 'memory') && (
            <div className="notice">
              <CircleAlert />
              本页改动未保存，请先导出完整备份。<button onClick={() => open('export')}>导出</button>
            </div>
          )}
          {page === 'edit' && track ? (
            <div className="workspace">
              <div className="editor panel">
                <Player
                  track={track}
                  clip={clip}
                  deck={deck}
                  index={c.tracks.indexOf(track)}
                  next={next}
                  onSave={() => saveWave(false)}
                />
                <Timeline
                  key={track.id}
                  c={c}
                  track={track}
                  deck={deck}
                  clip={clip}
                  image={images[track.id]}
                  onPick={(id, position) =>
                    jump(
                      clips.find((s) => s.id === id),
                      track,
                      position,
                    )
                  }
                  onEdit={revise}
                  onAdd={(a, b) =>
                    safe(() => {
                      const updated = newRegion(c, track.id, a, b);
                      session.edit(updated);
                      jump(updated.clips.at(-1));
                    })
                  }
                  onSplit={cut}
                  onCombine={join}
                  undo={() => back()}
                  redo={() => back(true)}
                  canUndo={session.canUndo}
                  canRedo={session.canRedo}
                />
              </div>
              <div className="work-bottom">
                <Library
                  key={filter}
                  c={c}
                  selected={track.id}
                  choose={choose}
                  onImport={() => open('import')}
                  matches={matches}
                  onClip={activate}
                  filter={filter}
                  clearFilter={() => setFilter('')}
                />
                <Inspector
                  c={c}
                  s={clip}
                  review={review}
                  busy={busy}
                  edit={revise}
                  next={next}
                  onLabel={(key) => clip && label(clip, key)}
                  manage={() => open('tags')}
                  remove={() => open('remove')}
                  save={() => saveWave(true)}
                />
              </div>
              <div className="footer">
                <span>
                  <HardDrive />
                  {Math.round(total)} / 600 秒 · 仅本地处理
                </span>
                <button onClick={() => open('file')}>
                  <Trash2 />
                  移除当前录音
                </button>
              </div>
            </div>
          ) : !track ? (
            <div className="workspace">
              <div className="panel blank">
                <Empty icon={<Headphones />} title="导入第一条录音">
                  <p>在本机解码和切分，人工标注后自动训练。</p>
                  <div className="row">
                    <button onClick={() => open('import')} className="primary">
                      <FolderInput />
                      导入音频
                    </button>
                    {session.canUndo && (
                      <button className="quiet" onClick={() => back()}>
                        撤销移除
                      </button>
                    )}
                  </div>
                </Empty>
              </div>
            </div>
          ) : review ? (
            page === 'map' ? (
              <Atlas c={c} review={review} open={activate} />
            ) : page === 'review' ? (
              <Queue c={c} review={review} open={activate} assign={label} deck={deck} />
            ) : (
              <Evaluation
                c={c}
                review={review}
                open={activate}
                save={() => {
                  if (review.model && !busy)
                    download(JSON.stringify(review.model), c.name + '.model.json');
                  else notify('请等待模型更新');
                }}
              />
            )
          ) : (
            <Empty title={busy ? '分析声音特征…' : '暂无分析结果'} icon={<AudioLines />} />
          )}
        </main>
      </div>
      {dialog === 'project' && (
        <Projects
          issue={issue}
          c={c}
          shelf={shelf}
          create={(name) => switchBook(blank(name))}
          load={switchBook}
          restore={switchBook}
          busy={loading}
          close={close}
          rename={(name) =>
            safe(() => {
              session.edit({ ...c, name });
              close();
            })
          }
        />
      )}
      {dialog === 'tags' && <TagManager c={c} edit={session.edit} close={close} />}
      {dialog === 'find' && <Finder c={c} select={(t) => choose(t.id)} close={close} />}
      {dialog === 'guide' && <Guide close={close} />}
      {dialog === 'import' && (
        <AudioImport
          issue={issue}
          ingest={ingest}
          busy={loading}
          tracks={c.tracks.length}
          seconds={total}
          close={close}
        />
      )}
      {dialog === 'export' && (
        <Exporter c={c} track={track} clip={clip} review={busy ? null : review} close={close} />
      )}
      {(dialog === 'remove' || dialog === 'file') && (
        <Modal
          icon={<Trash2 />}
          title={dialog === 'file' ? '移除当前录音' : '移除当前片段'}
          close={close}
        >
          <p>
            {dialog === 'file'
              ? '将从项目中移除「' + track.name + '」及其全部标注。原始文件不会改变。'
              : '录音会保留，当前片段的边界、标签和收藏将被移除。'}
          </p>
          <div className="row modal-buttons">
            <button className="quiet" onClick={close}>
              取消
            </button>
            <button className="danger" onClick={discard}>
              确认移除
            </button>
          </div>
        </Modal>
      )}

      {message && (
        <div className="toast" role="status">
          {message}
          <button aria-label="关闭通知" onClick={() => notify('')}>
            <X />
          </button>
        </div>
      )}
    </div>
  );
}
function Root() {
  const [data, load] = useState<RootData | null>(null);
  useEffect(() => {
    void boot().then(load);
  }, []);
  if (!data)
    return (
      <div className="boot">
        <Mark />
        <b>TimbreAtlas</b>
        <span>准备本地声音工作区…</span>
      </div>
    );
  return <Studio key={data.archive.corpus.id} initial={data} switchTo={load} />;
}
createRoot(document.getElementById('app')!).render(<Root />);
