// POSA at /posa: pages, assets, signup validation and storage, and private-file blocking.
// Storage is checked against a small in-memory stand-in for Supabase's RPC endpoint.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

const SECRET = 'sb_secret_test';
const db = new Map();
let failNext = false;
const supa = http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    if (req.headers.apikey !== SECRET) { res.writeHead(401); return res.end('{}'); }
    if (failNext) { failNext = false; res.writeHead(500); return res.end('{}'); }
    if (req.url === '/rest/v1/rpc/posa_health') { res.writeHead(200); return res.end('true'); }
    const a = JSON.parse(raw);
    if (req.url !== '/rest/v1/rpc/posa_subscribe') { res.writeHead(404); return res.end('{}'); }
    const old = db.get(a.p_email) || { interests: [] };
    db.set(a.p_email, { ...a, interests: [...new Set([...old.interests, ...a.p_interests])].sort() });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('"ok"');
  });
});

let base, server;
test.before(async () => {
  await new Promise(r => supa.listen(0, r));
  process.env.POSA_SUPABASE_URL = `http://127.0.0.1:${supa.address().port}`;
  process.env.POSA_SUPABASE_SECRET_KEY = SECRET;
  server = require('../server.js');
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await new Promise(r => { server.close(r); server.closeAllConnections(); });
  await new Promise(r => { supa.close(r); supa.closeAllConnections(); });
});

const get = (p, opts) => fetch(base + p, { redirect: 'manual', ...opts });
const old = () => String(Date.now() - 5000);
function post(fields, { json = true, headers = {} } = {}) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const x of [].concat(v)) body.append(k, x);
  return get('/posa/api/subscribe', {
    method: 'POST', body: body.toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, ...(json ? { accept: 'application/json' } : {}), ...headers },
  });
}

test('/posa redirects to /posa/ (keeping the query string)', async () => {
  let res = await get('/posa');
  assert.strictEqual(res.status, 301);
  assert.strictEqual(res.headers.get('location'), '/posa/');
  res = await get('/posa?utm_source=ig');
  assert.strictEqual(res.headers.get('location'), '/posa/?utm_source=ig');
});

test('/posa/ serves the POSA page with its own security headers, not the portfolio', async () => {
  for (const p of ['/posa/', '/posa/index.html']) {
    const res = await get(p);
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
    const html = await res.text();
    assert.match(html, /Be part of the beginning/);
    assert.doesNotMatch(html, /AI implementation for|epoch-refresh|wattkins-media/);
  }
});

test('every asset the POSA page and stylesheet reference loads under /posa/', async () => {
  const html = await (await get('/posa/')).text();
  const refs = new Set();
  for (const m of html.matchAll(/\s(?:src|href)="([^"#:]+)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/srcset="([^"]+)"/g)) for (const part of m[1].split(',')) refs.add(part.trim().split(/\s+/)[0]);
  for (const r of refs) assert.ok(!r.startsWith('/'), `root-absolute path would escape /posa: ${r}`);
  const cssHref = html.match(/<link rel="stylesheet" href="([^"]+)"/)[1];
  const css = await (await get('/posa/' + cssHref)).text();
  for (const m of css.matchAll(/url\("([^"]+)"\)/g)) refs.add('assets/' + m[1]);
  assert.ok(refs.size >= 30, `expected many assets, found ${refs.size}`);
  for (const r of refs) {
    const res = await get('/posa/' + r, { method: 'HEAD' });
    assert.strictEqual(res.status, 200, `/posa/${r} returned ${res.status}`);
    assert.notStrictEqual(res.headers.get('content-type'), 'application/octet-stream', r);
  }
});

for (const p of ['/posa/server.js', '/posa/scripts/admin.js', '/posa/supabase/schema.sql', '/posa/README.md',
  '/posa/%2e%2e/server.js', '/posa/..%2fserver.js', '/posa/assets/../../server.js', '/posa/.env', '/posa/nope.html',
  '/posa/public/index.html', '/posa/assets/']) {
  test(`POSA blocks ${p}`, async () => {
    assert.strictEqual((await get(p)).status, 404, p);
  });
}

test('signup saves email and several interests', async () => {
  const res = await post({ email: ' Test.Person@Example.com ', interests: ['portraits', 'events', 'bogus'], t: old(), website: '' });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(await res.json(), { ok: true });
  const row = db.get('test.person@example.com');
  assert.deepStrictEqual(row.interests, ['events', 'portraits']);
  assert.match(row.p_consent, /POSA updates/);
  assert.ok(row.p_ip_hash && !row.p_ip_hash.includes('127.0.0.1'));
});

test('rate-limit key uses Cloudflare\'s visitor address and ignores forgeable headers', async () => {
  const hashOf = async (email, headers) => { await post({ email, t: old() }, { headers }); return db.get(email).p_ip_hash; };
  const a = await hashOf('ip1@example.com', { 'cf-connecting-ip': '203.0.113.7', 'true-client-ip': '1.1.1.1' });
  const b = await hashOf('ip2@example.com', { 'cf-connecting-ip': '203.0.113.7', 'true-client-ip': '2.2.2.2', 'x-forwarded-for': '9.9.9.9' });
  const c = await hashOf('ip3@example.com', { 'cf-connecting-ip': '198.51.100.4' });
  const d = await hashOf('ip4@example.com', { 'cf-connecting-ip': 'not-an-ip', 'true-client-ip': '3.3.3.3' });
  const e = await hashOf('ip5@example.com', { 'true-client-ip': '4.4.4.4' });
  assert.strictEqual(a, b);
  assert.notStrictEqual(a, c);
  assert.strictEqual(d, e); // both fall back to the connection address
});

test('email alone is enough; duplicates merge into one record', async () => {
  assert.strictEqual((await post({ email: 'solo@example.com', t: old() })).status, 200);
  const res = await post({ email: 'SOLO@example.com', interests: 'magazine', t: old() });
  assert.strictEqual(res.status, 200);
  assert.strictEqual([...db.keys()].filter(k => k === 'solo@example.com').length, 1);
  assert.deepStrictEqual(db.get('solo@example.com').interests, ['magazine']);
});

for (const email of ['', 'nope', 'a@b', 'a@b.c', 'two@@example.com', 'x'.repeat(65) + '@example.com', 'sp ace@example.com']) {
  test(`rejects invalid email ${JSON.stringify(email).slice(0, 30)}`, async () => {
    const before = db.size;
    const res = await post({ email, t: old() });
    assert.strictEqual(res.status, 422);
    const body = await res.json();
    assert.strictEqual(body.ok, false);
    assert.strictEqual(body.field, 'email');
    assert.strictEqual(db.size, before);
  });
}

test('honeypot and instant submissions are refused, never shown as success', async () => {
  let res = await post({ email: 'bot1@example.com', website: 'http://spam', t: old() });
  assert.strictEqual(res.status, 400);
  assert.strictEqual((await res.json()).ok, false);
  res = await post({ email: 'bot2@example.com', t: String(Date.now()) });
  assert.strictEqual(res.status, 400);
  assert.ok(!db.has('bot1@example.com') && !db.has('bot2@example.com'));
});

test('cross-site posts are refused', async () => {
  const res = await post({ email: 'x@example.com', t: old() }, { headers: { origin: 'https://evil.example' } });
  assert.strictEqual(res.status, 403);
  assert.ok(!db.has('x@example.com'));
});

test('oversized and wrong-type requests are refused', async () => {
  let res = await post({ email: 'big@example.com', pad: 'x'.repeat(5000), t: old() });
  assert.strictEqual(res.status, 413);
  res = await get('/posa/api/subscribe', { method: 'POST', body: 'email=a@example.com', headers: { 'content-type': 'text/plain', origin: base, accept: 'application/json' } });
  assert.strictEqual(res.status, 415);
  assert.strictEqual((await get('/posa/api/subscribe')).status, 405);
});

test('a storage failure is reported as an error, never as success', async () => {
  failNext = true;
  const res = await post({ email: 'fail@example.com', t: old() });
  assert.strictEqual(res.status, 502);
  const body = await res.json();
  assert.strictEqual(body.ok, false);
  assert.match(body.message, /try again/);
});

test('no-JavaScript form posts redirect back to the right message', async () => {
  let res = await post({ email: 'nojs@example.com', t: old() }, { json: false });
  assert.strictEqual(res.status, 303);
  assert.strictEqual(res.headers.get('location'), '/posa/#joined');
  res = await post({ email: 'broken', t: old() }, { json: false });
  assert.strictEqual(res.headers.get('location'), '/posa/#join-error');
});

test('the portfolio homepage is unchanged by POSA', async () => {
  const res = await get('/');
  assert.strictEqual(res.status, 200);
  assert.match(await res.text(), /AI implementation for/);
  assert.strictEqual((await get('/posafoo')).status, 404);
});

test('POSA stylesheet and script names carry a hash of their content and are cached immutably', async () => {
  const crypto = require('crypto');
  const html = await (await get('/posa/')).text();
  for (const re of [/href="assets\/(site\.([0-9a-f]{10})\.css)"/, /src="assets\/(site\.([0-9a-f]{10})\.js)"/]) {
    const m = html.match(re);
    assert.ok(m, `index.html must reference a hashed asset matching ${re} (run node posa/scripts/hash-assets.js)`);
    const res = await get('/posa/assets/' + m[1]);
    assert.strictEqual(res.status, 200);
    const body = Buffer.from(await res.arrayBuffer());
    const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 10);
    assert.strictEqual(hash, m[2], `${m[1]} content changed without renaming; run node posa/scripts/hash-assets.js`);
    assert.match(res.headers.get('cache-control'), /immutable/);
  }
  assert.strictEqual((await get('/posa/')).headers.get('cache-control'), 'no-cache');
  assert.strictEqual((await get('/posa/assets/site.css')).status, 404);
});

test('signups from Viewfinder are stored with their own source; other sources are ignored', async () => {
  let res = await post({ email: 'vf@example.com', interests: 'newsletter', t: old(), source: 'viewfinder', placement: 'landing' });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(db.get('vf@example.com').p_source, 'adamisabell.com/posa/viewfinder');
  res = await post({ email: 'other@example.com', t: old(), source: 'evil.example' });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(db.get('other@example.com').p_source, 'adamisabell.com/posa');
});
