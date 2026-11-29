// Regression checks: private files stay unreachable, public site still works.
// Run with `npm test`.
const test = require('node:test');
const assert = require('node:assert');
const server = require('../server.js');

let base;
test.before(() => new Promise(resolve => server.listen(0, () => {
  base = `http://127.0.0.1:${server.address().port}`;
  resolve();
})));
test.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));

const get = (p, opts) => fetch(base + p, opts);

for (const p of ['/.git/HEAD', '/.git/config', '/server.js', '/package.json', '/README.md',
  '/asset-inventory.b64', '/.gitignore', '/test/static-access.test.js', '/assets/../server.js', '/%2e%2e/server.js',
  '/assets/%2e%2e/server.js', '/tour/.git/HEAD', '/privacy.md/']) {
  test(`blocks ${p}`, async () => {
    const res = await get(p);
    assert.strictEqual(res.status, 404, `${p} returned ${res.status}`);
  });
}

test('serves the homepage', async () => {
  const res = await get('/');
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /AI implementation for/);
});

test('serves the résumé as a PDF', async () => {
  const res = await get('/resume.pdf');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('content-type'), 'application/pdf');
  const body = Buffer.from(await res.arrayBuffer());
  assert.strictEqual(body.subarray(0, 5).toString(), '%PDF-');
});

test('serves every local image and video the homepage references', async () => {
  const html = await (await get('/')).text();
  const media = [...new Set([...html.matchAll(/(?:src|href)="(\/(?:assets|devereuxdemo)\/[^"]+)"/g)].map(m => m[1]))];
  assert.ok(media.length >= 15, `expected project media, found ${media.length}`);
  for (const p of media) {
    const res = await get(p, { method: 'HEAD' });
    assert.strictEqual(res.status, 200, `${p} returned ${res.status}`);
  }
});

test('supports byte ranges for project video', async () => {
  const res = await get('/assets/work/court-planner.mp4', { headers: { range: 'bytes=0-99' } });
  assert.strictEqual(res.status, 206);
});

for (const p of ['/tour/', '/toolbox', '/devereuxdemo', '/epoch-refresh.js', '/wattkins-media.js', '/privacy.md', '/terms.md', '/health']) {
  test(`serves ${p}`, async () => {
    assert.strictEqual((await get(p)).status, 200);
  });
}

test('keeps the Ask Adam API route', async () => {
  const res = await get('/api/ask-adam', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'hi' })
  });
  // 503 without ANTHROPIC_API_KEY, 200 with it; never a static-file 404.
  assert.notStrictEqual(res.status, 404);
  assert.match(res.headers.get('content-type'), /application\/json/);
});

test('rejects malformed URLs without crashing', async () => {
  assert.strictEqual((await get('/%zz')).status, 400);
  assert.strictEqual((await get('/')).status, 200);
});
