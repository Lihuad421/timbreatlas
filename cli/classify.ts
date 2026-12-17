import { readFileSync, statSync } from 'node:fs';
import { decodeWave } from '../src/audio';
import { RATE } from '../src/domain';
import { predictor, readModel } from '../src/model';
import { analyze, describe, segments } from '../src/spectrum';

function main(args: string[]) {
  if (args.length < 2) throw Error('Usage: node dist/classify.mjs model.json input.wav [other.wav …]');
  const [path, ...files] = args;
  if (statSync(path).size > 1024 * 1024) throw Error('模型文件过大');
  const model = readModel(JSON.parse(readFileSync(path, 'utf8')));
  const run = predictor(model);
  for (const file of files) {
    if (statSync(file).size > 48 * 1024 * 1024) throw Error('WAV 不能超过 48 MiB');
    const pcm = decodeWave(readFileSync(file));
    const audio = analyze(pcm);
    const events = segments(audio, pcm.length).map((r) => {
      const out = run(describe(audio, r));
      return {
        start: r.start / RATE,
        end: r.end / RATE,
        label: model.classes.find((t) => t.id === out.label)?.name,
        scores: model.classes.map((c, i) => ({ id: c.id, name: c.name, p: out.p[i] })),
        entropy: out.entropy,
      };
    });
    console.log(JSON.stringify({ file, events }));
  }
}
try {
  main(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof Error ? e.message : 'Classification failed');
  process.exitCode = 2;
}
