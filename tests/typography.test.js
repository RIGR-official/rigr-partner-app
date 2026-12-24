import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

test('self-hosted WOFF2 fonts match their versioned filenames and only Inter is preloaded', async () => {
  const fonts = JSON.parse(await readFile(new URL('../public/fonts/sources.json', import.meta.url), 'utf8'));
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.deepEqual(fonts.map(font => font.family), ['Inter', 'Noto Sans Devanagari']);
  for (const font of fonts) {
    const bytes = await readFile(new URL('../public/fonts/' + font.file, import.meta.url));
    assert.equal(bytes.subarray(0, 4).toString(), 'wOF2');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), font.sha256);
    assert.ok(font.file.includes(font.sha256.slice(0, 8)));
    assert.ok(css.includes('/fonts/' + font.file));
  }
  assert.equal((html.match(/as="font"/g) || []).length, 1);
  assert.ok(html.includes('/fonts/' + fonts[0].file));
  assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic|user-scalable=no|maximum-scale=1/);
  assert.match(css, /font-display: swap/);
  assert.match(css, /font-weight: 400 700/);
  assert.match(fonts[0].unicodeRange, /20b9/i); // ₹ must not trigger the Hindi download.
  assert.match(fonts[1].unicodeRange, /0900-097F/i);
});

test('production fonts bypass the SPA rewrite and have immutable caching without weakening CSP', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(config.rewrites[0].source.includes('fonts/'));
  const headers = config.headers.find(rule => rule.source === '/fonts/(.*)').headers;
  assert.ok(headers.some(header => header.key === 'Cache-Control' && header.value.includes('immutable')));
  const csp = config.headers.flatMap(rule => rule.headers).find(header => header.key === 'Content-Security-Policy').value;
  assert.ok(csp.includes("font-src 'self'"));
  assert.ok(!csp.includes('fonts.googleapis'));
});

test('service worker caches same-origin fonts but leaves APIs and external requests alone', async () => {
  const listeners = {};
  const stored = new Map();
  let fetches = 0;
  const context = {
    self: { location: { origin: 'https://rigr.test' }, addEventListener: (type, fn) => { listeners[type] = fn; } },
    URL, Response,
    caches: { open: async () => ({ match: async req => stored.get(req.url), put: async (req, res) => { stored.set(req.url, res); } }) },
    fetch: async () => { fetches++; return new Response('font-bytes', { headers: { 'content-type': 'font/woff2' } }); },
  };
  vm.runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), context);
  const request = { method: 'GET', url: 'https://rigr.test/fonts/inter-version.woff2' };
  for (let i = 0; i < 2; i++) {
    let response;
    listeners.fetch({ request, respondWith: promise => { response = promise; } });
    assert.equal((await response).status, 200);
  }
  assert.equal(fetches, 1);
  for (const url of ['https://rigr.test/api/private', 'https://external.test/font.woff2']) {
    listeners.fetch({ request: { method: 'GET', url }, respondWith: () => assert.fail('Private/external request must not be cached') });
  }
});
