CinemaOS Local Static + Proxy

This project hosts a static export of cinemaos.tech locally and includes a small proxy to forward dynamic requests to the live backend.

Quick local run

1. Install dependencies:

```bash
npm install
```

2. Start the server (serves static files and proxies):

```bash
npm start
# or: node server.js
```

Open http://localhost:3000

Vercel (serverless)

- Vercel will run `server.js` as a Node server via `@vercel/node` based on `vercel.json`.
- From the project root, run:

```bash
vercel login
vercel --prod
```

- Or connect the repo in the Vercel dashboard and deploy the `main` branch.

Notes for Vercel: free Hobby plan supports serverless functions with execution limits. Large streaming endpoints or long-lived sockets may be limited.

Heroku

- This project includes a `Procfile` for Heroku Dyno deployment.

Quick steps:

```bash
heroku login
heroku create <app-name>
git push heroku main
heroku ps:scale web=1
```

- Ensure `NODE_ENV` is set and the app uses the `PORT` environment variable (server.js already does).

Files of interest

- `server.js` — Express static + proxy server (routes for `/_next`, `/images`, `/movie/watch/:id`, `/api/*`).
- `proxy_server.py` — older Python proxy (kept for reference).
- `vercel.json` — routing and serverless build config for Vercel.
- `Procfile` — Heroku Procfile.

If you'd like, I can:
- Run the local server now and verify a sample watch page loads.
- Help create a GitHub repo and deploy to Vercel/Heroku for you.
