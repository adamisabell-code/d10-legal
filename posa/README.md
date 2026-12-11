# POSA at adamisabell.com/posa

POSA is a separate website that happens to be served by the portfolio's Node server.
Everything POSA owns is in this folder; the portfolio's `server.js` only has two lines that hand
`/posa` and `/posa/*` to `posa/server.js`.

```
posa/
  public/            the approved site (HTML, CSS, JS, fonts, images). Only this folder is served.
  server.js          static files for /posa/, security headers, and POST /posa/api/subscribe
  supabase/schema.sql database tables and functions (run once in Supabase)
  scripts/admin.js   CSV export, Brevo import file, unsubscribe, delete
```

All paths inside `public/` are relative, so the same files work at `/posa/` today and at the root
of a separate domain later. `/posa` redirects to `/posa/` so relative paths always resolve.

## Configuration (Render → adam-isabell-portfolio → Environment)

| Variable | Value |
| --- | --- |
| `POSA_SUPABASE_URL` | `https://<project-ref>.supabase.co` (Supabase → Project Settings → API) |
| `POSA_SUPABASE_SECRET_KEY` | the **secret** key `sb_secret_…` (or the legacy `service_role` key). Never the publishable/anon key, never in Git. |
| `POSA_IP_SALT` | any long random string (used to hash network addresses for rate limiting) |
| `POSA_CLIENT_IP_HEADER` | optional. Defaults to `cf-connecting-ip` (set by Cloudflare in front of Render). If POSA moves to a host not behind Cloudflare, set it to that proxy's client-IP header, or `none`. |

Without these, the page still loads and the form answers "Signup is temporarily unavailable"; it never claims success.

## One-time Supabase setup (free plan)

1. Create a project named `posa` at supabase.com (Free plan). Region: US East or US Central.
2. SQL Editor → New query → paste all of `supabase/schema.sql` → Run.
3. Project Settings → API Keys → copy the Project URL and a Secret key into Render (above).

Security: subscriber tables live in the private `posa` schema with row-level security on and no
policies; the public (publishable/anon) key cannot read, write or call anything. Only the server,
holding the secret key, can call the four `posa_*` functions.

Note: Supabase pauses free projects after about a week with no database activity. The server sends one tiny
query at startup and every hour to prevent that (it also deletes rate-limit rows older than 23 hours). If it ever does pause, the form shows an error (nothing is lost) until you press Restore in the dashboard.

## Data stored per subscriber

email (unique, lower-case), five interest flags (portraits, magazine, studio, events, newsletter),
source, status (`subscribed`/`unsubscribed`), consent text, consent timestamp, signup timestamp,
updated/unsubscribed timestamps. Signing up again never creates a duplicate: interests are added to
the existing record and consent is refreshed (and an unsubscribed person who signs up again is resubscribed).

## Managing the list

Run on your own computer from the repository folder, with the two Supabase values set:

```bash
export POSA_SUPABASE_URL=https://<project-ref>.supabase.co
export POSA_SUPABASE_SECRET_KEY=sb_secret_...
node posa/scripts/admin.js export > posa-subscribers.csv     # everything
node posa/scripts/admin.js brevo  > posa-brevo-import.csv    # subscribed only, Brevo columns
node posa/scripts/admin.js unsubscribe person@example.com    # stop emailing, keep the record
node posa/scripts/admin.js delete person@example.com         # erase entirely
```

You can also see and export the table in Supabase → Table Editor → schema `posa` → `subscribers` → Export CSV.

## Brevo (free plan, nothing sent automatically)

Nothing in this code talks to Brevo or sends email. To use Brevo:

1. Create a free Brevo account and verify a sender (Senders, Domains & Dedicated IPs → Senders).
   Best: authenticate the domain `adamisabell.com` (Brevo gives DNS records to add where the domain's DNS is managed).
2. Contacts → Settings → Contact attributes: create Boolean attributes `POSA_PORTRAITS`, `POSA_MAGAZINE`,
   `POSA_STUDIO`, `POSA_EVENTS`, `POSA_NEWSLETTER`; Text `POSA_SOURCE`; Date `POSA_SIGNUP_DATE`, `POSA_CONSENT_DATE`.
3. Contacts → Import → upload `posa-brevo-import.csv` into a list called "POSA". Only `subscribed` people are in that file.
4. Segments: e.g. "POSA_PORTRAITS is true" for portrait sessions, one per interest.
5. Brevo adds an unsubscribe link to every campaign and keeps its own unsubscribe list. Before each
   import, also run `unsubscribe` here for anyone who unsubscribed in Brevo, so the two stay in step.

## Moving POSA to its own domain later

Option A (same server): point the new domain at this Render service and, in `server.js`, mount POSA
at the root for that host (`createPosa({ base: '' })` when `req.headers.host` is the new domain).
Option B (separate service): copy `posa/` into its own repository with a tiny `http.createServer`
that calls `createPosa({ base: '' })`. Update the canonical/Open Graph URLs in `public/index.html`.
The Supabase project and data stay as they are.

## Editing the stylesheet or script

`public/assets/site.<hash>.css` and `site.<hash>.js` are named after a hash of their content and served with
`Cache-Control: immutable`, so a browser or CDN can never pair a new page with an old stylesheet. After editing
either file, run `node posa/scripts/hash-assets.js`: it renames the file and updates `index.html`. `npm test`
fails if a file was edited without being renamed.
