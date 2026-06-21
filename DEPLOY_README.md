Production proxy deployment

This project provides a proxy server for serving provider streaming sources for the static Next.js frontend.

Recommended deployment targets
- Render (recommended) — supports headless Chrome and is easy to configure.
- Heroku — supported, requires Chrome buildpack.

Environment variables
- `LIVE_BASE_URL` — the origin backend to proxy when needed (default: https://cinemaos.tech)
- `USE_PUPPETEER` — set to `1` to enable Puppeteer fallback for blockers (consumes more resources)
- `DEBUG_MOCK` — set to `1` to enable local mock HLS fallback (only for testing)

Heroku quick deploy
1. Create Heroku app.
2. Set buildpacks (Chrome + Node):
   - `heroku buildpacks:set jontewks/puppeteer`
   - `heroku buildpacks:add heroku/nodejs`
3. Set config vars: `LIVE_BASE_URL`, `USE_PUPPETEER=1` (optional), `DEBUG_MOCK=0`.
4. Push code and scale web dynos: `git push heroku main` and `heroku ps:scale web=1`.

Render quick deploy
1. Create a new Web Service, connect GitHub repo and branch.
2. Set Environment: Node.
3. Set Build Command: `npm ci` and Start Command: `node server.js`.
4. Set Env Vars: `LIVE_BASE_URL`, `USE_PUPPETEER=1`, `DEBUG_MOCK=0`.

After deployment
- Point your Vercel `vercel.json` API routes to the proxy host (example: change API routes to https://proxy.example.com/api/*).
- Verify `/api/providerv4?type=movie&tmdbId=...` returns real `sources` JSON (no mock).

Security notes
- Keep `USE_PUPPETEER` off unless needed; it increases server load and warmup time.
- Rate-limit requests if public.
