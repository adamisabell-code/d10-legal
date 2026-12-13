// Viewfinder by POSA at /posa/viewfinder: pages, every built asset, headers, caching, events, and
// that POSA and the portfolio are unaffected.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

let base, server;
test.before(async () => {
  server = require('../server.js');
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { await new Promise(r => { server.close(r); server.closeAllConnections(); }); });
const get = (p, opts) => fetch(base + p, { redirect: 'manual', ...opts });
const PUB = path.join(__dirname, '..', 'posa', 'viewfinder', 'public');

test('/posa/viewfinder redirects to the trailing slash, keeping utm parameters', async () => {
  let res = await get('/posa/viewfinder');
  assert.strictEqual(res.status, 301);
  assert.strictEqual(res.headers.get('location'), '/posa/viewfinder/');
  res = await get('/posa/viewfinder?utm_source=instagram');
  assert.strictEqual(res.headers.get('location'), '/posa/viewfinder/?utm_source=instagram');
  res = await get('/posa/viewfinder/learn');
  assert.strictEqual(res.status, 301);
  assert.strictEqual(res.headers.get('location'), '/posa/viewfinder/learn/');
});

test('pages load with Viewfinder headers and always revalidate', async () => {
  for (const p of ['/posa/viewfinder/', '/posa/viewfinder/learn/', '/posa/viewfinder/lessons/', '/posa/viewfinder/credits/']) {
    const res = await get(p);
    assert.strictEqual(res.status, 200, p);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('content-security-policy'), /img-src 'self' data: blob:/);
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('cache-control'), /max-age=0, must-revalidate/);
  }
});

test('every file in the build is served with a type, and hashed bundles are immutable', async () => {
  const files = [];
  const walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? walk(p) : files.push(path.relative(PUB, p).split(path.sep).join('/')); } };
  walk(PUB);
  assert.ok(files.length > 50);
  for (const rel of files) {
    const res = await get('/posa/viewfinder/' + rel, { method: 'HEAD' });
    const want = rel === '404.html' ? 200 : 200;
    assert.strictEqual(res.status, want, rel);
    assert.ok(res.headers.get('content-type'), rel);
  }
  const html = fs.readFileSync(path.join(PUB, 'learn', 'index.html'), 'utf8');
  const js = html.match(/assets\/learn-[A-Za-z0-9_-]{8}\.js/)[0];
  const res = await get('/posa/viewfinder/' + js, { method: 'HEAD' });
  assert.match(res.headers.get('cache-control'), /immutable/);
});

test('every asset a page references resolves under /posa/viewfinder/', async () => {
  for (const page of ['', 'learn/']) {
    const html = await (await get('/posa/viewfinder/' + page)).text();
    const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map(m => m[1]).filter(r => !/^(https?:|mailto:|data:)/.test(r));
    for (const r of refs) {
      assert.ok(!r.startsWith('/'), `root-absolute path would escape /posa/viewfinder: ${r}`);
      const url = new URL(r, `${base}/posa/viewfinder/${page}`);
      const res = await get(url.pathname, { method: 'HEAD' });
      assert.ok([200, 301].includes(res.status), `${url.pathname} returned ${res.status}`);
    }
  }
});

test('unknown paths get Viewfinder\'s 404 page; private paths are never served', async () => {
  let res = await get('/posa/viewfinder/nope');
  assert.strictEqual(res.status, 404);
  assert.match(res.headers.get('content-type'), /text\/html/);
  for (const p of ['/posa/viewfinder/../server.js', '/posa/viewfinder/%2e%2e/server.js', '/posa/viewfinder/.git/config', '/posa/viewfinder/..%2fserver.js', '/posa/viewfinder/server.js']) {
    res = await get(p);
    assert.strictEqual(res.status, 404, p);
    const body = await res.text();
    assert.ok(!body.includes('createViewfinder'), p);
  }
});

test('the anonymous events endpoint accepts small POSTs and nothing else', async () => {
  let res = await get('/posa/viewfinder/api/event', { method: 'POST', body: JSON.stringify({ v: 1, n: 'app_open' }), headers: { 'content-type': 'application/json' } });
  assert.strictEqual(res.status, 204);
  res = await get('/posa/viewfinder/api/event');
  assert.strictEqual(res.status, 405);
  res = await get('/posa/viewfinder/api/event', { method: 'POST', body: 'x'.repeat(5000) });
  assert.strictEqual(res.status, 413);
});

test('POSA and the portfolio are unchanged', async () => {
  let res = await get('/posa/');
  assert.strictEqual(res.status, 200);
  assert.ok(!/blob:/.test(res.headers.get('content-security-policy')), 'POSA keeps its own CSP');
  res = await get('/');
  assert.strictEqual(res.status, 200);
  res = await get('/posa/viewfinderx');
  assert.strictEqual(res.status, 404);
});
