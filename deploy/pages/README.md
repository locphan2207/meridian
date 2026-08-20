# `deploy/pages/`

Putting Meridian's **client half** on GitHub Pages.

Pages serves files. It runs no Node, no request handler and no cron, so it can
host the SPA and none of `src/routes/api/` — and that API is not an
implementation detail this app could do without. Cboe, Nasdaq, CNN and
Stocktwits all answer without a key and **none of them sends CORS headers**;
CNN refuses any request carrying an `Origin` outright. The browser cannot read a
single upstream. So a Pages deployment is one of two halves, and the other half
has to already be running:

```
  https://<user>.github.io/<repo>/     the SPA, from this workflow
                 │
                 │  fetch /api/*, cross-origin, with credentials
                 ▼
  https://<the API>                    adapter-node, from deploy/README.md
                 │
                 ▼
       Cboe · Nasdaq · CNN · Stocktwits
```

If you do not need the site to be on `github.io` specifically, **the
single-origin deployment in [`../README.md`](../README.md) is the better one**,
and the rest of this file is the list of things it does not have to think about.

## What it costs

Four things, all of them consequences of the app and the API being on different
origins rather than of Pages being slow or small.

| | |
| --- | --- |
| **Deep links answer `404`** | Pages returns the `404.html` fallback for any path it has no file for, which is how `/terminal/AAPL` reaches the client router at all. The right page renders; the status line says 404. Nothing can be done about this from the build. |
| **The session cookie becomes `SameSite=None`** | Under `Lax` a cross-site request never carries it, so sign-in would appear to succeed and never stick. What replaces `Lax` as CSRF defence is spelled out in `src/lib/server/cors.ts`; it is not nothing, but it is not `Lax` either. |
| **Every write pays a preflight** | A JSON body is not a CORS-simple request, so the browser asks permission first. Cached for a day (`Access-Control-Max-Age`), so it is one extra round trip per browser per day, not per request. |
| **Two deployments to keep in step** | The API has to know the site's origin and the site has to know the API's. Get either wrong and the app loads, draws its chrome, and reports a failure in every panel — see [Traps](#traps). |

## The procedure

Five steps, and the first one is the API.

### 1. Deploy the API

Anywhere that runs a container and terminates TLS. [`../README.md`](../README.md)
puts it on Cloud Run:

```bash
./deploy/bootstrap.sh
IDENTITY_PLATFORM_API_KEY=AIza... ./deploy/release.sh --promote
```

Note its URL. Plain `http` will not do — the session cookie is `Secure` and, in
this topology, `SameSite=None`, and a browser stores neither over `http`. The
build refuses a non-https `API_ORIGIN` for exactly that reason.

### 2. Turn Pages on

**Settings → Pages → Build and deployment → Source: GitHub Actions.**

Not "Deploy from a branch". The workflow publishes an artifact directly, and
`actions/configure-pages` — which is what works out whether this repository is
served from `/<repo>/` or from a domain root — fails if Pages is off.

### 3. Set the repository variables

**Settings → Secrets and variables → Actions → Variables.** Both are
*variables*, not secrets, and deliberately:

| Variable | | |
| --- | --- | --- |
| `API_ORIGIN` | required | The origin from step 1, e.g. `https://meridian-web-abc123-uc.a.run.app`. A bare origin — no path, no trailing slash. It is baked into the JavaScript and readable by anyone who loads the page, so calling it a secret would only make it harder to debug. |
| `FINNHUB_KEY` | optional | Buys websocket streaming and nothing else. Without it prices poll every 20s and the status chip reads `DELAYED PX` — a slower feed, not a fake one. Public by design; see `.env.example`. |

### 4. Push to `main`

`.github/workflows/pages.yml` runs `npm run check` and `npm test`, builds with
`BUILD_TARGET=pages`, and publishes. The base path comes from
`actions/configure-pages`, so a project site, a user site and a custom domain
all come out right without being told which they are.

### 5. Tell the API about the site

This is the step that is easy to skip, because everything up to here will have
looked like it worked. On the API deployment:

```bash
ALLOWED_ORIGINS=https://<user>.github.io \
BASE_PATH=/<repo> \
SITE_URL=https://<user>.github.io \
  ./deploy/release.sh --promote
```

**`ALLOWED_ORIGINS` is an origin and carries no path.** A browser's `Origin`
header is scheme, host and port and never more, so `https://user.github.io/repo`
matches nothing and the allowlist silently permits no one. `BASE_PATH` is where
the sub-path goes; `SITE_URL` and `BASE_PATH` are joined to build the URL Stripe
returns people to after checkout, and are only consulted when Stripe is
configured at all.

Without `ALLOWED_ORIGINS`, the API answers every request perfectly and the
browser refuses to let the page read any of it.

## Rehearsing it locally

The Pages build is a normal build and does not need GitHub to run:

```bash
# One terminal: the API, on the origin the client will be told about.
npm run dev

# Another: the static client, built against it.
VITE_API_ORIGIN=http://localhost:5173 BASE_PATH=/meridian npm run build:pages
npx sirv-cli build --single --port 4173
```

`http://localhost:5173` is allowed by the build's https rule because browsers
treat localhost as a secure context. To exercise the CORS path properly, start
the dev server with `ALLOWED_ORIGINS=http://localhost:4173` — without it the
client is refused, which is itself the useful thing to have seen once.

## Traps

Each of these produces a site that loads and looks like a deployment problem
somewhere else.

- **`ALLOWED_ORIGINS` with a path.** `https://user.github.io/meridian` is not an
  origin. Every request is refused by the browser, every panel errors, and the
  server log shows a clean 200 for all of them.
- **A later `./deploy/release.sh` that forgets the variables.** `--set-env-vars`
  replaces the whole environment. `release.sh` now reads `ALLOWED_ORIGINS` and
  `BASE_PATH` back off the running service and passes them forward, so this is
  handled — but pass them explicitly when you change them, and re-verify after.
- **`github.io` is one origin for all of your Pages sites.** Allowlisting
  `https://<user>.github.io` allows every repository you publish there to read
  this API, not just this one. A custom domain is the only way to get a distinct
  origin, and is worth it if the API is doing anything you would not want your
  other projects doing on a signed-in visitor's behalf.
- **`VITE_API_ORIGIN` changes need a rebuild.** It is inlined into the bundle at
  build time and read from the environment nowhere else — the same trap
  `VITE_FINNHUB_KEY` has on Cloud Run. Re-run the workflow after moving the API.
- **Custom domain plus a `CNAME` file.** `actions/configure-pages` reads the
  configured domain and returns a root base path, which is correct. But the
  `CNAME` file itself lives in the repository for a branch deploy and is not
  needed here; set the domain in Settings → Pages instead, or it will be dropped
  from the published artifact on the next deploy.
- **The API's own pages are still served.** `adapter-node` serves the SPA too,
  so the API origin is a complete, working, single-origin Meridian. That is
  useful for checking whether a fault is in the split or in the app — and worth
  knowing about before someone finds it and bookmarks it.
