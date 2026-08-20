# `deploy/`

Putting Meridian on Google Cloud Run. **No application code changes** — the
adapter already produces a Node server that reads `PORT`, which is exactly what
Cloud Run injects.

```bash
gcloud auth login
./deploy/bootstrap.sh      # once per project
./deploy/release.sh        # build, deploy, verify
./deploy/warm.sh           # keep the cache warm during market hours
./deploy/collect.sh        # collect Reddit chatter, hourly, around the clock
```

Everything is idempotent. A run that fails halfway can simply be repeated.

## What you have to do yourself

Three things. Two need a human with a payment method:

```bash
gcloud projects create meridian-prod --name="Meridian"
gcloud billing accounts list
gcloud billing projects link meridian-prod --billing-account=<ACCOUNT_ID>
```

The third is Identity Platform's Email/Password provider and its Web API key,
which cannot be created from `gcloud`. `bootstrap.sh` prints the console link
and the password policy to set — minimum length 10 with a non-alphabetic
character, matching what the sign-up form promises and what
`src/lib/domain/account.ts` enforces. Then:

```bash
IDENTITY_PLATFORM_API_KEY=AIza... ./deploy/release.sh --promote
```

`release.sh` refuses to deploy without it, because the accounts layer will not
run in production on its in-memory driver — a revision that accepted sign-ups
and lost them at the next deploy is a failure discovered by a user, and failing
here is the cheaper place to notice.

The key is not a secret: it identifies the project and authorises nothing, which
is why it is an environment variable rather than a Secret Manager entry.
Firestore and session cookies authenticate through the service account, with no
key file anywhere.

`bootstrap.sh` also creates the Firestore database **in `$REGION`, permanently** —
that location cannot be changed later without exporting, deleting and
reimporting.

`bootstrap.sh` checks for both and prints these if either is missing. Change the
project name in `config.sh`, or pass it per-invocation:

```bash
PROJECT_ID=meridian-staging ./deploy/release.sh
```

## The files

| File | Holds |
| --- | --- |
| `config.sh` | Project, region, and the derived names. Sourced by the rest; not run directly. |
| `bootstrap.sh` | APIs, image registry, service account. Once per project. |
| `build.yaml` | One Cloud Build step. Separate from the root `cloudbuild.yaml` because `gcloud builds submit --tag` cannot pass `--build-arg`. |
| `release.sh` | Build the current commit, deploy it, verify it. |
| `warm.sh` | Two scheduler jobs against `/api/overview` and `/api/universe`. |
| `collect.sh` | The hourly chatter collection, and the token it authenticates with. |
| `pages/README.md` | The other deployment shape: the pages on GitHub Pages, this API behind them, and the four things that costs. |

The root `Dockerfile`, `.dockerignore` and `cloudbuild.yaml` are the other half:
the image, what stays out of it, and the push-to-main pipeline.

This directory deploys **one origin serving both halves** — the pages and
`src/routes/api/` — which is what the app assumes everywhere else. The one
alternative is [`pages/README.md`](pages/README.md): the SPA on GitHub Pages with
this API behind it, which works and costs four things, none of them recoverable
from the build.

## The collection, and why it is not a warmer

`warm.sh` sends traffic at public read routes and changes nothing, which is why
it needs no authentication and no new endpoint. `collect.sh` is a different
animal: it calls `POST /api/ingest/social`, the only write endpoint in the
market half of the app.

Three things follow from that, and each is a decision rather than a default.

**It runs round the clock.** The warmers run weekdays 09:00–16:59 New York
because that is when prices move. Reddit does not keep market hours —
r/wallstreetbets is loudest after the close and through the weekend — so
collecting only during the session would miss the part worth having.

**It authenticates.** The service is `--allow-unauthenticated` because it serves
a public terminal, so Cloud Run is not checking callers and the route has to.
A shared secret in a header, compared in constant time, is the proportionate
control for an endpoint whose worst case is a stranger making us re-fetch two
public JSON feeds; the full reasoning, including why not OIDC validation, is in
`src/lib/server/history/config.ts`. Unset in production, the route refuses — a
forgotten variable fails shut.

**It is idempotent, so retries are free.** The snapshot is keyed by its hour and
the series append replaces a point at an hour it already holds. A scheduler
retrying a request whose response was lost changes nothing, which is what makes
`--max-retry-attempts=3` safe to set.

Cloud Scheduler's first three jobs are free. The warmers use two; this is the
third.

## Why each deploy flag

`release.sh` passes eleven flags. Two of them are the entire reason this phase
exists.

| Flag | Why |
| --- | --- |
| `--no-cpu-throttling` | **The critical one.** Cloud Run throttles CPU to near zero between requests by default. `cache.ts`'s stale-while-revalidate path fires `void run(key, load)` and returns immediately — under throttling that refresh freezes *after the response is sent*, and the cache degrades into a stale-value dispenser. Silently: no error, no log line. |
| `--min-instances=1` | Keeps one warm process, so the cache survives idle. Without it the first visitor after a quiet spell pays the full universe fetch. |
| `--max-instances=4` | The cache is per-process, so instance count is a direct multiplier on requests to Cboe, Nasdaq, CNN and Stocktwits — none of which publish a rate limit. This bounds the multiplier. |
| `--concurrency=80` | One instance serves many tabs, which is what keeps instance count, and therefore upstream load, low. |
| `--memory=1Gi` | The cache holds up to 2000 entries and one of them is a parsed ~5,800-name universe. The 512 MiB default is too tight. |
| `PROTOCOL_HEADER` | TLS terminates at Google's edge, so the container sees plain HTTP. Without this `adapter-node` believes the origin is `http://` — harmless today, and the reason `Secure` cookies would mysteriously fail the moment auth lands. |
| `ADDRESS_HEADER` | Without it `event.getClientAddress()` returns Google's proxy rather than the visitor, and any rate limit built on it buckets the whole internet into one key. |

## The one experiment worth running

The claim behind `--no-cpu-throttling` is testable, and it should be tested,
because that flag is the largest line on the monthly bill. Deploy a throttled
probe, send it no traffic, and read the staleness straight off the payload —
every shape in `data/api.ts` carries an `at` timestamp, so this needs no
instrumentation:

```bash
source deploy/config.sh

gcloud run deploy meridian-probe \
  --image="${IMAGE}:$(git rev-parse --short HEAD)" \
  --region="$REGION" --service-account="$SA" \
  --allow-unauthenticated --min-instances=1 --max-instances=1 \
  --cpu-throttling

P=$(gcloud run services describe meridian-probe --region="$REGION" --format='value(status.url)')

# /api/universe caches for 60s. Prime it, go quiet, then ask how old the
# answer actually is.
curl -s "$P/api/universe" >/dev/null
sleep 180
curl -s "$P/api/universe" | jq '(now*1000 - .at)/1000 | floor'

gcloud run services delete meridian-probe --region="$REGION" --quiet
```

Compare against `./deploy/release.sh --verify`, which prints the same figure for
the real service. If the probe is not meaningfully staler, the flag is not
buying anything and should come off.

## Rolling back

Revisions are immutable and they stay, so this is always available:

```bash
gcloud run revisions list --service=meridian-web --region=us-central1
gcloud run services update-traffic meridian-web \
  --region=us-central1 --to-revisions=meridian-web-00003-abc=100
```

Worth rehearsing once while nothing is wrong. Most of this product's failure
modes originate outside it, so being able to route back to yesterday's revision
and watch it fail *identically* is how you establish that an upstream broke and
you didn't.

## Traps

Each of these fails quietly rather than loudly.

- **Setting `VITE_FINNHUB_KEY` as a Cloud Run environment variable does
  nothing.** `VITE_`-prefixed values are inlined into the client bundle at build
  time and read from the environment nowhere else. It is a `--build-arg`, and
  it is public to anyone who loads the page — see `.env.example`. Pass it as an
  env var to `release.sh` and the script forwards it to the build.
- **Docker does not read `.gitignore`.** Without the `.env` lines in
  `.dockerignore`, a local environment file is copied into the published image.
- **Copying only `build/` into the runtime image produces a container that
  starts and then throws.** `adapter-node` externalises anything in
  `dependencies`, so production `node_modules` and `package.json` have to come
  too. That is why the `Dockerfile` has three stages.
- **`check:api` must never run in CI.** It spends ~110 real upstream requests;
  concurrent builds turn that into a rate limit you inflicted on yourself. It
  belongs in a nightly job.
- **The region is close to permanent.** Firestore's location cannot be changed
  after the database is created in the next phase.
- **A release run without `INGEST_TOKEN` blanks it.** `release.sh` deploys with
  `--set-env-vars`, which replaces the whole environment, so the token
  `collect.sh` minted has to be carried forward. The script reads it back off
  the running service and warns when it could not — but the belt-and-braces fix
  is to export it, and re-running `./deploy/collect.sh` repairs both sides
  either way:

  ```bash
  export INGEST_TOKEN=$(./deploy/collect.sh --print-token)
  ```

  The symptom of getting this wrong is quiet in exactly the way this section is
  about: the site keeps working, the panel keeps rendering, and the chatter
  series simply stops growing while every scheduled run answers 401.
- **`ALLOWED_ORIGINS` and `BASE_PATH` have the same problem.** They exist only
  for a GitHub Pages deployment (see [`pages/README.md`](pages/README.md)) and
  `--set-env-vars` would drop them too. `release.sh` carries them forward off
  the running service. Dropping `ALLOWED_ORIGINS` does not break the service at
  all — every route keeps answering and a `curl` looks perfect — it breaks the
  *browser*, which stops being permitted to read any of it.
- **The Stripe variables have the same problem and a worse consequence.**
  `--set-env-vars` would drop `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `STRIPE_PRICE_PRO` and `SITE_URL` too, and the billing layer's default with
  nothing configured is to sell nothing and **gate nothing** — so the revision
  comes up healthy and hands every paid feature to everybody while subscribers
  are still being charged. `release.sh` reads all four back off the running
  service, and refuses to deploy a partial set rather than shipping a revision
  that will not boot. Export them to change them:

  ```bash
  export STRIPE_SECRET_KEY=sk_live_... STRIPE_WEBHOOK_SECRET=whsec_...
  export STRIPE_PRICE_PRO=price_... SITE_URL=https://your-domain
  ```

  The webhook endpoint to register in the Stripe dashboard is
  `<service-url>/api/billing/webhook`, subscribed to `customer.subscription.created`,
  `.updated` and `.deleted`. Its signing secret is what `STRIPE_WEBHOOK_SECRET`
  holds, and it is the whole of that endpoint's authentication.
