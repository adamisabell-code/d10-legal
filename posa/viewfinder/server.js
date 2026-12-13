// Viewfinder by POSA, served by the portfolio server at /posa/viewfinder/.
//
// public/ is Viewfinder's production build, copied unchanged from the viewfinder repository
// (`npm run build` there, then copy dist/ here; see README.md). Only that folder is served.
// Viewfinder gets its own headers: the same strict policy as POSA plus `img-src blob:`, which the 3D
// models need to decode their textures. The rest of /posa keeps its own, stricter policy.
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.xml': 'application/xml; charset=utf-8', '.ico': 'image/x-icon',
};
const HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; upgrade-insecure-requests",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
};
const EVENT_MAX = 4096;

// Fingerprinted build output never changes; models, textures and skies keep their names between
// releases; pages always revalidate so a new release shows up on the next visit.
function cacheFor(rel) {
  if (/^assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css|woff2)$/.test(rel)) return 'public, max-age=31536000, immutable';
  if (/^assets\//.test(rel)) return 'public, max-age=604800, stale-while-revalidate=86400';
  if (rel.endsWith('.html')) return 'public, max-age=0, must-revalidate';
  return 'public, max-age=86400';
}

function send(res, status, body, extra = {}) {
  res.writeHead(status, { ...HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra });
  res.end(body);
}

function sendFile(req, res, file, rel, status = 200) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const type = TYPES[path.extname(file).toLowerCase()];
    if (!type) return send(res, 404, 'Not found');
    res.writeHead(status, { ...HEADERS, 'content-type': type, 'content-length': st.size, 'cache-control': status === 200 ? cacheFor(rel) : 'no-store' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

function notFound(req, res) {
  sendFile(req, res, path.join(PUBLIC_DIR, '404.html'), '404.html', 404);
}

function createViewfinder({ base = '/posa/viewfinder' } = {}) {
  const home = base + '/';

  // Returns true when the request belonged to Viewfinder (and has been answered).
  return function handle(req, res, pathname) {
    if (pathname !== base && !pathname.startsWith(home)) return false;
    const q = req.url.indexOf('?');
    const query = q >= 0 ? req.url.slice(q) : '';
    if (pathname === base) {
      // Relative asset paths need the trailing slash. Keep the query string (utm links).
      res.writeHead(301, { location: home + query, 'cache-control': 'public, max-age=3600' });
      res.end();
      return true;
    }
    let rel;
    try { rel = decodeURIComponent(pathname.slice(home.length)); } catch { send(res, 400, 'Bad request'); return true; }

    // Anonymous, privacy-first usage events (no cookies, no IDs). Accepted and discarded for now, so the
    // app never sees an error; storing them can be added here later.
    if (rel === 'api/event') {
      if (req.method !== 'POST') { send(res, 405, 'Method not allowed', { allow: 'POST' }); return true; }
      if (Number(req.headers['content-length'] || 0) > EVENT_MAX) { send(res, 413, ''); return true; }
      let size = 0;
      req.on('data', c => { size += c.length; if (size > EVENT_MAX) req.destroy(); });
      req.on('end', () => { if (!res.headersSent) { res.writeHead(204, { 'cache-control': 'no-store' }); res.end(); } });
      req.on('error', () => {});
      return true;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, 'Method not allowed', { allow: 'GET, HEAD' }); return true; }
    if (rel !== '' && rel.split('/').some((p, i, a) => (!p && i !== a.length - 1) || p.startsWith('.'))) { notFound(req, res); return true; }
    const target = path.resolve(PUBLIC_DIR, rel);
    if (target !== PUBLIC_DIR && !target.startsWith(PUBLIC_DIR + path.sep)) { notFound(req, res); return true; }

    fs.stat(target, (err, st) => {
      if (!err && st.isDirectory()) {
        if (rel !== '' && !rel.endsWith('/')) {
          res.writeHead(301, { location: pathname + '/' + query, 'cache-control': 'public, max-age=3600' });
          return res.end();
        }
        const index = path.join(target, 'index.html');
        return fs.stat(index, (e2, s2) => (e2 || !s2.isFile() ? notFound(req, res) : sendFile(req, res, index, path.posix.join(rel, 'index.html'))));
      }
      if (err || !st.isFile()) return notFound(req, res);
      sendFile(req, res, target, rel);
    });
    return true;
  };
}

module.exports = { createViewfinder };
