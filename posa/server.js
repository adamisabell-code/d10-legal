// POSA — served by the portfolio server under /posa, but self-contained:
// its own files (posa/public), headers, signup API and storage (Supabase).
// The portfolio's server.js only hands requests for /posa and /posa/* to handle().
// To move POSA to its own domain later, mount this with base '' (see posa/README.md).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');

const PUBLIC_DIR = path.join(__dirname, 'public');
const ALLOWED_EXT = new Set(['.html', '.css', '.js', '.svg', '.png', '.jpg', '.ico', '.webp', '.avif', '.woff2', '.webmanifest']);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.avif': 'image/avif', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'x-frame-options': 'DENY',
};

// Interest registration only: not a booking, reservation or paid subscription.
const INTERESTS = new Set(['portraits', 'magazine', 'studio', 'events', 'newsletter']);
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
const CONSENT = 'POSA updates and early-access invitations by email; interests are non-binding (v2, 2026-12)';
const MAX_BODY = 4096;
const MIN_FILL_MS = 1500;
const MAX_PER_HOUR = 6;

function cacheFor(ext, rel) {
  if (ext === '.html' || ext === '.webmanifest') return 'no-cache';
  // site.<hash>.css / site.<hash>.js change name whenever their content changes, so they can be cached for good.
  if (/\.[0-9a-f]{10}\.(css|js)$/.test(rel)) return 'public, max-age=31536000, immutable';
  if (ext === '.css' || ext === '.js') return 'no-cache';
  return 'public, max-age=604800';
}

function sendText(res, status, body, extra = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra });
  res.end(body);
}

function createPosa({ base = '/posa', env = process.env, fetchImpl = globalThis.fetch, heartbeatMs = 60 * 60 * 1000 } = {}) {
  const home = base + '/';

  function serveStatic(req, res, rel) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed', { allow: 'GET, HEAD' });
    if (rel === '') rel = 'index.html';
    const parts = rel.split('/');
    if (parts.some(p => !p || p.startsWith('.'))) return sendText(res, 404, 'Not found');
    const ext = path.extname(rel).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) return sendText(res, 404, 'Not found');
    const file = path.resolve(PUBLIC_DIR, rel);
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return sendText(res, 404, 'Not found');
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return sendText(res, 404, 'Not found');
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': TYPES[ext], 'content-length': st.size, 'cache-control': cacheFor(ext, rel) });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      req.on('data', c => {
        size += c.length;
        if (size > MAX_BODY) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  // Render sits behind Cloudflare, which overwrites CF-Connecting-IP with the real visitor address,
  // so visitors cannot forge it. True-Client-IP, which a visitor can set, is never used. Only if that
  // header is missing (a host without Cloudflare) does it fall back to the first X-Forwarded-For
  // address, so visitors are not all lumped into the proxy's single address. Set
  // POSA_CLIENT_IP_HEADER to another proxy's header, or to "none" to use the connection address.
  function clientIp(req) {
    const name = (env.POSA_CLIENT_IP_HEADER || 'cf-connecting-ip').toLowerCase();
    if (name !== 'none') {
      const v = String(req.headers[name] || '').trim();
      if (net.isIP(v)) return v;
      const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (net.isIP(fwd)) return fwd;
    }
    return req.socket.remoteAddress || 'unknown';
  }

  function rpc(fn, args) {
    const url = (env.POSA_SUPABASE_URL || '').replace(/\/+$/, '');
    const key = env.POSA_SUPABASE_SECRET_KEY || '';
    if (!url || !key) return null;
    const headers = { 'content-type': 'application/json', apikey: key };
    if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`; // legacy service_role JWT
    return fetchImpl(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, signal: AbortSignal.timeout(8000), body: JSON.stringify(args) });
  }

  // Hourly heartbeat (and one at startup): purges expired rate-limit rows during quiet periods and
  // keeps a free Supabase project from pausing.
  function heartbeat() {
    const p = rpc('posa_health', {});
    if (p) p.then(r => { if (!r.ok) console.error('posa heartbeat:', r.status); }).catch(e => console.error('posa heartbeat:', e.message));
  }
  if (heartbeatMs > 0) {
    setTimeout(heartbeat, 5000).unref();
    setInterval(heartbeat, heartbeatMs).unref();
  }

  async function saveSubscriber({ email, interests, ipHash, source }) {
    const pending = rpc('posa_subscribe', {
      p_email: email, p_interests: interests, p_source: source || env.POSA_SIGNUP_SOURCE || 'adamisabell.com/posa',
      p_consent: CONSENT, p_ip_hash: ipHash, p_max_per_hour: MAX_PER_HOUR,
    });
    if (!pending) return 'unconfigured';
    const r = await pending;
    if (!r.ok) throw new Error(`supabase ${r.status}`);
    const result = await r.json();
    if (result !== 'ok' && result !== 'rate_limited') throw new Error('unexpected supabase reply');
    return result;
  }

  async function subscribe(req, res) {
    const wantsJson = String(req.headers.accept || '').includes('application/json');
    const reply = (status, body) => {
      if (wantsJson) {
        res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(JSON.stringify(body));
      }
      res.writeHead(303, { ...SECURITY_HEADERS, location: home + (body.ok ? '#joined' : '#join-error'), 'cache-control': 'no-store' });
      return res.end();
    };
    const fail = (status, message, field) => reply(status, { ok: false, message, ...(field ? { field } : {}) });

    // Same-origin only (browsers send Origin on POST).
    const origin = req.headers.origin;
    if (origin) {
      let host = null;
      try { host = new URL(origin).host; } catch {}
      if (host !== req.headers.host) return fail(403, 'Request not allowed.');
    }
    if (Number(req.headers['content-length'] || 0) > MAX_BODY) return fail(413, 'Request too large.');
    const type = String(req.headers['content-type'] || '');

    let fields;
    try {
      const raw = await readBody(req);
      if (type.includes('application/json')) {
        const j = JSON.parse(raw || '{}');
        fields = { email: j.email, website: j.website, t: j.t, interests: Array.isArray(j.interests) ? j.interests : [], source: j.source };
      } else if (type.includes('application/x-www-form-urlencoded')) {
        const f = new URLSearchParams(raw);
        fields = { email: f.get('email'), website: f.get('website'), t: f.get('t'), interests: f.getAll('interests'), source: f.get('source') };
      } else {
        return fail(415, 'Unsupported request.');
      }
    } catch (e) {
      if (e && e.status === 413) return fail(413, 'Request too large.');
      return fail(400, 'We couldn’t read that submission. Please try again.');
    }

    // Spam traps. Nothing is saved, and the form never claims success for these.
    if (typeof fields.website === 'string' && fields.website.trim() !== '') return fail(400, 'That didn’t go through. Please try again.');
    const t = Number(fields.t);
    if (fields.t && Number.isFinite(t) && t > 0 && Date.now() - t < MIN_FILL_MS) return fail(400, 'That was quick. Please try again.');

    const email = typeof fields.email === 'string' ? fields.email.trim().toLowerCase() : '';
    if (!email) return fail(422, 'Please enter your email address.', 'email');
    if (email.length > 254 || !EMAIL.test(email) || email.split('@')[0].length > 64) {
      return fail(422, 'That doesn’t look like a complete email address.', 'email');
    }
    const interests = [...new Set((fields.interests || []).map(String).filter(v => INTERESTS.has(v)))].sort();
    const ipHash = crypto.createHash('sha256').update(`${env.POSA_IP_SALT || 'posa-dev-salt'}:${clientIp(req)}`).digest('hex');

    let result;
    try {
      // Signups from Viewfinder are recorded with their own source; any other value is ignored.
      const source = fields.source === 'viewfinder' ? 'adamisabell.com/posa/viewfinder' : undefined;
      result = await saveSubscriber({ email, interests, ipHash, source });
    } catch (err) {
      console.error('posa subscribe failed:', err && err.message);
      return fail(502, 'Something went wrong on our side. Please try again in a moment.');
    }
    if (result === 'unconfigured') return fail(503, 'Signup is temporarily unavailable. Please try again later.');
    if (result === 'rate_limited') return fail(429, 'Too many attempts. Please try again a little later.');
    // Same answer for new and existing addresses, so the form never reveals who is subscribed.
    return reply(200, { ok: true });
  }

  // Returns true when the request belonged to POSA (and has been answered).
  return function handle(req, res, pathname) {
    if (pathname !== base && !pathname.startsWith(home)) return false;
    if (pathname === base) {
      // Relative asset paths need the trailing slash. Keep any query string.
      const q = req.url.indexOf('?');
      res.writeHead(301, { location: home + (q >= 0 ? req.url.slice(q) : ''), 'cache-control': 'public, max-age=3600' });
      res.end();
      return true;
    }
    let rel;
    try { rel = decodeURIComponent(pathname.slice(home.length)); } catch { sendText(res, 400, 'Bad request'); return true; }
    if (rel === 'api/subscribe') {
      if (req.method !== 'POST') { sendText(res, 405, 'Method not allowed', { allow: 'POST' }); return true; }
      subscribe(req, res).catch(err => {
        console.error('posa subscribe crashed:', err && err.message);
        if (!res.headersSent) sendText(res, 500, 'Server error');
      });
      return true;
    }
    serveStatic(req, res, rel);
    return true;
  };
}

module.exports = { createPosa, CONSENT };
