import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
const list = (dir) => readdirSync(new URL(`../public/${dir}`, import.meta.url)).map((f) => `${dir}/${f}`);

test('the service worker caches every game file (so offline play never misses one)', () => {
  const sw = read('sw.js');
  for (const file of [...list('js'), ...list('css'), ...list('icons'), 'manifest.webmanifest']) {
    assert.ok(sw.includes(`'${file}'`), `sw.js is missing ${file}`);
  }
  // The page is cached as "./" - hosts redirect /index.html to /, and a cached
  // redirect cannot be used to open a page.
  assert.ok(sw.includes("const PAGE = './'"));
  assert.ok(!sw.includes("'index.html'"), 'sw.js must not cache index.html (it is a redirect on Cloudflare)');
});

test('the installed app starts at "./", never at a .html address', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, './');
  assert.ok(!manifest.scope.endsWith('.html'));
});

test('build: dist/ gets every file and a stamped service worker cache name', async () => {
  const { execFileSync } = await import('node:child_process');
  const root = new URL('..', import.meta.url);
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: root, env: { ...process.env, GITHUB_SHA: 'abc123def4567890' } });
  const built = readFileSync(new URL('../dist/sw.js', import.meta.url), 'utf8');
  assert.ok(built.includes('abc123def456'));
  assert.ok(!built.includes('__BUILD__'));
  for (const file of [...list('js'), 'index.html', 'manifest.webmanifest']) {
    assert.ok(readdirSync(new URL(`../dist/${file.split('/').slice(0, -1).join('/')}`, import.meta.url)).includes(file.split('/').pop()), file);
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
