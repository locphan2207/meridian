# `scripts/`

Four drivers that run the real thing, and the X poster. None is part of `npm run build`, and that
is the point — each catches something the build cannot see, or produces something
the build does not.

## What each one is for

| Script | Command | Proves / produces |
| --- | --- | --- |
| `api-check.mjs` | `npm run check:api` | The routes and the upstreams still answer the way the adapters believe they do — including that five of the map's tiles agree with Nasdaq's own quote page for the session they are coloured by, and that the one-session chart read the `5D` collection stores states its close and downsamples to a whole session. |
| `house-check.mjs` | `npm run check:house` | The House Clerk's index still parses and its newest electronic PTRs still read: rows equal to each filing's `Filing Status` lines, and a readable filer block. `--count=N` reads N (default 20). |
| `ui-check.mjs` | `npm run check:ui` | The app actually renders, in a real engine, in the states a user hits. |
| `design-snapshot.mjs` | `npm run design:snapshot` | Captures of every view plus a resolved token dump — what the product currently looks like. |
| `plus-shots.mjs` | `npm run plus:shots` | The product shots a locked Plus feature's showcase frames, from fictional example data, written to `static/plus/` and committed. See *The Plus screenshots* below. |
| `brand-images.mjs` | `npm run brand:images` | The link card (`static/og.png`, 1200×630) and the favicon's tile at 180, 192 and 512 (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`), drawn from `/dev/brand/{og,icon}` in the app's own Logo, fonts and tokens, and committed. Rerun when the mark, a font or `--desk`/`--panel`/`--accent` changes. Same `PLAYWRIGHT_ROOT` and `CHROME_PATH` as `check:ui`; port `BRAND_IMAGES_PORT`, default 5188. |
| `post/run.mjs` | `npm run post:x` | Meridian's posts to X, one a day: a large company's statement once its 10-Q lands, else at the close the map on a big index day or the Signal Read on the stock Reddit mentions most. Run by `.github/workflows/post-x.yml`, which Cloud Scheduler starts on a schedule. See *Posting to X* below. |

## Why they exist at all

`npm run check` typechecks. `npm run test` proves the pure functions in
`$lib/domain/`. `npm run build` proves it ships. Between them they still miss
the two failures this project keeps hitting:

**An upstream renaming a field is invisible to a stub.** A test that supplies
its own payload agrees with itself by construction. Only a live call notices
that `primaryData.lastSalePrice` became something else — so `check:api` loads
the app's own modules through Vite, with the same `$lib` aliases and the same
runes, and puts them on the wire. It asserts *shapes*,
never values: every value here is a real market figure and will be different
tomorrow.

**An infinite rune loop is not a type error.** All the other checks passed for a
long stretch while the app threw `effect_update_depth_exceeded` on every page
load, because that defect does not exist until something renders. `check:ui` is
the check that catches it, in about a second.

## `check:ui` asserts states, not pixels

A screenshot diff would fail every time a price moves, which here is always. So
the assertions are about which of three answers a panel is giving:

```
pending           → a skeleton
settled and empty → an em dash, or a stated absence
failed            → an ErrorPanel
```

Those are stable across sessions, market hours and price moves — and confusing
two of them is precisely the defect class this codebase keeps finding. The
`pending` and `error` suites manufacture the second and third states with
`page.route`, because a loopback dev server otherwise settles far too quickly
for the loading window to be observable.

Seventeen suites: `baseline`, `pending`, `error`, `responsive`, `phone`,
`tablet`, `targets`, `short`, `news`, `interactions`, `macroOwnership`,
`extended`, `chartExtended`, `dayMove`, `auth`, `contrast`, `a11y`.

`targets` measures every control's hit area — the press, found by hit-testing
outward from its centre, not its box — on the terminal, the screener and Macro
at 1440 (24×24, WCAG 2.2) and at 820 and 390 (44×44, touch), signed out and
signed in. A link inside a sentence is exempt; anything else smaller carries
`data-target-exempt` with its reason beside it.

`responsive` opens one route at seven widths; `phone` (390) and `tablet` (820)
open every route and every drawer panel at one. All three assert that nothing
scrolls sideways, and they measure it per scroll container rather than on the
document — `AppFrame` is `overflow: hidden` and each view scrolls inside itself,
so a table running past the right edge of a phone never changes
`document.scrollWidth`. Deliberate horizontal scrollers opt out with
`data-sideways` in the markup. The same frame is why `responsive` and `tablet`
also assert that nothing is *clipped* past the window's right edge: a row too
wide for the window is cut off by the frame rather than scrolled, and the
screener's header sat off the right of every tablet that way under a green run.

```bash
npm run check:ui                    # every suite
npm run check:ui -- --only=pending  # one of them
npm run check:ui -- --shots         # also write PNGs to /tmp/meridian-ui/
```

## `design:snapshot` is a producer, not a check

The other three answer yes or no. This one writes `design/current/` — a capture
of every view at the width it was drawn for, plus every design token resolved
from the running app, plus a manifest naming each file.

It exists because the alternative failed. The design bundle used to carry fifteen
hand-captured screenshots of an HTML prototype; they were accurate the day they
were taken and wrong within a release, and by the time anyone looked again four
of them showed a chart, an app frame and a status chip the product no longer had.
A reference that drifts is worse than none, because it still reads as
authoritative.

So the current look is generated and gitignored — you re-run it, you never edit
it, and it cannot disagree with the product because it *is* the product.
`design/README.md` keeps the other half: the intent a screenshot was never able
to carry.

```bash
npm run design:snapshot                    # AAPL, into design/current/
npm run design:snapshot -- --bundle        # also write BUNDLE.md — see below
npm run design:snapshot -- --symbol=NVDA
npm run design:snapshot -- --out=/tmp/look
npm run design:snapshot -- --port=5173     # capture the dev server you already have open
```

`--bundle` writes `BUNDLE.md`: a brief stating what the reader is looking at,
then the resolved token table, then `design/README.md` inlined whole. It exists
because "which of these do I attach, and what do I say about them?" is a question
worth answering once instead of every time — attach that one file plus the
captures the work touches. Images stay separate; a design tool wants them as
images, and base64-inlining thirteen screenshots would produce megabytes of text
no reader benefits from.

It starts its own server on 5199 — away from Vite's 5173, so a run never
collides with a dev server you have open — and stops it afterwards. Point
`--port` at a server that is already up and it captures that one instead,
leaving it running: it only ever stops what it started.

The token dump is enumerated from the live stylesheet rather than a list kept in
the script, so a token added to `tokens.css` appears in the next snapshot without
anyone remembering to add it.

## The Plus screenshots: `plus:shots` is a producer too

A locked Plus feature is a showcase: what it is for, and pictures of it in a
browser window and a phone (owner, 11 December 2026: "the pictures that is like
a product advertisement screenshots"; `src/lib/plus/PlusShowcase.svelte`, and
which two pictures each surface pairs in `src/lib/data/plusShowcase.ts`). The pictures are
not drawn by hand: they are the app's own components, drawn from the fictional
data in `src/lib/data/samples.ts` (Example Corp, `EXMPL`; made-up holders,
insiders and House members; a 2029–2031 sample year; no publisher credited) on
the dev-only page `/dev/plus-shots/{shot}`, and photographed by this script.

```bash
npm run plus:shots
# PLAYWRIGHT_ROOT=/path/to/dir-with-playwright-core CHROME_PATH=/opt/pw-browsers/chromium npm run plus:shots
```

It starts `vite dev` on port 5187 unless one already answers there
(`PLUS_SHOTS_PORT`), takes a desktop shot (a drawer's width for the three
tabs, a workspace's for the three views) and a phone shot at 390 of each
feature at twice the pixels, each cut to its frame's shape — 16:10 from the
top of the feature for the browser window, 390×800 for the phone's screen —
encodes them as WebP in the browser (no image library to install), and writes:

- `static/plus/{earnings,flow,ownership,holders,notes,macro,politicians,member}-{desktop,phone}.webp`
  (`holders` is the Ownership tab's 13F register, the Ownership showcase's phone)
- `src/lib/data/plusShots.json`, each picture's size, so the `<img>` reserves its box.

Run it after a design change to any of those features, or a change to the
sample, look at the pictures, and commit them with the change. Nothing checks
that they are current; `check:ui` checks only that each showcase frames both
and that they load.

### Playwright is not a dependency

`playwright-core` is a browser harness no build, test or deploy path needs, and
pinning it into `package.json` would make every `npm ci` pay for it — including
the container that only ever runs `vite build`. The driver resolves it at
runtime and prints a one-line install if it is missing.

## Cost, and where they run

`check:api` spends ~200 real requests across the sources, none of which publishes
a rate limit — about forty of them are the map: State Street's twelve holdings
files and Nasdaq's twenty-six batch quotes. About fifteen are Overview's company profile —
Nasdaq's profile, the SEC's submissions record and two Wikidata queries each
for INTC, AAPL and SPY, Wikipedia's summary of the Intel and Apple articles,
and one logo from Commons. Wikidata's query service
does publish its limits (five concurrent queries, a minute of query time a
minute, an address) and the run stays far inside them. That is why it is deliberately **absent from `cloudbuild.yaml`** and runs
nightly instead: per-build, in parallel, it would be a rate limit you inflict on
yourself.

`check:house` is ~22 requests to the Clerk, at its gate of two a second. The
parser depends on one generator's template, and a change to it shows up here
as filings that fail their self-check — not as wrong rows.

Run them before a release, and after any change under `$lib/server/sources/`.

## The intraday collection, by hand

`POST /api/ingest/intraday` is not in any driver: it writes, and the session it
stores is whichever one Nasdaq's feed is serving, so a check could only ever
see one. Run it against `npm run dev` (memory driver, no token needed off
production) with `?limit=25` for the funds and the ten heaviest names, or with
no limit for the whole population (~520 requests, ~85 seconds); the report
carries the session, the counts, the gaps and the document's size. A second run
reads one name and writes nothing. Past sessions cannot be read, so showing a
full `5D` locally means answering `/api/bars/{SYM}/sessions` with fixtures via
`page.route`, the way the `pending` and `error` suites manufacture their states.

## Posting to X

`post/run.mjs` posts to Meridian's X account, fully automatically (owner, 3
December 2026), from `.github/workflows/post-x.yml` — a GitHub runner, not the
VM, which has no browser and no room for one. Google Cloud Scheduler only
*starts* that runner, at 08:10, 08:45, 16:10 and 16:45 New York time on weekdays
(`deploy/schedule-x.sh`, "The schedule" below). It reads the public site like
any reader: `/api/*` to decide what to post, and the page whose share card it
attaches, opened in Chromium on New York's clock, Share pressed, **Copy
image** pressed, the PNG taken off the clipboard. The card is the one the
owner designed for X (`src/lib/share/`); nothing is drawn for the bot.

| Kind | When (New York) | What | Card |
| --- | --- | --- | --- |
| flow | weekdays 08:00–20:00, first | a $50B+ company's quarter, once the 10-Q for the quarter it just reported is filed (within five days) | the Earnings flow |
| map | weekdays 16:05–19:30, if nothing was posted and SPY moved ±1.5% or QQQ ±2.0% today | breadth, best and worst sector, Fear & Greed, only when the moves are today's | the map |
| signals | weekdays 16:05–19:30, if nothing was posted on any other day | the $10B+ stock Reddit mentions most, not posted in a week: its stance, then every check by side (bullish, bearish, neutral, no data); no Reddit count; only on a session day | Signals |

Every rule and every word is `src/lib/domain/socialPost.ts`, tested. The link
goes in a reply, since X shows a post with a link to fewer people. At most one
post a day (with its reply; owner, 4 December 2026), and **earnings first**
(owner, 4 December 2026: "I don't like the House trade. I think House trades
are late reports, and it's not driving attention. Earnings do."): a large
company's statement posts whenever one is there, in any run. With nothing
posted by the close, the 16:10 run — right after the close (owner, 8 December
2026) — posts the day's fallback once SPY's and QQQ's moves are both dated to
today, and the 16:45 run posts it if they were not yet (owner, 4
December 2026: "we should post market map when the SP500 or NASDAQ has a very
big move day. If not, we check stock signal."): the map when today's session
moved SPY 1.5% or more, or QQQ 2.0% or more, either way — the two funds the
map card's header prints, read from `/api/snapshots` and counted only when
dated to today's close — else the Signal Read (`indexDay`, `mayPost`). A move
that cannot be read is not a big day. A fallback with nothing to post (no
complete read in five names; moves not dated today, as on a holiday) posts
nothing that day, never the other kind. Weekends post nothing. House trades are no longer posted;
the site's Congress feed is unchanged. What was posted is `posted.json` on the
`social-state` branch, written after every post, so nothing is posted twice.
The earnings flow finds who reported through `GET /api/reports/[date]`, one day
of Nasdaq's earnings calendar, the read the Earnings tab's history already
makes.

```bash
npm run post:x -- --dry-run --force                       # flow, then today's fallback, ignoring the hours
npm run post:x -- --dry-run --force --only=map            # one kind, whatever today's fallback is
npm run post:x -- --dry-run --force --manual              # a manual run: one post, whatever today's count
npm run post:x -- --card=flow:/terminal/MSFT/earnings     # one card, into out/
```

### Why it runs on GitHub Actions, not the VM

A GitHub Actions run is a fresh Linux machine that GitHub starts for the job,
runs the workflow's steps on, and deletes when they finish — a few minutes,
nothing kept between runs but what the run saves back. That is the shape of
this job, and three things put it there rather than on the VM:

1. **The cards need a real browser.** A share card is drawn by the page: its
   colours are the design tokens the page resolves, its text is measured in
   the page's own fonts (`src/lib/share/`), and Copy image turns that into the
   PNG. The only way to post exactly what a reader would copy is to open the
   page in Chromium and press the button. The VM runs no browser, and adding
   one would put ~400 MB on its image and a few hundred MB of memory on a 2 GB
   machine that already holds the price store and the caches. Re-drawing the
   cards on the server instead would be a second copy of every card to keep in
   step with the first.
2. **The minutes are cheap there.** About two runs of three minutes a
   weekday fit inside a private repository's free monthly minutes. (What
   *starts* the run is not GitHub's cron: see "The schedule" below.)
3. **The X keys stay off the public server.** The app's OAuth 2.0 keys and
   the account's refresh token live in the repository's Actions secrets and,
   sealed, on the `social-state` branch — never on the machine that serves
   meridianstock.app.

What it costs: the dispatch runs from `main`, and the poster reads the public
site, so a site that is down posts nothing. If the project ever leaves GitHub,
the job moves with `scripts/post/run.mjs` unchanged: any machine with Node,
Chromium and a timer can run it.

### The schedule: Google Cloud Scheduler, not GitHub's cron

GitHub documents scheduled workflows as best-effort, and they were not good
enough: on Monday 7 December 2026 it never started the 08:45 and 09:45 runs
and started the 16:40 and 17:40 ones at 22:10 and 01:54, hours after the
poster's own hours (so each rightly posted nothing); Friday's close run was
about five hours late (owner, 8 December 2026: "Go with google cloud scheduler
entirely"). `post-x.yml` therefore has no `schedule:`. One Cloud Scheduler job,
`meridian-post-x`, calls GitHub's workflow-dispatch API with `scheduled=true`
at **08:10** and **08:45** (the morning's earnings runs), **16:10** (the close,
right after it: flow, else the day's fallback once both index moves are today's)
and **16:45** (its backstop) New York time, Monday to Friday — one cron,
`10,45 8,16`. The runner still does all
the work; Scheduler only starts it, and fires to the minute.

`scheduled=true` means the run behaves as the cron did: `--manual` is not
passed, so it posts at most the day's one. A run started by hand (Actions → Run
workflow) leaves *scheduled* unticked and is the manual run described below.

Create or update the job with `./deploy/schedule-x.sh` (`--off`, `--on`,
`--now` pause, resume and start one real run). It needs a GitHub token that may
start workflows:

1. github.com → **Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token**.
2. Repository access: **Only select repositories** → `locphan2207/meridian`.
3. Repository permissions: **Actions: Read and write**, nothing else.
4. Choose an expiry. **Posting stops when the token expires** (the dispatch
   answers 401): note the date and make a new token before it.
5. `X_DISPATCH_TOKEN=github_pat_… ./deploy/schedule-x.sh`, then
   `./deploy/schedule-x.sh --on` if the job was created paused. Or, without
   the variable, the job is created paused and the token is added in the
   Cloud console: Cloud Scheduler → `meridian-post-x` → Edit → Configure the
   execution → Headers → `Authorization` = `Bearer <token>` → Update → Resume.
   Re-running the script without the variable leaves that header alone.

A dispatch the runner never starts (GitHub down) is retried by Scheduler up to
three times; a double start is harmless, since runs queue one at a time and
the record makes the second a no-op.

### Drafts, posted by hand (how it runs today)

Until the X account is approved (below) nothing is posted (owner, 3 December
2026: drafts first, the API later). The drafts are delivered to a **Discord channel** instead: each is
two messages, sent by "Meridian draft · map" (or `flow`, `signals`) — the post's text with its card attached, then the reply, its link
preview suppressed. Each message is exactly what goes into X, so the post is:
save the image, copy the first message into a new post with it, post, then
copy the second as a reply. A draft sent is recorded on `social-state` like a
post, so it arrives once, and the one-a-day cap holds for drafts too. A run with nothing to post sends nothing.

Setting it up is one secret:

1. In Discord, on the channel the drafts should land in: **Edit Channel →
   Integrations → Webhooks → New Webhook**, then **Copy Webhook URL**. It reads
   `https://discord.com/api/webhooks/…`. A server invite (`discord.gg/…`) is
   not a webhook and the run refuses it by name.
2. In the repository's **Settings → Secrets and variables → Actions**, add the
   secret `DISCORD_WEBHOOK_URL` with that URL. Anyone holding it can post to
   the channel, so it is a secret, never a variable or a file.
3. Run **Actions → Post to X → Run workflow** with *dry run* unticked and
   *force* ticked: whatever has data right now arrives in the channel.

Without the secret a run is a plain dry run: its page under **Actions → Post
to X** lists the drafts, text and reply, its `drafts` artifact holds the
cards, and since nothing is recorded a later run can draft the same post again.
Every run, whatever it sends, keeps that page and artifact.

Once the account is approved, the webhook stays useful: each post's link is sent to
the channel as it goes out.

### The poster's token: `POSTER_TOKEN` (Meridian Plus)

The Flow is Meridian Plus while billing is on (`design/plus.md` §3): the
statement behind `/api/income` answers a `402` to a reader who is not
entitled, and `/api/earnings` answers a locked body (marks for Signal Read
and the chart, never the history a post is written from). The poster has no
account, so it carries a token instead:

1. Make a random value of at least 32 characters (`openssl rand -hex 32`); a
   shorter one is logged by the server and treated as unset.
2. Put it on the VM: `POSTER_TOKEN=… ./deploy/release.sh` writes the metadata
   key `env-POSTER_TOKEN`, and the VM restarts the app with it
   (`deploy/README.md`).
3. Add the same value as the repository secret `POSTER_TOKEN` (**Settings →
   Secrets and variables → Actions**). `post-x.yml` passes it to the run step.

The run sends it as `x-meridian-poster` on its own reads and, in the browser
that copies the card, only on this site's `/api/**` requests — never to the
fonts and images the page loads from other hosts. The server honours it on
`GET` and `HEAD` only, for the earnings, ownership, macro and Congress reads
and never notes or lists, and answers them `private`. Each run says at start
which state it is in — `billing off — nothing gated`, `billing on,
POSTER_TOKEN set`, or `billing on, POSTER_TOKEN unset — flow posts will be
refused` — and a Flow candidate refused for the token is skipped with that
reason, as any other failed read is. While billing is off (no Stripe keys)
nothing is gated and the token changes nothing.

### Turning it on

X's API is pay-per-use: credits bought in advance in console.x.com, spent per
request. On 4 December 2026 a post was $0.015 and a post with a link $0.20 —
so each post here, whose reply carries the link, is about $0.22. At one post a day that is about $0.22 a day, ~$5 a month of
weekdays. The console
has the current prices and a spending limit; set one.

X turned OAuth 1.0a off for apps created from 1 December 2026, so the poster
signs in with **OAuth 2.0** (`src/lib/domain/xAuth.ts`): the account approves
the app once, and every run trades a refresh token for a two-hour access token
and keeps the next refresh token, sealed, as `x-token.json` on `social-state`.
Approving is a tap on X's page from a phone; nothing is run by hand (owner, 4
December 2026).

1. In **console.x.com**, create an app. Under **Keys & Tokens → User
   authentication settings → Set up**: permissions **Read and write**, type
   **Web App, Automated App or Bot**, website `https://meridianstock.app`, and
   the callback `https://meridianstock.app/api/x/callback` (X takes several:
   add `http://127.0.0.1:8789/callback` too if the terminal route below may
   ever be used). Save, and copy the **OAuth 2.0 Client ID and Client
   Secret** — shown once.
2. In the repository's **Settings → Secrets and variables → Actions**, add the
   secrets `X_CLIENT_ID` and `X_CLIENT_SECRET` (and `DISCORD_WEBHOOK_URL`, if
   it is not there yet).
3. Run **Actions → Approve X → Run workflow**. The link to X's approval page
   arrives in Discord (and on the run's page): sign in to X **as the account
   that should post** and tap **Approve** within ten minutes. X sends the
   browser to the site's `/api/x/callback`, which holds the code for the
   runner and no keys; the runner trades it, keeps the refresh token on
   `social-state` and says in Discord which account it approved — "X approved
   as @handle. Posting can start." To sign in again later (another account, a
   revoked app, a lost chain), run it again: the new token replaces the kept
   one. It needs no `X_REFRESH_TOKEN` secret, and one left from the terminal
   route would win over its token, so delete that secret.
4. **That is the switch: approved is on.** From the next run the poster posts
   to X instead of sending drafts to Discord. For a first post now, run
   **Actions → Post to X → Run workflow** with *dry run* unticked (and *force*
   ticked to ignore each kind's hours; *only* names a kind to post it whatever
   the day's fallback is). The schedule posts one a day; each manual run posts
   one more, whatever the day's count, every other rule holding (a manual
   post before the close means no scheduled fallback that day). To stop posting at once, add the
   repository **variable** `X_POSTING` = `off`: drafts go to Discord again,
   and the kept token is left alone. Delete the variable to start again.
5. *The terminal route*, if a machine with a browser is to hand instead: in a
   checkout (Node 22.18 or newer, nothing to install),
   `node scripts/post/x-authorize.mjs`; approve on the link it prints, and save
   the refresh token it prints as the secret `X_REFRESH_TOKEN`. A new secret
   wins over the kept token.
6. In the X account's settings, label it **automated** and name the account
   that runs it, as X's rules ask of an account that posts by itself. Put
   "Not investment advice" in its bio: a Signal Read is a summary of checks,
   not a recommendation.

The schedule is the Cloud Scheduler job, which dispatches `main`, so it
starts once this is merged and `deploy/schedule-x.sh` has run. A run that cannot copy a card posts nothing for that card. A `401`,
`402` (no credit left), `403` or `429` from X — or a `401`, `403`, `404` or `429` from the Discord
webhook — stops the run, and a failed run is a red ✗ in Actions.
