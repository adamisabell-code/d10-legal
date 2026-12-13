# Viewfinder by POSA at adamisabell.com/posa/viewfinder/

`public/` is Viewfinder's production build, copied unchanged from the private
`adamisabell-code/viewfinder` repository. `server.js` serves it (mounted in the portfolio's
`server.js`, checked before POSA), with Viewfinder's own security headers and cache rules.

Current build: viewfinder branch `iphone-preview`, commit `0e26145` (approved by Adam on iPhone,
13 Dec 2026). Main bundle `assets/learn-1IsdHDBR.js`.

## Releasing a new Viewfinder version

```bash
# in the viewfinder repo
npm ci && npm test            # build + browser suite
# in this repo
rm -rf posa/viewfinder/public && cp -r ../viewfinder/dist posa/viewfinder/public
npm test                      # checks every file, headers, caching, POSA unaffected
```

Commit, open a PR into `portfolio-preview`, merge: Render deploys it. Pages revalidate on every
visit and bundles have hashed names, so visitors get the new version without a cache purge.

## Notes

- `POST /posa/viewfinder/api/event` (anonymous usage events) answers 204 and stores nothing yet.
- Newsletter signups from Viewfinder post to `/posa/api/subscribe` and are stored with source
  `adamisabell.com/posa/viewfinder`.
- Rollback: revert the merge commit on `portfolio-preview` (or Render → Rollback to the previous deploy).
