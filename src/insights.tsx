import { useState, useLayoutEffect, useMemo, useRef } from 'react';
import { spread } from './layout';
import {
  ChevronRight,
  ArrowRight,
  Check,
  ChevronsRight,
  CloudDownload,
  Focus,
  Goal,
  ChartScatter,
  ChartNoAxesCombined,
  AudioLines,
  Microscope,
  Layers,
  Play,
  Pause,
  ScanSearch,
  Sparkles,
  Shuffle,
  Dices,
  FileWarning,
  CheckCheck,
  Waypoints,
} from 'lucide-react';
import type { Review } from './model';
import { clock, type Corpus, type Clip } from './domain';
import type { Deck } from './playback';
import { Sleeve, MiniWave, TagIcon } from './art';
import { Empty, percent } from './studio';

type Actions = { c: Corpus; review: Review; open: (id: string) => void };

export function Atlas({ c, review, open }: Actions) {
  const box = useRef<HTMLDivElement>(null);
  const [size, resize] = useState([620, 430]);
  useLayoutEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width && r.height) resize([r.width, r.height]);
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [c.clips.length]);
  const dots = useMemo(() => spread(review.points, size[0], size[1]), [review.points, size]);
  const [tag, filter] = useState('all');
  const [hover, highlight] = useState('');
  const [pinned, pin] = useState(c.clips[0]?.id ?? '');
  const [predicted, show] = useState(false);
  const visible = c.clips.filter((s) => tag === 'all' || (tag === 'none' ? !s.label : tag === s.label));
  const active = visible.find((s) => s.id === (hover || pinned)) ?? visible[0];
  const trackIndex = c.tracks.findIndex((t) => t.id === active?.track);
  const t = c.tracks[trackIndex],
    p = review.scores[active?.id];
  if (!c.clips.length) return <Empty icon={<ChartScatter />} title="导入音频后生成声音地图" />;
  return (
    <div className="subpage">
      <div className="page-title">
        <div>
          <h1>声音地图</h1>
          <p>每个点是一段声音。位置由音色特征和局部邻域计算，与标签无关。</p>
        </div>
        <button
          className={'quiet ' + (predicted ? 'toggled' : '')}
          aria-pressed={predicted}
          onClick={() => show(!predicted)}
        >
          <Sparkles />
          预测着色
        </button>
      </div>
      <div className="insight-grid">
        <section className="panel">
          <div className="legend-list">
            {[
              { id: 'all', name: '全部', color: '#cec5ff' },
              ...c.tags,
              { id: 'none', name: '待标注', color: '#888c9c' },
            ].map((t) => (
              <button key={t.id} className={tag === t.id ? 'toggled' : ''} onClick={() => filter(t.id)}>
                <i style={{ background: t.color }} />
                {t.name}
              </button>
            ))}
          </div>
          <div className="plot" ref={box}>
            <div className="plot-corner">
              <span />
              <b>
                {visible.length} / {c.clips.length}
              </b>{' '}
              个片段
            </div>
            {visible.map((s) => {
              const xy = dots[s.id];
              if (!xy) return null;
              const [x, y] = xy;
              const cls = c.tags.find(
                (t) => t.id === (s.label ?? (predicted ? review.scores[s.id]?.label : null)),
              );
              return (
                <button
                  key={s.id}
                  className={'dot ' + (s.id === active?.id ? 'focus-dot' : '')}
                  style={{
                    left: x + '%',
                    top: y + '%',
                    background: cls?.color ?? '#808296',
                    borderStyle: s.label ? 'solid' : 'dashed',
                    borderColor: cls?.color ?? '#c1c3d0',
                  }}
                  onClick={() => pin(s.id)}
                  onDoubleClick={() => open(s.id)}
                  onFocus={() => highlight(s.id)}
                  onBlur={() => highlight('')}
                  onMouseEnter={() => highlight(s.id)}
                  onMouseLeave={() => highlight('')}
                  title={
                    c.tracks.find((t) => t.id === s.track)?.name +
                    ' · ' +
                    clock(s.start) +
                    ' · ' +
                    (cls?.name ?? '未标注')
                  }
                />
              );
            })}
            {!visible.length && <Empty title="暂无对应片段" icon={<ScanSearch />} />}
          </div>
          <div className="padded muted">
            <Waypoints size={15} />{' '}
            点击查看，双击定位。虚线边缘代表未标注的片段。为便于点选，近邻点会稍作避让。
          </div>
        </section>
        <aside className="panel sideinfo">
          {active && t ? (
            <>
              <div className="media">
                <Sleeve size={50} index={trackIndex} />
                <div className="cut">
                  <h3>{t.name}</h3>
                  <code>
                    {clock(active.start)} – {clock(active.end)}
                  </code>
                </div>
              </div>
              <MiniWave pcm={t.pcm} start={active.start} end={active.end} color="#b59bfd" />
              <div className="between">
                <span>人工标签</span>
                <b>{c.tags.find((t) => t.id === active.label)?.name ?? '待标注'}</b>
              </div>
              <h4>
                <Sparkles />
                分类器得分
              </h4>
              {review.model && p ? (
                review.model.classes.map((tag, i) => (
                  <div key={tag.id} className="score-row">
                    <TagIcon tag={tag} />
                    {tag.name}
                    <span className="meter">
                      <i style={{ width: percent(p.p[i]), background: tag.color }} />
                    </span>
                    <code>{percent(p.p[i])}</code>
                  </div>
                ))
              ) : (
                <p>至少标注两类声音后显示模型输出。</p>
              )}
              <button className="primary wide" onClick={() => open(active.id)}>
                <Focus />
                在工作台打开
              </button>
            </>
          ) : (
            <Empty title="请选择样本点" icon={<ChartScatter />} />
          )}
        </aside>
      </div>
    </div>
  );
}

export function Queue({
  c,
  review,
  open,
  assign,
  deck,
}: { assign: (s: Clip, key: string) => void; deck: Deck } & Actions) {
  const [skip, exclude] = useState<string[]>([]);
  const [active, set] = useState('');
  const [playing, setPlaying] = useState('');
  const [disputes, view] = useState(false);
  const order = review.queue.filter(
    (r) => !skip.includes(r.id) && c.clips.some((s) => s.id === r.id && s.label === null),
  );
  const item = order.find((r) => r.id === active) ?? order[0];
  const candidate = c.clips.find((x) => x.id === item?.id);
  const file = c.tracks.findIndex((t) => t.id === candidate?.track),
    track = c.tracks[file];
  const score = review.scores[candidate?.id ?? ''];
  function listen(s: Clip) {
    if (deck.playing && s.id === playing) {
      deck.pause();
      return;
    }
    setPlaying(s.id);
    void deck.play(c.tracks.find((t) => t.id === s.track)!, s);
  }
  return (
    <div className="subpage">
      <div className="page-title">
        <div>
          <h1>智能复核</h1>
          <p>按不确定性、模型分歧和声音差异排序，降低重复试听。</p>
        </div>
        <button
          className="quiet"
          onClick={() => {
            deck.pause();
            view(!disputes);
          }}
        >
          {disputes ? <Layers /> : <FileWarning />}
          {disputes ? '回到待标注' : '近邻异标 · ' + review.conflicts.length}
        </button>
      </div>
      {disputes ? (
        <div className="panel">
          <div className="bar">
            <h3>
              <FileWarning />
              跨录音的近邻标签分歧
            </h3>
          </div>
          {review.conflicts.length ? (
            review.conflicts.map((pair) => (
              <div key={pair.id} className="conflict-pair">
                {[pair.id, pair.other].map((id) => {
                  const s = c.clips.find((x) => x.id === id);
                  if (!s) return null;
                  return (
                    <div key={id} className="row">
                      <button className="square" title="试听" onClick={() => listen(s)}>
                        <Play />
                      </button>
                      <button className="quiet" onClick={() => open(id)}>
                        {c.tracks.find((t) => t.id === s.track)?.name} {clock(s.start)} ·{' '}
                        {c.tags.find((t) => t.id === s.label)?.name} <ArrowRight />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))
          ) : (
            <Empty icon={<CheckCheck />} title="未发现符合阈值的异标近邻">
              <p>当前筛选只比较不同录音中距离较近的已标注片段。</p>
            </Empty>
          )}
        </div>
      ) : candidate && score ? (
        <div className="insight-grid">
          <section className="panel review-focus">
            <div className="between">
              <h3>
                <ScanSearch />
                当前候选
              </h3>
              <button className="quiet" onClick={() => open(candidate.id)}>
                精细裁剪 <ArrowRight />
              </button>
            </div>
            <div className="listen">
              <Sleeve index={file} size={104} />
              <h2>{track.name}</h2>
              <code>
                {clock(candidate.start)} — {clock(candidate.end)}
              </code>
              <div className="row">
                <button className="play" aria-label="试听候选片段" onClick={() => listen(candidate)}>
                  {deck.playing && playing === candidate.id ? (
                    <Pause fill="currentColor" />
                  ) : (
                    <Play fill="currentColor" />
                  )}
                </button>
                <MiniWave pcm={track.pcm} start={candidate.start} end={candidate.end} color="#b99fff" />
              </div>
            </div>
            <div className="review-stats">
              <div>
                <Dices />
                预测熵<b>{score.label ? score.entropy.toFixed(3) : '—'}</b>
              </div>
              <div>
                <Shuffle />
                模型分歧<b>{score.label ? score.disagreement.toFixed(3) : '—'}</b>
              </div>
              <div>
                <Waypoints />
                新颖距离<b>{item.distance.toFixed(3)}</b>
              </div>
            </div>
            <h4>试听后选择标签，数字为模型得分</h4>
            <div className="decision">
              {c.tags.map((t) => {
                const k = review.model?.classes.findIndex((x) => x.id === t.id) ?? -1;
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      deck.pause();
                      set('');
                      assign(candidate, t.id);
                    }}
                  >
                    <TagIcon tag={t} />
                    {t.name}
                    <code>{k >= 0 ? percent(score.p[k]) : '—'}</code>
                  </button>
                );
              })}
              <button
                onClick={() => {
                  deck.pause();
                  exclude([...skip, candidate.id]);
                  set('');
                }}
              >
                <ChevronsRight />
                稍后处理
              </button>
            </div>
          </section>
          <aside className="panel queue-panel">
            <div className="bar">
              <h3>
                <Layers />
                待复核 · {order.length}
              </h3>
              {!!skip.length && (
                <button className="link" onClick={() => exclude([])}>
                  恢复跳过
                </button>
              )}
            </div>
            <div className="queuelist">
              {order.map((a, k) => {
                const s = c.clips.find((x) => x.id === a.id);
                if (!s) return null;
                const i = c.tracks.findIndex((t) => t.id === s.track);
                return (
                  <button
                    className={s.id === candidate.id ? 'active' : ''}
                    key={s.id}
                    onClick={() => {
                      deck.pause();
                      set(s.id);
                    }}
                  >
                    <code>{String(k + 1).padStart(2, '0')}</code>
                    <Sleeve index={i} size={32} />
                    <div className="cut">
                      <b>{c.tracks[i].name}</b>
                      <small>{clock(s.start)}</small>
                    </div>
                    <code title="综合优先级">{a.value.toFixed(2)}</code>
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      ) : (
        <div className="panel">
          <Empty icon={<Check />} title={skip.length ? '当前候选已看完' : '暂无待标注的片段'}>
            {!!skip.length && (
              <button className="quiet" onClick={() => exclude([])}>
                恢复跳过的片段
              </button>
            )}
          </Empty>
        </div>
      )}
    </div>
  );
}

export function Evaluation({ c, review, save, open }: { save: () => void } & Actions) {
  const [cell, select] = useState<[number, number] | null>(null);
  const { validation: m, model } = review;
  const n = c.clips.filter((s) => s.label !== null).length;
  const cases =
    m?.heldOut
      .filter((x) => (cell ? x.actual === cell[0] && x.predicted === cell[1] : x.actual !== x.predicted))
      .sort((a, b) => b.winner - a.winner) ?? [];
  return (
    <div className="subpage">
      <div className="page-title">
        <div>
          <h1>模型评估</h1>
          <p>
            按整条录音分组交叉验证，训练折单独拟合特征归一化参数。
            {c.tracks.some((t) => t.synthetic) && <span className="warning"> 含合成示例</span>}
          </p>
        </div>
        <button className="primary" disabled={!model} onClick={save}>
          <CloudDownload />
          导出模型
        </button>
      </div>
      {m && model ? (
        <>
          <div className="metrics">
            <div>
              <h4>
                <Goal />
                宏平均 F1
              </h4>
              <strong>{m.macroF1.toFixed(3)}</strong>
            </div>
            <div>
              <h4>
                <ChartNoAxesCombined />
                准确率
              </h4>
              <strong>{(100 * m.accuracy).toFixed(1)}%</strong>
            </div>
            <div>
              <h4>
                <Microscope />
                Brier 分数
              </h4>
              <strong>{m.brier.toFixed(3)}</strong>
            </div>
            <div>
              <h4>
                <AudioLines />
                已验证片段
              </h4>
              <strong>
                {m.count}
                <small> / {n}</small>
              </strong>
            </div>
          </div>
          <div className="eval-grid">
            <section className="panel">
              <div className="bar">
                <h3>
                  <Layers />
                  混淆矩阵
                </h3>
                <small>{m.folds} 折</small>
              </div>
              <div className="matrix-wrap">
                <table className="matrix">
                  <thead>
                    <tr>
                      <th>
                        实际 ↓<br />
                        预测 →
                      </th>
                      {model.classes.map((t) => (
                        <th key={t.id}>{t.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {m.confusion.map((row, i) => (
                      <tr key={i}>
                        <th>{model.classes[i].name}</th>
                        {row.map((v, j) => (
                          <td
                            className={cell?.[0] === i && cell[1] === j ? 'selected-cell' : ''}
                            style={{
                              background: v
                                ? `rgba(${i === j ? '161,129,249' : '251,128,117'},${0.16 + (0.65 * v) / (m.perClass[i].support || 1)})`
                                : undefined,
                            }}
                            key={j}
                            title={model.classes[i].name + ' → ' + model.classes[j].name + ' · ' + v}
                          >
                            <button
                              disabled={!v}
                              aria-label={
                                model.classes[i].name +
                                ' 预测为 ' +
                                model.classes[j].name +
                                ' ' +
                                v +
                                ' 段'
                              }
                              onClick={() => {
                                select([i, j]);
                                document.getElementById('cases')?.scrollIntoView({ block: 'nearest' });
                              }}
                            >
                              {v}
                            </button>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="panel">
              <div className="bar">
                <h3>
                  <ChartNoAxesCombined />
                  分类表现
                </h3>
              </div>
              <div className="matrix-wrap">
                <table className="scores">
                  <thead>
                    <tr>
                      <th>类别</th>
                      <th>精确率</th>
                      <th>召回率</th>
                      <th>F1</th>
                      <th>数量</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.perClass.map((x, i) => (
                      <tr key={i}>
                        <th>
                          <span className="row">
                            <TagIcon tag={model.classes[i]} />
                            {model.classes[i].name}
                          </span>
                        </th>
                        <td>{percent(x.precision)}</td>
                        <td>{percent(x.recall)}</td>
                        <td>{x.f1.toFixed(2)}</td>
                        <td>{x.support}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
          <section className="panel" id="cases">
            <div className="bar">
              <h3>
                <ScanSearch />
                {cell
                  ? model.classes[cell[0]].name + ' → ' + model.classes[cell[1]].name
                  : '错分复听'} · {cases.length}
              </h3>
              {cell && (
                <button className="link" onClick={() => select(null)}>
                  查看所有错分
                </button>
              )}
            </div>
            <p className="padded muted">
              点击矩阵里的数字筛选验证片段。这里显示留出整条录音时的预测，工作台会使用全部人工标签重新训练。
            </p>
            <div className="case-list">
              {cases.map((x) => {
                const s = c.clips.find((t) => t.id === x.id);
                if (!s) return null;
                const file = c.tracks.find((t) => t.id === s.track)!;
                return (
                  <button key={x.id} className="case" onClick={() => open(x.id)}>
                    <span className="row">
                      <Sleeve index={c.tracks.indexOf(file)} size={30} />
                      <b className="cut">{file.name}</b>
                    </span>
                    <code>{clock(s.start)}</code>
                    <span className="row">
                      <TagIcon tag={model.classes[x.actual]} />
                      {model.classes[x.actual].name}
                      <ArrowRight />
                      <TagIcon tag={model.classes[x.predicted]} />
                      {model.classes[x.predicted].name}
                    </span>
                    <code>{percent(x.winner)}</code>
                    <span className="row">
                      第 {x.fold} 折 <ChevronRight />
                    </span>
                  </button>
                );
              })}
              {!cases.length && <p className="padded">当前没有对应的验证片段。</p>}
            </div>
          </section>
          <div className="panel description">
            <h3>如何理解这次验证</h3>
            <p>
              训练折类别不足，跳过 {m.missing} 个片段。另有 {m.unsupported}{' '}
              个片段的真实类别在对应训练折缺失，按预测错误计入。Brier 分数越低，概率与实际结果越接近。
            </p>
            <p>
              模型使用 52
              维统计特征和三组随机傅里叶特征。导出时使用全部已标注片段重新拟合。相近来源的不同文件仍可能泄漏信息，模型分数未经概率校准。
            </p>
            {c.tracks.some((t) => t.synthetic) && (
              <p className="warning">含合成示例。此处指标只描述本项目，不能推断真实环境表现。</p>
            )}
          </div>
        </>
      ) : (
        <div className="panel">
          <Empty title="还需要更多已标注录音" icon={<Microscope />}>
            <p>训练需要两类标签。评估时至少有一折留出整条录音后，训练集仍要覆盖两类。</p>
          </Empty>
        </div>
      )}
    </div>
  );
}
