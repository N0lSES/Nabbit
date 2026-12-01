# Nabbit look server

Shows everyone's dressed-up Nabbit in their Discord status (Discord can only show pictures that are
online). Nabbit sends a 40 × 40 pixel grid of the look; this keeps it and serves it as a picture.

## Deploy (once, free Cloudflare account)

Run these in this folder (`workers\nabbit-look`):

1. `npx wrangler login` (opens the browser to sign in to Cloudflare)
2. `npx wrangler kv namespace create LOOKS`
   It prints an `id = "…"` line. Put that id in `wrangler.toml` in place of `PUT_THE_ID_HERE`.
3. `npx wrangler deploy`
   It prints the address, like `https://nabbit-look.<your-name>.workers.dev`.

Then put that address in `NABBIT_LOOK_SERVER` in `main.js` (near the Discord code) and build.

## Limits

Free plan: 100,000 picture requests and 1,000 new looks a day. Discord keeps a copy of each
picture, and each look is sent only once, so that's far more than needed.
