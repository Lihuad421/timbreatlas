import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('production HTML carries its worker, fonts, licensed icons, and no online fetch path', () => {
  const html = readFileSync('dist/index.html', 'utf8');
  assert.match(html, /default-src 'none'/);
  assert.match(html, /worker-src blob:/);
  assert.match(html, /data:font\/woff2;base64/);
  assert.match(html, /Lucide Icons/);
  assert.match(html, /SIL OPEN FONT LICENSE/i);
  assert.match(html, /new Worker\(/);
  assert.doesNotMatch(html, /<(?:script|link|img)[^>]*\b(?:src|href)=["']https?:\/\//i);
  assert.equal(html.includes('/* APP */'), false);
});
