#!/usr/bin/env node
// POSA subscriber admin. Runs on your own computer; needs the same two values the server uses:
//   POSA_SUPABASE_URL=https://<project>.supabase.co  POSA_SUPABASE_SECRET_KEY=sb_secret_...
//
//   node posa/scripts/admin.js export > posa-subscribers.csv      every record, all fields
//   node posa/scripts/admin.js brevo  > posa-brevo-import.csv     subscribed only, Brevo column names
//   node posa/scripts/admin.js unsubscribe someone@example.com    keep the record, stop all email
//   node posa/scripts/admin.js delete someone@example.com         erase the record entirely
const url = (process.env.POSA_SUPABASE_URL || '').replace(/\/+$/, '');
const key = process.env.POSA_SUPABASE_SECRET_KEY || '';

async function rpc(fn, args = {}) {
  if (!url || !key) throw new Error('Set POSA_SUPABASE_URL and POSA_SUPABASE_SECRET_KEY first.');
  const headers = { 'content-type': 'application/json', apikey: key };
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
  const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`Supabase answered ${r.status}: ${await r.text()}`);
  return r.json();
}

// Quote every cell; neutralise spreadsheet formulas.
function cell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
const csv = rows => rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

const COLUMNS = ['email', 'status', 'interest_portraits', 'interest_magazine', 'interest_studio', 'interest_events',
  'interest_newsletter', 'source', 'signed_up_at', 'consent_at', 'unsubscribed_at'];

// Brevo contact attributes (create them once in Brevo as Boolean / Date / Text, see posa/README.md).
const BREVO = [['EMAIL', 'email'], ['POSA_PORTRAITS', 'interest_portraits'], ['POSA_MAGAZINE', 'interest_magazine'],
  ['POSA_STUDIO', 'interest_studio'], ['POSA_EVENTS', 'interest_events'], ['POSA_NEWSLETTER', 'interest_newsletter'],
  ['POSA_SOURCE', 'source'], ['POSA_SIGNUP_DATE', 'signed_up_at'], ['POSA_CONSENT_DATE', 'consent_at']];

// Every record, oldest first, fetched page by page so large lists are never cut off.
async function allRows() {
  const rows = [];
  for (let after = 0; ;) {
    const page = await rpc('posa_export', { p_after_id: after, p_limit: 500 });
    if (!page.length) return rows;
    rows.push(...page);
    after = page[page.length - 1].id;
  }
}

async function main([cmd, arg]) {
  if (cmd === 'export') {
    const rows = await allRows();
    process.stdout.write(csv([COLUMNS, ...rows.map(r => COLUMNS.map(c => r[c]))]));
  } else if (cmd === 'brevo') {
    const rows = (await allRows()).filter(r => r.status === 'subscribed');
    const val = (r, c) => (typeof r[c] === 'boolean' ? (r[c] ? 'yes' : 'no') : c.endsWith('_at') ? String(r[c]).slice(0, 10) : r[c]);
    process.stdout.write(csv([BREVO.map(b => b[0]), ...rows.map(r => BREVO.map(b => val(r, b[1])))]));
  } else if ((cmd === 'unsubscribe' || cmd === 'delete') && arg) {
    const found = await rpc(cmd === 'delete' ? 'posa_delete' : 'posa_unsubscribe', { p_email: arg });
    console.error(found ? `${cmd === 'delete' ? 'Deleted' : 'Unsubscribed'} ${arg}.` : `No subscriber with address ${arg}.`);
    if (cmd === 'unsubscribe' || found) console.error('Also remove or blocklist them in Brevo if they were imported there.');
  } else {
    console.error('Usage: admin.js export | brevo | unsubscribe <email> | delete <email>');
    process.exitCode = 2;
  }
}

main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
