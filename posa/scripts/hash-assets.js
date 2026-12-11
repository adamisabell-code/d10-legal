// Gives site.css and site.js content-hashed file names (site.<hash>.css) and points index.html at them,
// so a browser or CDN can never pair a new page with an old stylesheet or script.
// Run after editing either file:  node posa/scripts/hash-assets.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dir = path.join(__dirname, '..', 'public', 'assets');
const indexFile = path.join(__dirname, '..', 'public', 'index.html');
let html = fs.readFileSync(indexFile, 'utf8');

for (const ext of ['css', 'js']) {
  const files = fs.readdirSync(dir).filter(f => new RegExp(`^site(\\.[0-9a-f]{10})?\\.${ext}$`).test(f));
  if (files.length !== 1) throw new Error(`expected exactly one site.*.${ext} in ${dir}, found: ${files.join(', ') || 'none'}`);
  const current = files[0];
  const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, current))).digest('hex').slice(0, 10);
  const next = `site.${hash}.${ext}`;
  if (current !== next) fs.renameSync(path.join(dir, current), path.join(dir, next));
  html = html.replace(new RegExp(`assets/site(\\.[0-9a-f]{10})?\\.${ext}`, 'g'), `assets/${next}`);
  console.log(`${current} -> ${next}`);
}
fs.writeFileSync(indexFile, html);
