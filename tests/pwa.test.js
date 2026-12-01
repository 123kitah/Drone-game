import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
const list = (dir) => readdirSync(new URL(`../public/${dir}`, import.meta.url)).map((f) => `${dir}/${f}`);

test('the service worker caches every game file (so offline play never misses one)', () => {
  const sw = read('sw.js');
  for (const file of [...list('js'), ...list('css'), ...list('icons'), 'index.html', 'manifest.webmanifest']) {
    assert.ok(sw.includes(`'${file}'`), `sw.js is missing ${file}`);
  }
});

test('every icon in the manifest exists', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const icons = new Set(list('icons'));
  for (const icon of manifest.icons) assert.ok(icons.has(icon.src), icon.src);
});

test('the page works under a strict CSP: no inline scripts or styles', () => {
  const html = read('index.html');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), 'inline <script> found');
  assert.ok(!/\sstyle=/.test(html), 'inline style="" found');
  assert.ok(!/<style[\s>]/.test(html), 'inline <style> found');
  assert.ok(read('_headers').includes("script-src 'self'"));
});

test('game code never writes HTML strings (XSS-safe by construction)', () => {
  for (const file of list('js')) {
    const code = read(file);
    assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write|eval\(/.test(code), `${file} uses unsafe HTML/eval`);
  }
});
