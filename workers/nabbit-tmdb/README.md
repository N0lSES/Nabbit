# Nabbit film and TV details server

Gives Movies & TV (in the Video section) its posters, cast, seasons and episodes from TMDB, with
**Nabbit's own TMDB key**, so nobody using Nabbit has to get one. The key stays in this worker as a
secret; Nabbit asks this worker instead of TMDB, and Cloudflare keeps the answers a while so most
asks never reach TMDB. Only the asks Movies & TV makes are passed on (see `ALLOWED` in `worker.js`).

## Deploy (once, free Cloudflare account)

1. Get a TMDB key: sign in at themoviedb.org → Settings → API → request a key (Developer). Copy the
   **API Read Access Token** (the long one).
2. In this folder (`workers\nabbit-tmdb`):
   - `npx wrangler login` (if you haven't already for nabbit-look)
   - `npx wrangler secret put TMDB_TOKEN` and paste the token when it asks
   - `npx wrangler deploy`
   It prints the address, like `https://nabbit-tmdb.<your-name>.workers.dev`.
3. If that address isn't `https://nabbit-tmdb.nabbit-look.workers.dev`, put it in `TMDB_SERVER` near
   the top of `movies-tv.js` and build.

## Limits

Free plan: 100,000 requests a day. Answers are kept at Cloudflare's edge (lists 6 hours, titles a
day), and Nabbit keeps its own copy too, so each person asks very little.

TMDB's terms: free for non-commercial use, with credit to TMDB (Nabbit shows the credit line).
