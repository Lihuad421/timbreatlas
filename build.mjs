import { build } from 'esbuild';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const read = (path) => readFile(path, 'utf8');
await mkdir('dist', { recursive: true });
const files = (await readdir('test')).filter((s) => s.endsWith('.test.ts'));
await build({
  entryPoints: ['cli/classify.ts', ...files.map((f) => 'test/' + f)],
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  entryNames: '[name]',
  packages: 'external',
});
if (!process.argv.includes('--engine-only')) {
  const compile = async (entry, define = {}) =>
    (
      await build({
        entryPoints: [entry],
        platform: 'browser',
        target: 'es2022',
        format: 'iife',
        bundle: true,
        jsx: 'automatic',
        write: false,
        define: { 'process.env.NODE_ENV': '"production"', ...define },
        minify: true,
        legalComments: 'none',
        charset: 'utf8',
      })
    ).outputFiles[0].text;
  const worker = await compile('src/worker.ts');
  const script = await compile('src/app.tsx', { DSP_WORKER: JSON.stringify(worker) });
  const style = (
    await build({
      entryPoints: ['src/style.css'],
      minify: true,
      bundle: true,
      write: false,
      loader: { '.woff2': 'dataurl' },
      charset: 'utf8',
    })
  ).outputFiles[0].text;
  const deps = [
    'react',
    'react-dom',
    'scheduler',
    'lucide-react',
    '@fontsource-variable/manrope',
    '@fontsource-variable/jetbrains-mono',
  ];
  const notices = await Promise.all(
    deps.map(async (name) => name + '\n' + (await read(resolve('node_modules', name, 'LICENSE')))),
  );
  const legal = (await read('LICENSE')) + '\n\n' + notices.join('\n\n');
  const html = (await read('index.html'))
    .replace('/* CSS */', () => style)
    .replace('/* APP */', () => script.replace(/<\/script/gi, '<\\/script'))
    .replace('<!-- LICENSE -->', () => legal.replaceAll('&', '&amp;').replaceAll('<', '&lt;'));
  await writeFile('dist/index.html', html);
  console.log(
    'Offline studio → dist/index.html · ' + (Buffer.byteLength(html) / 1024).toFixed() + ' KiB',
  );
}
