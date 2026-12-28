# Going live: free hosting, free domain, desktop build

This project is a Next.js 15 app. It runs locally with the built-in JSON backend
(`data/nexus-db.json`) when Supabase env vars are absent, or with Supabase when they are set.

## 1. Set your production URL

In `.env.local` (or your host's environment variables):

```bash
NEXT_PUBLIC_SITE_URL=https://your-domain.example
```

Used for canonical URLs, Open Graph, sitemap, robots, JSON-LD and auth redirects.

Google OAuth callback to authorize in Google Cloud Console:

```
https://your-domain.example/api/local-auth/google/callback
```

## 2. Deploy to free hosting (permanent URL)

### Option A — Vercel (recommended, free Hobby tier)

Free permanent URL: `https://<project>.vercel.app`.

```bash
npm i -g vercel
cd nexus-ai
vercel login
vercel          # link + preview deploy
vercel --prod   # production deploy
```

Set env vars in the Vercel dashboard (or `vercel env add <NAME>`):

- `NEXT_PUBLIC_SITE_URL` = your final URL (e.g. `https://nexus-ai.vercel.app`)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (for Google sign-in)
- Optional AI provider keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, …)
- Optional Supabase keys (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)

Note: Vercel's filesystem is read-only/ephemeral, so the local JSON backend (`data/nexus-db.json`)
will not persist there — configure Supabase (`supabase/schema.sql`) for production accounts and chat history.

### Option B — Any Node host (VPS, Render, Railway, Fly.io free tiers)

```bash
npm ci
npm run build
npm start   # next start -p 3000
```

Use a process manager / systemd unit and point Nginx or Caddy at port 3000.

### Instant temporary public URL (this machine only, while it runs)

```bash
cloudflared tunnel --url http://localhost:3000
```

Cloudflare prints a `https://<random>.trycloudflare.com` URL — free, instant, no account,
but temporary and only alive while the command runs.

## 3. Get a free domain name

Pick any of these and point DNS at your host (Vercel → Project → Settings → Domains):

| Free domain | How |
|---|---|
| `yourname.vercel.app` | Automatic with Vercel |
| `yourname.is-a.dev` | Free forever — open a PR on GitHub `is-a-dev/register` with a `domain.json` |
| `yourname.js.org` | Free subdomain for JS projects — PR to `js-org/js.org` |
| `yourname.duckdns.org` | Free dynamic DNS subdomain, instant signup at duckdns.org |
| `yourname.eu.org` | Free `.eu.org` domain (manual approval, takes days) |
| `yourname.pages.dev` | Automatic with Cloudflare Pages (static export only) |

For a Vercel domain: after `vercel --prod`, go to the project on vercel.com → **Settings → Domains**
→ add your domain or let Vercel give you the `*.vercel.app` subdomain. HTTPS is automatic.

After choosing the final URL, update `NEXT_PUBLIC_SITE_URL`, redeploy, and update the Google OAuth
callback URL to match.

## 4. Build and publish the desktop app

```bash
cd desktop
npm install
npm run dist        # -> desktop/dist/Nexus-AI-Desktop-1.0.0.exe (portable Windows build)
```

Copy the built exe into `../public/downloads/` — the website's `/download` page scans that folder
and shows a real download button with file size. Rebuild/redeploy the site so it is served.

The desktop app loads `http://localhost:3000` by default. For a deployed site, set `NEXUS_APP_URL`
before launching, or write `nexus-desktop.json` in the app's user-data folder with
`{ "appUrl": "https://your-domain.example" }`. To bake the URL into the binary, change
`DEFAULT_APP_URL` in `desktop/main.js` before running `npm run dist`.
