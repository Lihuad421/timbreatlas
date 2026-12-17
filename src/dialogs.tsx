import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  X,
  ArrowUpRight,
  Import,
  Check,
  Trash2,
  Plus,
  FolderOpen,
  FileAudio,
  FileJson,
  HardDrive,
  Table2,
  AudioLines,
  FileDown,
  Brain,
  FileText,
  Search,
  Keyboard,
  FileArchive,
  Radio,
  LoaderCircle,
} from 'lucide-react';
import { TagIcon, Tip, Sleeve } from './art';
import { addTag, removeTag, validate, type Corpus, type Shelf, type Clip, type Track } from './domain';
import { Empty } from './studio';
import { pack, csv, labelsText } from './codec';
import { download } from './client';
import { waveFile } from './audio';
import type { Review } from './model';

export function Modal({
  title,
  icon,
  close,
  children,
}: {
  title: string;
  icon: ReactNode;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <div className="bar">
          <h3>
            {icon}
            {title}
          </h3>
          <Tip title="关闭" onClick={close}>
            <X />
          </Tip>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </dialog>
  );
}
type Close = { close: () => void };
export function TagManager({ c, edit, close }: { c: Corpus; edit: (next: Corpus) => void } & Close) {
  const [text, write] = useState('');
  const [error, show] = useState('');
  function commit(fn: () => Corpus) {
    try {
      edit(fn());
      show('');
      return true;
    } catch (e) {
      show((e as Error).message);
      return false;
    }
  }
  return (
    <Modal title="标签库" icon={<AudioLines />} close={close}>
      <p>编辑名称后离开输入框即可保存。正在使用的标签不能删除。</p>
      {c.tags.map((t, i) => (
        <div className="tag-form" key={t.id}>
          <TagIcon tag={t} />
          <input
            maxLength={20}
            aria-label={t.name + ' 名称'}
            defaultValue={t.name}
            onBlur={(e) => {
              const name = e.currentTarget.value.trim();
              if (
                t.name !== name &&
                !commit(() =>
                  validate({ ...c, tags: c.tags.map((a) => (a.id === t.id ? { ...a, name } : a)) }),
                )
              )
                e.currentTarget.value = t.name;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          <code>{c.clips.filter((s) => s.label === t.id).length} 段</code>
          <Tip
            title={'删除' + t.name}
            disabled={c.tags.length === 1 || c.clips.some((s) => s.label === t.id)}
            onClick={() => commit(() => removeTag(c, t.id))}
          >
            <Trash2 />
          </Tip>
          <kbd>{i < 9 ? i + 1 : '–'}</kbd>
        </div>
      ))}
      {c.tags.length < 12 && (
        <form
          className="row add-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (commit(() => addTag(c, text))) write('');
          }}
        >
          <input
            value={text}
            onChange={(e) => write(e.target.value)}
            maxLength={20}
            placeholder="添加新标签"
            aria-label="添加新标签"
          />
          <button className="primary" disabled={!text.trim()}>
            <Plus />
            添加
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="warning">
          {error}
        </p>
      )}
    </Modal>
  );
}

export function Projects({
  c,
  shelf,
  create,
  load,
  restore,
  rename,
  close,
  busy,
  issue,
}: {
  c: Corpus;
  shelf: Shelf[];
  create: (name: string) => void;
  load: (id: string) => void;
  restore: (file: File) => void;
  rename: (name: string) => void;
  busy: boolean;
  issue: string;
} & Close) {
  const input = useRef<HTMLInputElement>(null);
  const [name, write] = useState('');
  const [previous, set] = useState(c.name);
  return (
    <Modal title="本机项目" icon={<FolderOpen />} close={close}>
      {issue && (
        <p role="alert" className="warning">
          {issue}
        </p>
      )}
      <p>项目保存在当前浏览器中。移动文件、清除站点数据或换电脑前，请先导出备份。</p>
      <form
        className="row add-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (previous.trim()) rename(previous.trim());
        }}
      >
        <input
          value={previous}
          aria-label="项目名称"
          maxLength={40}
          onChange={(e) => set(e.target.value)}
        />
        <button disabled={busy || !previous.trim() || previous.trim() === c.name} className="quiet">
          重命名
        </button>
      </form>
      <div className="project-list">
        {shelf.map((t) => (
          <button key={t.id} disabled={busy} onClick={() => load(t.id)}>
            <HardDrive />
            <b>{t.name}</b>
            <code>{t.count} 条</code>
            {t.id === c.id ? <Check /> : <ArrowUpRight />}
          </button>
        ))}
      </div>
      <form
        className="row add-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create(name.trim());
        }}
      >
        <input
          placeholder="新建空白项目"
          aria-label="新建项目名称"
          value={name}
          maxLength={40}
          onChange={(e) => write(e.target.value)}
        />
        <button className="primary" disabled={busy || !name.trim()}>
          <Plus />
          新建
        </button>
      </form>
      <input
        type="file"
        ref={input}
        hidden
        accept=".json"
        onChange={(e) => {
          if (e.target.files?.[0]) restore(e.target.files[0]);
          e.target.value = '';
        }}
      />
      <button className="quiet wide" disabled={busy} onClick={() => input.current?.click()}>
        <Import />
        将备份恢复为新项目
      </button>
    </Modal>
  );
}
export function AudioImport({
  ingest,
  close,
  busy,
  tracks,
  seconds,
  issue,
}: {
  ingest: (files: File[]) => void;
  busy: boolean;
  tracks: number;
  seconds: number;
  issue: string;
} & Close) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, hover] = useState(false);
  return (
    <Modal title="导入本机音频" icon={<FileAudio />} close={close}>
      <input
        type="file"
        multiple
        hidden
        accept="audio/*,.wav,.ogg,.m4a,.mp3,.flac"
        ref={input}
        onChange={(e) => {
          if (e.target.files?.length) ingest([...e.target.files]);
          e.target.value = '';
        }}
      />
      <button
        className={'drop ' + (drag ? 'over' : '')}
        disabled={busy}
        onDragOver={(e) => {
          e.preventDefault();
          hover(true);
        }}
        onDragLeave={() => hover(false)}
        onDrop={(e) => {
          e.preventDefault();
          hover(false);
          if (!busy && e.dataTransfer.files.length) ingest([...e.dataTransfer.files]);
        }}
        onClick={() => input.current?.click()}
      >
        {busy ? <LoaderCircle className="spin" /> : <Import />}
        <b>{busy ? '正在解码与切分' : '拖放录音，或点击选择文件'}</b>
        <span>PCM WAV · 浏览器支持的 MP3 / OGG / FLAC / M4A</span>
      </button>
      {issue && (
        <p role="alert" className="warning">
          {issue}
        </p>
      )}
      <p>
        每条 80 毫秒至 3 分钟，最大 48 MiB。音频转为 16 kHz
        单声道，并按起音变化切分。当前批次全部成功后才写入。
      </p>
      <div className="file-space">
        <HardDrive /> 已用 {tracks}/48 条录音 · {Math.round(seconds)}/600 秒
      </div>
    </Modal>
  );
}
export function Exporter({
  c,
  track,
  clip,
  review,
  close,
}: { c: Corpus; track?: Track; clip?: Clip; review: Review | null } & Close) {
  const one = track && clip;
  const actions = [
    {
      icon: FileArchive,
      name: '完整项目备份',
      explain: '包含全部音频、标签与标注 · .ta.json',
      run: () => download(pack(c), c.name + '.ta.json'),
    },
    {
      icon: Table2,
      name: '标注清单',
      explain: '逐段导出采样点、时间与标签 · CSV',
      run: () => download(csv(c), c.name + '.csv', 'text/csv;charset=utf-8'),
    },
    {
      icon: FileText,
      name: '当前音轨标签',
      explain: '已标注片段，兼容 Audacity 标签轨 · TXT',
      run:
        track && c.clips.some((s) => s.label && s.track === track.id)
          ? () => download(labelsText(c, track.id), track.name + '.txt', 'text/plain')
          : null,
    },
    {
      icon: Radio,
      name: '选中片段',
      explain: '单声道 16 kHz · PCM16 WAV',
      run: one
        ? () =>
            download(
              waveFile(track.pcm.slice(clip.start, clip.end)),
              track.name + '-' + clip.start + '.wav',
              'audio/wav',
            )
        : null,
    },
    {
      icon: Brain,
      name: '本地分类模型',
      explain: '支持命令行批处理，需要至少两类标注 · JSON',
      run: review?.model ? () => download(JSON.stringify(review.model), c.name + '.model.json') : null,
    },
    {
      icon: FileJson,
      name: '交叉验证报告',
      explain: '分类指标、混淆矩阵与标签顺序 · JSON',
      run: review?.validation
        ? () =>
            download(
              JSON.stringify(
                {
                  classes: review.model?.classes,
                  validation: review.validation,
                  synthetic: c.tracks.some((t) => t.synthetic),
                },
                null,
                2,
              ),
              c.name + '.metrics.json',
            )
        : null,
    },
  ];
  return (
    <Modal title="导出中心" icon={<FileDown />} close={close}>
      <div className="project-list">
        {actions.map(({ icon: Icon, name, explain, run }) => (
          <button key={name} disabled={!run} onClick={() => run?.()}>
            <Icon />
            <div>
              <b>{name}</b>
              <small>{explain}</small>
            </div>
            <FileDown />
          </button>
        ))}
      </div>
      <p>导出文件可能包含个人音频或录音名称，请在分享前检查内容。</p>
    </Modal>
  );
}
export function Finder({ c, select, close }: { c: Corpus; select: (t: Track) => void } & Close) {
  const [query, write] = useState('');
  const list = c.tracks.filter((t) => t.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Modal title="查找录音" icon={<Search />} close={close}>
      <input
        autoFocus
        aria-label="搜索录音名称"
        placeholder="输入名称，按回车打开第一条…"
        value={query}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && list.length && !e.nativeEvent.isComposing) select(list[0]);
        }}
      />
      <div className="project-list">
        {list.map((t) => (
          <button key={t.id} onClick={() => select(t)}>
            <Sleeve index={c.tracks.indexOf(t)} size={30} />
            <b>{t.name}</b>
            <ArrowUpRight />
          </button>
        ))}
        {!list.length && <Empty icon={<Search />} title="未找到录音" />}
      </div>
    </Modal>
  );
}
export function Guide({ close }: Close) {
  return (
    <Modal title="工作台快捷键" icon={<Keyboard />} close={close}>
      <p>
        点波形设置播放头，拖动选区两端裁剪。选择空白区后可补段。合并标签不同的两段会清空合并后的标签。
      </p>
      {[
        '播放或暂停|空格',
        '上一段 / 下一段|← / →',
        '循环选中段|L',
        '按标签顺序标注|1 – 9',
        '在播放头处分段|S',
        '撤销 / 重做|Ctrl Z / Ctrl Shift Z',
        '搜索录音|Ctrl K',
        '显示帮助|?',
      ].map((row) => (
        <div key={row} className="keyrow">
          <span>{row.split('|')[0]}</span>
          <kbd>{row.split('|')[1]}</kbd>
        </div>
      ))}
      <p>音频在本地处理。请只导入有使用权的录音。清理浏览器前记得备份项目。</p>
      <details>
        <summary>开源许可与第三方组件</summary>
        <pre>{(document.getElementById('notices') as HTMLTemplateElement)?.content.textContent}</pre>
      </details>
    </Modal>
  );
}
