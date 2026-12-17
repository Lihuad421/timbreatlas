# TimbreAtlas · 音色图谱

**A local-first acoustic annotation studio, with an exportable classifier.** Explore a recording in time and frequency, listen to its closest acoustic matches, and spend your next label on a clip the model struggles with.

[![Browser and engine](https://github.com/Lihuad421/timbreatlas/actions/workflows/verify.yml/badge.svg)](https://github.com/Lihuad421/timbreatlas/actions/workflows/verify.yml)
[![MIT](https://img.shields.io/badge/license-MIT-b399ff)](LICENSE)

![TimbreAtlas 片段工作台](docs/studio.svg)

一台录音机留下两百个短片段。如果把相邻的声音随机拆给训练集和验证集，分类器可能只认出同一段底噪。TimbreAtlas 把**整条录音**作为验证分组。点击混淆矩阵中的一个格子，能回到对应的时间点，听听究竟是边界错了、标签错了，还是模型被背景声误导了。

## 试用

需要 Node.js 22.14+ 与 npm。

```sh
npm ci
npm test
```

双击 `dist/index.html`。字体、图标和 Worker 都在这一个文件中。也可以从 [Actions](https://github.com/Lihuad421/timbreatlas/actions/workflows/verify.yml) 最近一次成功运行下载 `timbreatlas-offline` 构建产物。运行工作台不需要服务端、账号或模型密钥。

1. 打开「雾港声音档案」。先听第二个片段，点一个标签或按数字键。试试拖动边界、切分与撤销。
2. 切换「相似片段」，从其他时间点找音色变化相似的声音。切换「声音地图」，点选一个孤立点查看分类器得分。
3. 「智能复核」按预测熵、模型分歧、与已选样本的距离排队。先试听再标注，或者跳过。每次改动都会在后台重算。
4. 到「模型评估」点一个非对角格，选择一条错分记录回听。留出录音时的模型和工作台使用的全量模型会有不同判断。
5. 从「本机项目」新建空白项目，导入自己的 PCM WAV。关闭页面前在「导出中心」保存完整备份。

内置 **16 条合成录音、112 个片段、5 类声音**。后半组叠加风声、发动机和铃声。默认 61 个人工标签由合成器预置，用来演示分组交叉验证和错分分析。它们不能代表真实世界的识别精度。

## 训练一次，带走模型

在「导出中心」导出分类模型，使用同一个特征实现对新的 WAV 做批量推理。模型仅包含类别、标准化统计量、投影种子与权重。类别名称可能包含敏感信息。

```sh
node dist/classify.mjs model.json morning.wav evening.wav > detections.jsonl
```

每个输入文件输出一行 JSON。`events` 给出秒级起止、模型首选标签、各类得分和归一化熵。首个错误会停止运行并返回 2，之前文件的行可能已经写出。CLI 支持 8/16/24/32 位 PCM 和 32 位浮点 RIFF WAV。浏览器还可使用系统支持的压缩音频解码器。

## 数据与执行路径

```mermaid
flowchart LR
    A["WAV / Web Audio"] --> B["16 kHz mono"]
    B --> C["STFT · log Mel"]
    C --> D["52 维片段特征"]
    C --> E["短序列 DTW"]
    D --> F["无监督邻域投影"]
    D --> G["3 个分类器"]
    G --> H["复核队列"]
    G --> I["按录音留出验证"]
    H --> J["人工裁剪与标注"]
    I --> J
    J --> K["IndexedDB"]
    J --> D
```

| 层 | 可检查的设计 |
| --- | --- |
| [信号处理](src/audio.ts) · [时频分析](src/spectrum.ts) | 多声道混合、带窗 sinc 重采样、512 点 FFT、256 采样步长与 48 个 Mel 滤波器。14 个倒谱系数各取均值、标准差与平均绝对差分，另 5 个帧级指标各取均值与标准差。 |
| [声音检索](src/engine.ts) | 在倒谱序列上使用动态时间规整，排除查询本身。最大 28 帧的时间摘要使每次匹配的运算量有界。 |
| [发现与复核](src/discovery.ts) | 以两个协方差方向初始化二维图，再按近邻秩吸引与负样本排斥迭代。轻微的屏幕避让只影响点选位置，投影坐标不参与训练。 |
| [模型](src/model.ts) | 三种带宽的随机傅里叶特征与标准化线性特征拼接，使用类频率加权的随机梯度下降。概率平均后计算预测熵和分歧。每个验证折重新拟合全部预处理统计量。 |
| [状态](src/session.ts) · [存储](src/storage.ts) | 版本匹配、元数据和新增 PCM 共同提交。旧窗口发生冲突时停止自动写入，保留导出机会。撤销历史最多 30 步、96 MiB 不重复采样数据。 |
| [传输](src/codec.ts) | 完整项目备份使用小端 float32，导入时验证采样值、片段边界、标签引用及重复音轨。另支持 CSV、Audacity 标签轨、独立 WAV 和验证报告。 |

**复核分数**　按照 0.47 倍归一化熵、0.16 倍放大的模型分歧、0.37 倍距离新颖度相加。最近两次候选出现过的音轨减 0.12。每次选一个点后更新其余点到已选集合的最近距离。无标签时从差异优先开始。系数是可替换的启发式设定，模型得分未经概率校准。

**验证边界**　同一文件的片段不跨折。若某折训练集少于两类，该折计入跳过数量。若训练集有两类以上却缺少测试标签，实际错误照常计入。来源相同的不同录音仍可能相关。相似检索、地图和分类分别采用不同距离。

## 本地数据与限制

- 每项目 48 条录音、600 秒、640 个片段、12 个标签。单条 80 毫秒至 180 秒，输入文件每个最多 48 MiB。片段按半开区间存储，最短 80 毫秒，允许间隙。单事件单标签，混合事件应选择目标声或重新裁剪。
- 浏览器存储由当前来源管理。移动 HTML 文件、使用隐私窗口或清理站点数据可能影响访问。先导出 `.ta.json`，恢复时创建独立副本。备份含全部音频，未经加密。
- 应用不向网络发送录音。只导入有权处理的文件。大文件在解码阶段的内存占用可能高于磁盘体积。
- 当前分类器适合少量示例的交互式探索。对跨设备、复杂重叠声音和未见类别需要额外验证。没有开放集识别保证。

## 开发

```sh
npm run check
npm run build
node --test dist/*.test.mjs
```

测试包括直接 DFT 与 FFT 的数值对照、抗混叠、损坏的 WAV、分段覆盖、数据库并发冲突、跨折隔离、模型序列化与独立进程推理。提交新的特征时请同时更新 `FEATURE_VERSION` 和兼容性测试，避免旧模型被误读。

工程由 AI 辅助实现，合成录音、界面插画及业务逻辑在此项目中生成。信号处理参考 [Web Audio API](https://www.w3.org/TR/webaudio/)，随机投影参考 [Rahimi & Recht, Random Features for Large-Scale Kernel Machines](https://papers.nips.cc/paper/2007/hash/013a006f03dbc5392effeb8f18fda755-Abstract.html)。界面使用 [React](https://react.dev/)、[Lucide](https://lucide.dev/guide/react)、Manrope 和 JetBrains Mono。构建会将运行时依赖的许可文本写入「快捷键与帮助」。

[MIT License](LICENSE)
