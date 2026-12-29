# `deploy/`

Putting Meridian on one small Compute Engine VM, in the same Google Cloud project
as Firestore and Identity Platform. **No application code changes** — the
adapter already produces a Node server that reads `PORT`, and the VM runs the
same image Cloud Run used to.

```bash
gcloud auth login
./deploy/bootstrap.sh                                 # once per project
./deploy/provision.sh                                 # once: address, firewall, the VM
# add the A record it prints, and wait until public DNS answers with that address
DOMAIN=meridian.example.com ./deploy/provision.sh     # once: Caddy asks for the certificate
IDENTITY_PLATFORM_API_KEY=AIza... ./deploy/release.sh # build, deploy, verify — every release
./deploy/warm.sh                                      # keep the cache warm during market hours
./deploy/collect.sh                                   # collect Reddit chatter, hourly, around the clock
./deploy/collect-news.sh                              # collect GDELT news, every 15 minutes (after collect.sh)
./deploy/collect-intraday.sh                          # store each session for 5D, 16:20 + 20:20 ET weekdays (after collect.sh)
./deploy/collect-politicians.sh                       # collect House trade filings, 08:20 + 20:20 ET daily (after collect.sh)
```

Everything is idempotent. A run that fails halfway can simply be repeated.

## Why Compute Engine

This app ran on Cloud Run first. It moved, and the reasons are worth keeping
because the question will come up again.

**The server has to be one long-lived process.** `server/cache.ts` holds every
upstream answer in memory, coalesces identical requests, and refreshes stale
entries in the background *after* the response has gone. That is what keeps
Nasdaq, which publishes no rate limit, from seeing one
request per visitor. The hourly collector and the market-hours warmers also need
a server that is already up when the scheduler calls. Anything that starts a
fresh process per request, or freezes one between requests, breaks the cache
silently — which rules out Vercel, Netlify, Lambda, and Cloud Run in its default
mode.

**Cloud Run can be made into that process, and that is what made it expensive.**
`--min-instances=1` kept one warm, and `--no-cpu-throttling` stopped the CPU
freezing after each response, which was the only way the background refresh
could run. Together they switch Cloud Run to instance-based billing: a full vCPU
and 1 GiB charged every second of the month, whether anyone is looking or not.
Pay-per-request is the thing that makes Cloud Run cheap, and it is exactly the
thing this app has to turn off.

| | Cloud Run, always on | Compute Engine e2-small |
| --- | --- | --- |
| Compute | 1 vCPU × 2.63M s × $0.000018 ≈ $47.30 | e2-small, 730 h × $0.01675 ≈ $12.23 |
| Memory | 1 GiB × 2.63M s × $0.000002 ≈ $5.26 | included (2 GB) |
| Free tier | − ≈ $5 | none for e2-small |
| Disk | — | 20 GB standard ≈ $0.80 |
| External IPv4 | — | in use, $0.005/h ≈ $3.65 |
| **Per month** | **≈ $47** | **≈ $17** |
| **Per year** | **≈ $570** | **≈ $200** |

us-central1 on-demand list prices when this was written; the
[pricing calculator](https://cloud.google.com/products/calculator) is the
authority. e2-small is a shared-core type billed as half a vCPU plus 2 GB, which
is why some third-party price lists, pricing it as two whole vCPUs, show about
three times as much. Egress to the internet is billed the same either way. About **$370 a year** saved, on a product that earns nothing yet —
the largest line in `MONETIZATION.md`'s floor that was ours to change.

**Nothing else about the project changes.** The VM runs as the same
`meridian-run` service account, so Firestore, Identity Platform and the image
registry are reached with no key file, exactly as before. Same image, same
region, same database.

### What it costs us

Each of these is a trade, made knowingly:

- **One machine.** A VM failure or a zone outage takes the site down until the
  machine comes back; Google live-migrates it for host maintenance, so that is
  rare rather than routine. Cloud Run could have replaced a dead instance on its
  own. The cache was per-process there too, so extra instances never shared it
  — they multiplied upstream load, which is why `--max-instances` was 4.
- **A release drops a few seconds.** The app restarts in place and Caddy answers
  `502` until it is back up. Cloud Run swapped revisions with no gap.
- **No candidate to look at first.** Cloud Run could deploy a revision with no
  traffic and give it a URL; here the release is the live site. Rolling back is
  `--tag <previous>`, and the last two images stay on the machine, so it is a
  restart rather than a download.
- **HTTPS is ours.** Caddy gets and renews a Let's Encrypt certificate on its
  own, but it needs a domain pointing at the VM. Cloud Run gave a `*.run.app`
  URL for free. The site needs a domain regardless: the session cookie is
  `__Host-`, which is HTTPS-only.
- **OS updates need a reboot.** Container-Optimized OS downloads them by itself
  and applies them when the machine restarts, so the VM restarts itself on the
  first Sunday of each month at 03:30 New York time (`meridian-reboot.timer` in
  `vm/cloud-init.yaml`), about a minute of downtime. The serial console prints
  the next one at every boot. `./deploy/provision.sh --restart` does the same
  thing now.

### When to go back

If Meridian needs more than one machine. But more machines mean more upstream
reads, since each process keeps its own cache, so the honest next step at that
point is a shared cache (Memorystore) — and with one, Cloud Run's autoscaling
becomes worth paying for again. The Cloud Run scripts are in git history at
commit `0ccee10` (`git show 0ccee10:deploy/release.sh`).

### Why not the free e2-micro

One e2-micro is free in this region, which would leave only the address — about
$4 a month. But its 1 GB has to hold the OS, Docker, Caddy and the Node process,
and Cloud Run's 512 MiB default was already too small for the cache (a parsed
~5,800-name universe among up to 2,000 entries). Worth trying with your eyes
open, not as the default:

```bash
source deploy/config.sh
gcloud compute instances stop "$VM" --zone="$ZONE"
gcloud compute instances set-machine-type "$VM" --zone="$ZONE" --machine-type=e2-micro
gcloud compute instances start "$VM" --zone="$ZONE"
```

Then watch the VM's memory in Cloud Monitoring for a trading week, and put it
back the same way if it swaps. Set `MACHINE_TYPE` in `config.sh` to match, so
a recreated VM gets the same size.

## How the machine works

```
visitor ──HTTPS──▶ static IP ──▶ meridian-web  (e2-small, Container-Optimized OS)
                                   ├─ caddy           :80, :443  Let's Encrypt for $DOMAIN
                                   │    └──▶ meridian:3000       Docker network only
                                   ├─ meridian        the app image, from Artifact Registry
                                   └─ meridian-watch  waits on the metadata server
Cloud Scheduler ──HTTPS──▶ the same site    (two warmers, four collectors, the X poster)
```

`provision.sh` hands the VM `vm/cloud-init.yaml`, which installs
`vm/meridian-vm.sh` and three systemd units that call it. Container-Optimized OS
re-applies that document on every boot, so the machine's setup is always
exactly what the last `provision.sh` sent.

### A release is a metadata write

1. `release.sh` builds the image with Cloud Build and pushes it.
2. It writes `meridian-image`, a fresh `meridian-release` id and any changed
   environment variables into the VM's metadata, in one call.
3. `meridian-watch` is holding a `wait_for_change` request open on the metadata
   server. It wakes, sees that something the app starts from has changed, and
   restarts `meridian.service`.
4. That unit writes the env file, pulls the image, starts it, and — once the new
   process answers on its own port — reports the release id as the guest
   attribute `meridian/release`.
5. `release.sh` waits for that id, then checks the public URL reaches *this*
   VM and runs the checks.

No SSH is involved and nothing needs a key. The id in step 4 is the point: until
it appears, whatever answers the site is the old release, so a `200` alone
proves nothing.

### Environment variables

Each one is its own metadata key, `env-NAME`, so changing one never touches the
others. `release.sh` writes the ones you export, and only if they differ from
what the VM has; anything you leave unset carries over. Export one empty to
remove it.

```bash
STRIPE_PRICE_PLUS_YEARLY=price_... ./deploy/release.sh
PUBLIC_TRADINGVIEW_CHART= ./deploy/release.sh      # removes it
CF_BEACON_TOKEN=<32 hex> ./deploy/release.sh        # Cloudflare Web Analytics
SEC_USER_AGENT="Meridian ops@…" ./deploy/release.sh  # the SEC's fair-access contact
PRICE_STORE_SLOW_MS=600000 ./deploy/release.sh       # the price store's slow tier, every 10 min
```

The price store always runs and logs one line a fast/slow sweep (`[prices] fast
sweep: …`), which is where production's real Nasdaq budget shows.
`PRICE_STORE_HOT_MS` (4 s default, regular session only when SSE hot symbols are
connected), `PRICE_STORE_FAST_MS` (25 s default), `PRICE_STORE_SLOW_MS`,
`PRICE_STORE_OUTSIDE_MS` and `PRICE_STORE_GATE_SHARE` tune it (see
`.env.example`); a value that does not parse is logged at startup (`[prices]
PRICE_STORE_FAST_MS must be …; using 25000`) and its default used.

`SEC_USER_AGENT` is the `User-Agent` the Flow view's SEC reads carry. The SEC
asks for a contact address in it; without one the server sends the site's
name alone and logs a warning. See SETUP.md.

`CF_BEACON_TOKEN` is the `token` from the **JS snippet** of the site in
Cloudflare Web Analytics. Not "automatic setup": that injects the beacon at
Cloudflare's edge, and the record here is DNS-only (see below), so no request
ever passes the edge and the dashboard stays at zero. `release.sh` refuses a
value that is not 32 hex characters.

The VM adds the fixed ones itself: `NODE_ENV`, `PORT`, `PROTOCOL_HEADER`,
`ADDRESS_HEADER`, `BODY_SIZE_LIMIT`, `GOOGLE_CLOUD_PROJECT`, and `SITE_URL` —
`https://` plus the domain, unless an `env-SITE_URL` key says otherwise. That
one is derived rather than stored, so changing the domain cannot leave Stripe
sending customers back to the old one.

Metadata is readable by anyone with `compute.instances.get` on the project and
by processes on the VM — the same exposure Cloud Run's plain environment
variables had. `bootstrap.sh` explains why that is defensible for the Stripe key
for now, and what to move to Secret Manager first.

### Why each piece

| Piece | Why |
| --- | --- |
| Container-Optimized OS | Docker preinstalled, a read-only root, and updates that download themselves. Nothing to `apt-get` and nothing to drift. |
| e2-small | 2 GB for the cache with room for Caddy and the OS. Two shared vCPUs is plenty: the work is waiting on upstreams. |
| Caddy | HTTPS with automatic issuance and renewal, the HTTP→HTTPS redirect, HTTP/3 and compression, in four lines of config. |
| App port unpublished | Only Caddy reaches `meridian:3000`, over the Docker network. Nothing reaches Node directly. |
| `PROTOCOL_HEADER` | TLS terminates at Caddy, so the container sees plain HTTP. Without this `adapter-node` believes the origin is `http://` and every `Secure` cookie fails. |
| `ADDRESS_HEADER` | Without it `event.getClientAddress()` returns Caddy rather than the visitor, and the sign-in throttle buckets the whole internet into one key. |
| Static address | The DNS record survives the VM being recreated. |
| `meridian-run` service account | The roles decide what the VM can do. `--scopes=cloud-platform` is only the ceiling. |
| Shielded VM | Secure boot, vTPM and integrity monitoring. Free. |
| Guest attributes | The VM's one way to answer back, with no extra role. |
| `meridian-watch` | Restarts on the image, the domain and `env-*` keys — not on SSH keys or anything else `gcloud` writes to metadata. |

## What you have to do yourself

Four things. Two need a human with a payment method:

```bash
gcloud projects create meridian-prod --name="Meridian"
gcloud billing accounts list
gcloud billing projects link meridian-prod --billing-account=<ACCOUNT_ID>
```

The third is Identity Platform's Email/Password provider and its Web API key,
which cannot be created from `gcloud`. `bootstrap.sh` prints the console link.
Check the console's project picker before enabling anything: it can switch back
to the last project you used, and Identity Platform is easy to turn on in the
wrong one.

The password policy is set through the admin API, because the console has no
screen that can say what the sign-up form promises. The form's rule is "at
least 10 characters, one of them not a letter". Identity Platform's options are
separate requirements (a lowercase letter, an uppercase letter, a digit, a
symbol), and "a digit or a symbol" is none of them. So the policy enforces the
length and `src/lib/domain/account.ts` enforces the rest:

```bash
curl -X PATCH \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "x-goog-user-project: $PROJECT_ID" \
  -H 'Content-Type: application/json' \
  "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT_ID/config?updateMask=passwordPolicyConfig" \
  -d '{"passwordPolicyConfig":{"passwordPolicyEnforcementState":"ENFORCE","passwordPolicyVersions":[{"customStrengthOptions":{"minPasswordLength":10}}]}}'
```

Don't add a character requirement. A policy stricter than the form rejects a
password the form has just marked as acceptable.

Point every account mail at the site's own action page, `/account/action`,
once the domain serves HTTPS. Identity Platform has **one** action URL per
project and links every mail to it — the password reset, the email
confirmation, the email change and its undo — telling them apart only by
`mode` on the query; the page dispatches on it (#324). Left at its default,
the mails link to Google's hosted page, where only the policy applies, so a
reset could set ten letters. The reset form sends the new password through
`POST /api/auth/reset/confirm`, which holds it to the whole rule; the other
three apply their code through `POST /api/auth/action`:

```bash
curl -X PATCH \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "x-goog-user-project: $PROJECT_ID" \
  -H 'Content-Type: application/json' \
  "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT_ID/config?updateMask=notification.sendEmail.callbackUri" \
  -d '{"notification":{"sendEmail":{"callbackUri":"https://meridian.example.com/account/action"}}}'
```

Identity Platform adds `mode`, `oobCode`, `apiKey` and `lang` to that address;
the page reads `mode` and `oobCode`, and a missing or unknown `mode` is a 404.
`/reset`, the address before this one, redirects to `/account/action` with its
query, and a `/reset` link with no `mode` is taken as a reset, so mails already
sent still land. Undo it by setting the old value back,
`https://$PROJECT_ID.firebaseapp.com/__/auth/action`.

While the default is set, a confirmation opened on Google's hosted page
confirms the address in Identity Platform and writes nothing to the store.
The server repairs that copy on the next sign-in, or on `/api/me` within a
minute (`domain/verifiedSync.ts`), so the account is not left "unconfirmed";
a reset opened there is still held only to the policy, which is why the
action URL must be ours.

The mail text is the console's (Identity Platform → Settings → Templates, or
Firebase's Authentication → Templates for the same project). Three templates
carry the four links; check each is on, its sender reads "Meridian", and its
action URL is the one above:

| Template | Sent to | `mode` on its link |
| --- | --- | --- |
| Password reset | the account's address | `resetPassword` |
| Email address verification | the address to confirm — the account's, or a new one before a change | `verifyEmail`, `verifyAndChangeEmail` |
| Email address change | the *old* address, after a change | `recoverEmail` (the undo) |

The confirmation and change mails (#328) are sent from the account page's
banner and Email row, and Identity Platform sends them only for an ID token,
which the server, holding no password at that point, gets by minting a custom
token as the VM's service account and exchanging it. Signing that token needs
the IAM Credentials API and Token Creator on the account itself, which
`bootstrap.sh` grants; on a project bootstrapped before #328, run its two
lines once:

```bash
SA="meridian-run@$PROJECT_ID.iam.gserviceaccount.com"
gcloud services enable iamcredentials.googleapis.com
gcloud iam service-accounts add-iam-policy-binding "$SA" \
  --member="serviceAccount:$SA" --role=roles/iam.serviceAccountTokenCreator
```

Without them "Send again" and "Send confirmation" answer 502 ("Email is
unavailable", with the signing error's words) and the server logs `custom token could not be signed`;
nothing else in the account layer needs either.

The first release needs the Web API key:

```bash
IDENTITY_PLATFORM_API_KEY=AIza... ./deploy/release.sh
```

`release.sh` refuses to deploy without it, because the accounts layer will not
run in production on its in-memory driver — a release that accepted sign-ups
and lost them at the next deploy is a failure discovered by a user, and failing
here is the cheaper place to notice. After that the VM keeps it.

The key is not a secret: it identifies the project and authorises nothing.
Firestore and session cookies authenticate through the service account, with no
key file anywhere.

The fourth is DNS. `provision.sh` prints the address; add an A record for your
domain pointing at it. Caddy asks for the certificate once that resolves, and
`release.sh` will not verify a site that DNS sends somewhere else.

`bootstrap.sh` also creates the Firestore database **in `$REGION`, permanently** —
that location cannot be changed later without exporting, deleting and
reimporting.

Change the project name in `config.sh`, or pass it per-invocation:

```bash
PROJECT_ID=meridian-staging ./deploy/release.sh
```

## The files

| File | Holds |
| --- | --- |
| `config.sh` | Project, region, the VM's names, and the metadata helpers. Sourced by the rest; not run directly. |
| `bootstrap.sh` | APIs, image registry, service account, Firestore. Once per project. |
| `provision.sh` | The static address, the firewall rule and the VM. Re-run to apply changes to `vm/`. |
| `vm/cloud-init.yaml` | The machine's setup: three systemd units. |
| `vm/meridian-vm.sh` | What those units run, on the VM: the env file, Caddy, the watcher. |
| `build.yaml` | One Cloud Build step. Separate from the root `cloudbuild.yaml` because `gcloud builds submit --tag` cannot pass `--build-arg`. |
| `release.sh` | Build the current commit, deploy it, verify it. `--tag` deploys one already built; `--verify` only checks. |
| `warm.sh` | Two scheduler jobs against `/api/overview` and `/api/universe`. |
| `collect.sh` | The hourly chatter collection, and the token it authenticates with. |
| `collect-news.sh` | The 15-minute GDELT news collection, on the same token, and the TTL policies that expire it. |
| `collect-intraday.sh` | The after-the-close intraday collection behind `5D`, on the same token, and the TTL policy that expires it. |
| `collect-politicians.sh` | The twice-daily House PTR collection behind the Politicians tab, on the same token, and the TTL policies that expire it. |
| `schedule-x.sh` | The X poster's schedule: one job, 08:45 and 16:45 New York on weekdays, that dispatches the `post-x.yml` workflow on GitHub. Needs a fine-grained GitHub token (`X_DISPATCH_TOKEN`); see its header and `scripts/README.md`. |
| `import-cloud-run.sh` | One-time: copies a Cloud Run service's environment onto the VM. |

The root `Dockerfile`, `.dockerignore` and `cloudbuild.yaml` are the other half:
the image, what stays out of it, and the push-to-main pipeline.

**The pipeline builds; it does not deploy.** `cloudbuild.yaml` checks, tests,
builds and pushes `:<short sha>`, and stops. On Cloud Run it also deployed a
no-traffic candidate, which was safe because nobody saw it. With one machine
there is no candidate — a deploy from CI would be a deploy to production that
nobody was watching. So releasing stays a deliberate act:

```bash
./deploy/release.sh --tag <short sha>
```

## Rolling back

```bash
gcloud artifacts docker tags list us-central1-docker.pkg.dev/meridian-prod/meridian/meridian-web
./deploy/release.sh --tag <tag>
```

Every release prints the command that undoes it. The previous two images are
still on the machine, so going back one or two is a restart, not a download.

Worth rehearsing once while nothing is wrong. Most of this product's failure
modes originate outside it, so being able to go back to yesterday's image and
watch it fail *identically* is how you establish that an upstream broke and you
didn't.

## The release agent

Main ships itself, within the hour. A scheduled Claude Code session runs
`./deploy/release-agent.sh` every hour; when the VM is not running main's head
it checks that commit on a clean checkout (`npm run check`, `npm run test`),
runs `release.sh`, and reports. If a release fails after reaching the VM, the
agent puts the previous image back with `--tag` and says so. Exit codes are in
the script's header.

**It ships code, never settings.** Every variable `release.sh` would write is
cleared before it runs, so the VM keeps exactly the environment it had. Change a
setting by running `release.sh` yourself, as above.

**It runs as `meridian-release`, an account that can only release.** A custom
role (`meridianRelease`) lets it read the VM, write its metadata and read its
guest attributes, and list the project's buckets, which `gcloud builds submit`
does to confirm its upload bucket belongs to the project. Beside that: Cloud
Build Editor and Service Usage Consumer on the project, Storage Admin on the
`<project>_cloudbuild` bucket alone, Artifact Registry Reader on the image
repository, Logs Viewer for the release's error check, and Service Account User
on the two accounts it starts things as — `meridian-run` for the VM and the
Compute Engine default account for the build. Reading the VM means it can read
the VM's metadata, which holds the app's settings, so treat its key as a secret
of that rank.

```bash
gcloud iam service-accounts keys create release-key.json \
  --iam-account=meridian-release@$PROJECT_ID.iam.gserviceaccount.com
```

The key goes into the Claude Code environment as `MERIDIAN_RELEASE_KEY`, the
file's contents exactly as written, and the file is deleted. Revoke it with
`gcloud iam service-accounts keys delete`, which stops the agent at its next
run with exit code 2.

`.claude/settings.json` allows the two commands the agent runs, and only those,
without a permission prompt, because a session nobody is watching cannot answer
one. Run it by hand to see what it would do:

```bash
PROJECT_ID=meridian-prod ./deploy/release-agent.sh --check
```

## Turning on billing — Meridian Plus

Meridian has two tiers, Free and Plus, $2 a month or $20 a year (owner, 4–8
December 2026). Production runs with **no Stripe keys**, and therefore with
nothing gated and `/api/billing/*` answering 404, until the owner adds them
(#358). Test-mode keys first — `SETUP.md` has the dashboard steps and the
round trip to check — then live.

```bash
STRIPE_SECRET_KEY=sk_live_... STRIPE_WEBHOOK_SECRET=whsec_... \
STRIPE_PRICE_PLUS_MONTHLY=price_... STRIPE_PRICE_PLUS_YEARLY=price_... \
./deploy/release.sh
```

All four or none: `release.sh` refuses a partial set. Each becomes a metadata
key, `env-STRIPE_SECRET_KEY` and so on, like every other variable;
`SITE_URL` needs nothing, the VM derives it from the domain. A set
`STRIPE_PRICE_PRO` is retired — the app logs it and ignores it — so export it
empty once to remove it.

The webhook endpoint to register in the Stripe dashboard is
`https://<your domain>/api/billing/webhook`, subscribed to exactly four event
types: `customer.subscription.created`, `.updated`, `.deleted`, and
`customer.updated`. Its signing secret is what `STRIPE_WEBHOOK_SECRET` holds,
and it is the whole of that endpoint's authentication. Test mode and live mode
have separate endpoints, separate signing secrets and separate price ids:
switching to live replaces all four values.

`POSTER_TOKEN` (the X poster's entitlement while billing is on) is set the
same way, `POSTER_TOKEN=<32+ characters> ./deploy/release.sh`, and the same
value is the GitHub Actions secret `POSTER_TOKEN` (`scripts/README.md`).

**To see Plus before Stripe is set up**, name your account:
`PLUS_PREVIEW=you@example.com ./deploy/release.sh` (comma-separated for more
than one). Signed in as a listed address that is verified, you are answered as
if billing were on, and a "Preview" chip in the bottom-left corner picks the
state — Free, Plus, Trial, Past due, Plus ended, Visitor, the launch offer on
or off. Nobody else's answers, headers or cookies change, every answer the
preview changes is `private, no-store`, and nothing is written to your
account. The app logs how many addresses are set at start, never which.
`PLUS_PREVIEW= ./deploy/release.sh` removes it. Nothing caches in front of the
VM: Caddy proxies and compresses, and the Cloudflare record is DNS-only.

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

**It authenticates.** The site serves a public terminal, so nothing in front of
it is checking callers and the route has to. A shared secret in a header,
compared in constant time, is the proportionate control for an endpoint whose
worst case is a stranger making us re-fetch two public JSON feeds; the full
reasoning, including why not OIDC validation, is in
`src/lib/server/history/config.ts`. Unset in production, the route refuses — a
forgotten variable fails shut.

**It is idempotent, so retries are free.** The snapshot is keyed by its hour and
the series append replaces a point at an hour it already holds. A scheduler
retrying a request whose response was lost changes nothing, which is what makes
`--max-retry-attempts=3` safe to set.

Cloud Scheduler's first three jobs are free. The warmers use two; this is the
third.

### Running the collectors from a cloud session

The `meridian-jobs` service account holds Cloud Scheduler Admin (create, update, pause
and delete jobs), Cloud Datastore Index Admin (enable Firestore TTL policies), and the
older Job Runner and Viewer roles. It has no Compute access, so it cannot read the VM's
metadata. Two variables stand in for what the scripts would read from there:

| Variable | Value |
| --- | --- |
| `INGEST_TOKEN` | the token in force; optional when the caller can read `meridian-ingest-token` from Secret Manager (checked before VM metadata), otherwise pass `"$MERIDIAN_INGEST_TOKEN"` (same value as the VM's `env-INGEST_TOKEN`) |
| `DOMAIN` | `meridianstock.app`; otherwise the scripts read `meridian-domain` from the VM |

```bash
unset CLOUDSDK_AUTH_ACCESS_TOKEN          # otherwise it overrides the activated key
export CLOUDSDK_CONFIG="$(mktemp -d)"     # a scratch config, removed afterwards
keyfile="$(umask 077; mktemp)"
printf '%s' "$MERIDIAN_JOBS_KEY" >"$keyfile"
gcloud auth activate-service-account --key-file="$keyfile"; rm -f "$keyfile"
INGEST_TOKEN="$MERIDIAN_INGEST_TOKEN" DOMAIN=meridianstock.app \
  PROJECT_ID=meridian-stock-dashboard ./deploy/collect-news.sh
gcloud auth revoke --all; rm -rf "$CLOUDSDK_CONFIG"
```

With `INGEST_TOKEN` supplied (or read from Secret Manager), `collect.sh` treats it as
already in force: it neither compares it with the VM nor writes it there. The release
key cannot enable TTL policies or view Scheduler jobs.

### The news collection

`collect-news.sh` is the same kind of job for the second stored dataset:
`POST /api/ingest/news` every fifteen minutes (five past each GDELT slot), round
the clock, with the token `collect.sh` keeps — it reads that token and never
mints one, so run `collect.sh` first. Each run reads the GDELT files newer than
its cursor, at most eight; the design is `design/gdelt-news.md`.

It also enables Firestore **TTL policies** on `expireAt` for `newsCompanies`
and `newsSlots`, which is what expires stored news after fourteen days with no
prune job of ours. That is the one thing to run once after the release that
ships it:

```bash
./deploy/collect-news.sh          # the TTL policies and the job
./deploy/collect-news.sh --now    # one run, and its report
```

It is idempotent like everything else here, and so is the route: every write
is a merge keyed by article, so `--max-retry-attempts=1` is safe. It is the
**fourth** scheduler job, so it costs $0.10 a month — accepted by the owner.
Firestore cost: about 1,700 writes a day and at most a few hundred TTL deletes,
inside the free tier beside the chatter history's ~2,000 writes.

### The intraday collection

`collect-intraday.sh` is the third: `POST /api/ingest/intraday` at 16:20 and
20:20 New York time, Monday to Friday — one job, two times, in
`America/New_York` so it follows daylight saving. Each run stores the session
Nasdaq's chart feed is serving once it has closed: the index funds, the S&P 500
and up to a hundred recently opened names, as fifteen-minute closes in one
document per session (`domain/intraday.ts`). The 20:20 run reads only what the
first one missed. Same token, read never minted, so `collect.sh` first.

```bash
./deploy/collect-intraday.sh          # the TTL policy and the job
./deploy/collect-intraday.sh --now    # one run, and its report
```

Idempotent like the others — a rerun merges the same closes. It is the
**fifth** scheduler job, $0.10 a month. A full run is ~520 Nasdaq requests over
~85 seconds at six a second, under the shared gate; Firestore is one or two
~100 KB writes a day and a TTL delete per session.

### The congressional trades collection

`collect-politicians.sh` is the fourth: `POST /api/ingest/politicians` at 08:20
and 20:20 New York time, every day. Each run makes a conditional GET of the
House Clerk's yearly index (and the previous year's from January to June),
reads at most forty new periodic transaction reports, oldest first — the
electronic ones parsed, the paper ones listed and never transcribed — and
writes filings, then the month and member packs, then its ledger
(`domain/congressArchive.ts`, `design/politicians.md` section 8). A run that
finds nothing new is one request and writes nothing. Same token, read never
minted, so `collect.sh` first.

It also enables Firestore **TTL policies** on `expireAt` for
`congressFilings`, `congressMonths`, `congressMemberYears` and
`congressMembers`, which expire filings six months after their filing date
(the owner's decision); `congressLedger` has no `expireAt` and needs no
policy. Run it once after the release that ships it, then backfill the six
months:

```bash
./deploy/collect-politicians.sh             # the TTL policies and the job
./deploy/collect-politicians.sh --backfill  # runs until the backlog is empty (~7 runs)
./deploy/collect-politicians.sh --now       # one run, and its report
```

Idempotent like the others: a filing is keyed by the Clerk's `DocID` and a pack
is rebuilt from its filings, so a rerun writes the same documents. It is the
**sixth** scheduler job, $0.10 a month. The Clerk sees 1–3 requests a normal
run and at most forty PDFs at two a second; Firestore under thirty writes a
day, a few hundred during the backfill.

### The X poster's schedule

`schedule-x.sh` is the **seventh** scheduler job, $0.10 a month. Unlike the
others it does not call this site: it POSTs to GitHub's workflow-dispatch API
to start `.github/workflows/post-x.yml` (the poster runs on a GitHub runner,
not the VM), at 08:45 and 16:45 New York time, weekdays, with
`scheduled=true` so the run is the schedule's and not a manual one. It
replaced GitHub's own cron, which started Monday 7 December 2026's runs 5 to 8
hours late and skipped the morning ones (owner, 8 December 2026: "Go with
google cloud scheduler entirely"). The only secret is a fine-grained GitHub
token (this repository, Actions: Read and write), held in the job's
`Authorization` header; it expires, and posting stops when it does. The
token's steps are in the script's header. Without `X_DISPATCH_TOKEN` the job
is created paused.

### The daily scrape

Not a scheduler job: the app runs it itself at 06:20 New York time
(`src/lib/server/scrape.ts`); a morning the VM is down for, or restarting
through, is skipped, and nothing runs after a release. It is not a Cloud
Scheduler job because the free tier's three are already spent. Nothing to deploy beyond
the release: it is on whenever `NODE_ENV=production`, as the container sets.
`SCRAPE_SCHEDULE=off` in the VM's environment stops it;
`POST /api/ingest/scrape` with the ingest token runs it by hand (202, or 409
while one runs). It writes the `scrapeRuns` collection, a few documents a run,
overwritten in place, with no TTL policy.

### The daily product metrics digest

Not a scheduler job: the app buffers daily product metrics into
`metricsDaily/{YYYY-MM-DD}` (Pacific Time) and schedules its own 08:00
`America/Los_Angeles` email digest (`src/lib/server/metrics/digest.ts`), with
startup catch-up when the VM restarts after 08:00 PT and idempotency via
`emailedAt`.

`release.sh` manages `METRICS_SMTP_USER`, `METRICS_SMTP_PASS`,
`METRICS_EMAIL_TO`, `METRICS_DIGEST_SCHEDULE`, and `METRICS_EXCLUDE_EMAILS`
(and `release-agent.sh` clears them before releasing so stray agent env vars
never reach production). Set both `METRICS_SMTP_USER` and `METRICS_SMTP_PASS`
(a 16-character Gmail App Password over TLS 465; GCE blocks port 25) or leave
both unset: `release.sh` refuses partial SMTP configuration and deploys cleanly
when both are unset, keeping metrics collection active with email delivery off.

```bash
# Enable daily digest emails on the VM
METRICS_SMTP_USER=you@gmail.com METRICS_SMTP_PASS='xxxx xxxx xxxx xxxx' ./deploy/release.sh

# Dry-run yesterday's (or a specific day's) digest without sending email (works even without SMTP)
curl -X POST -H "x-ingest-token: $INGEST_TOKEN" \
  "https://meridianstock.app/api/ingest/metrics-digest?dryRun=1&date=2026-05-10"

# Send immediately (add &force=1 to re-send a day already stamped with emailedAt)
curl -X POST -H "x-ingest-token: $INGEST_TOKEN" \
  "https://meridianstock.app/api/ingest/metrics-digest?date=2026-05-10"
```

## Moving a Cloud Run deployment

For a project that was deployed before the move. A fresh one skips this.

```bash
./deploy/bootstrap.sh                              # enables Compute, grants the new role
DOMAIN=meridian.example.com ./deploy/provision.sh
./deploy/import-cloud-run.sh                       # copies its environment onto the VM
./deploy/release.sh                                # deploys; stops at the DNS check
# point the domain's A record at the VM
./deploy/release.sh --verify
./deploy/warm.sh && ./deploy/collect.sh && ./deploy/collect-news.sh   # repoints the scheduler jobs
./deploy/import-cloud-run.sh --delete
```

The import copies the ingest token, so the scheduler keeps working throughout.
In Stripe, edit the existing webhook endpoint's URL rather than adding a new
endpoint: an edited endpoint keeps its signing secret, a new one needs
`STRIPE_WEBHOOK_SECRET` set again. Cloud Run keeps serving until DNS moves, so
the switch costs no more than the time Caddy takes to get its certificate.

## Traps

Each of these fails quietly rather than loudly.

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
  after the database is created.
- **Changes to `vm/` apply at the next boot.** `provision.sh` sends the new setup
  but does not reboot unless you pass `--restart` — about a minute of downtime.
  Releases, environment variables and the domain apply immediately; only the
  machine's own setup waits.
- **Point DNS before asking for a certificate in anger.** Caddy retries a failed
  issuance with backoff, and Let's Encrypt rate-limits failed validations, so a
  VM given a domain that does not resolve to it yet will take longer to come
  good after DNS is fixed than one given the domain afterwards. That is why the
  first `provision.sh` above runs without `DOMAIN`: it reserves the address,
  you add the A record, and the domain goes on only once a public resolver
  returns it, for example
  `curl -s 'https://dns.google/resolve?name=meridian.example.com&type=A'`.
  A local resolver can still be caching the old answer, so ask a public one.
  On Cloudflare, set the record to "DNS only": a proxied record answers with
  Cloudflare's addresses, and the certificate challenge never reaches the VM.
- **A bad `SITE_URL` deploys cleanly.** The billing layer reads it on the first
  checkout, not at start, so the app comes up healthy and breaks the one page
  that takes money. `release.sh` checks the scheme before writing it.
- **The default network allows SSH from anywhere.** `provision.sh` opens 80 and
  443 only, but a project's `default` network ships with `default-allow-ssh`.
  Nothing in `deploy/` uses SSH; deleting that rule closes port 22 entirely.
