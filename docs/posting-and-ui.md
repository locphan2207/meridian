# Posting to X & Recurring UI Patterns

> Moved from `CLAUDE.md` during agent file cleanup. See [AGENTS.md](../AGENTS.md) for the summary and rules.

## Posting to X

Meridian posts to its X account by itself (owner, 3 December 2026: fully
automatic, the owner's share cards rather than screenshots). The poster is
`scripts/post/run.mjs`, run by `.github/workflows/post-x.yml` on a GitHub
Actions runner — a machine GitHub starts for each run and deletes after —
never on the VM: the cards are drawn by the page and only a browser can copy
them, the VM has neither a browser nor the memory for one, and the X keys stay
off the public server. **Google Cloud Scheduler starts it**, not GitHub's cron:
the job `meridian-post-x` (`deploy/schedule-x.sh`) dispatches the workflow at
08:10, 08:45, 16:10 and 16:45 New York time on weekdays with `scheduled=true`, which keeps
the run from being a `--manual` one; GitHub's own `schedule:` started Monday 7
December 2026's runs 5–8 hours late and skipped the morning ones (owner, 8
December 2026: "Go with google cloud scheduler entirely"). The dispatch token
is a fine-grained GitHub token in the job's header, and it expires. The full
reasoning is `scripts/README.md`, "Why it runs on GitHub Actions". It is a
reader of the public site: it reads `/api/*`, opens the page whose share card
it attaches, presses Copy image and posts that PNG, so every image on X is the
card a reader would paste (`src/lib/share/`). The Flow card and its reads are
Meridian Plus while billing is on, so the poster carries `POSTER_TOKEN` (a
server variable and an Actions secret of the same value, at least 32
characters) as `x-meridian-poster` on its own reads and, in the browser, on
this site's `/api/**` only (`ctx.route`, never `extraHTTPHeaders`, which would
send it to every host the page touches); the server entitles its GETs to the
four market features, and each run logs at start whether billing is off, on
with the token, or on without it — when flow posts are refused (#357,
`scripts/README.md`). Three kinds — a large company's
statement once its 10-Q lands, the map at the close, the Signal Read on the
stock Reddit mentions most — and every rule and word is `domain/socialPost.ts`:
today's figures or nothing, $50B+ statements, $10B+ names, never a key twice,
one post a day at most (owner, 4 December 2026: "1 post (with reply) per day
for now"), the link in a reply. **Earnings first** (owner, 4 December 2026: "I
don't like the House trade. I think House trades are late reports, and it's not
driving attention. Earnings do."): a statement posts whenever one is there; with
nothing posted by the close, the 16:10 New York run posts the day's fallback
right after the close once SPY's and QQQ's moves are both today's, the 16:45
run if they were not yet (owner, 8 December 2026) —
the map on a big day, the Signal Read otherwise (owner, 4 December 2026: "we
should post market map when the SP500 or NASDAQ has a very big move day. If
not, we check stock signal."; SPY ±1.5% or QQQ ±2.0% in today's session, the
card header's funds, `indexDay`) — and a fallback with nothing to post (a holiday included) posts
nothing, never the other kind; weekends post nothing (`mayPost`). House trades
are no longer posted; the Congress feed on the site is unchanged. It signs in with OAuth 2.0 (`domain/xAuth.ts`; X turned OAuth 1.0a
off for apps made from 1 December 2026), and the owner runs nothing (owner,
4 December 2026): the **Approve X** workflow (`.github/workflows/x-authorize.yml`,
`scripts/post/x-approve.mjs`) sends X's approval link to Discord, the owner taps
Approve, X redirects to `GET /api/x/callback` — which holds no keys and keeps
the code two minutes under its 256-bit state for the runner polling
`/api/x/callback/{state}` (`domain/xCallback.ts`) — and the runner trades it
and seals the refresh token into `x-token.json` on `social-state`.
`scripts/post/x-authorize.mjs` is the terminal alternative. Every run that
posts trades the refresh token for an access token and commits the next one
before posting. The record is `posted.json` on the `social-state` branch.
**Approved is on**: once that token exists, every run that is not a dry run
posts to X, and the repository variable `X_POSTING=off` is the kill switch
(owner, 4 December 2026). Before approval, or switched off, with the
`DISCORD_WEBHOOK_URL` secret each draft — the text with its card, then the
reply — is sent to the owner's Discord channel and recorded like a post, so it
arrives once (owner, 3 December 2026: drafts posted by hand first, the X API
later, delivered to Discord). With neither it is a dry run whose drafts are the
run's page and artifact. Setup is
`scripts/README.md`.


## Recurring UI patterns

**CSS owns responsive sizing.** Components don't take size props that media
queries then fight with `!important`. When a prop-driven style must also change
at breakpoints, pass it as a `data-` attribute and match its specificity —
`StatGrid` does this with `data-columns`. Same specificity, declared later, wins
cleanly.

**A panel is not finished until it has been drawn at 390px.** Every view scrolls
inside itself and `AppFrame` is `overflow: hidden`, so a row of fixed-width
columns that is half again wider than a phone does not push the document
sideways, raise a scrollbar or clip anything — the view's own scroller quietly
absorbs it, and the reader meets a table whose right-hand columns are off the
edge with no sign they exist. Macro and the Ownership tab both shipped that way.
The `phone` suite in `check:ui` is what now catches it: it fails on any element
that scrolls sideways without `data-sideways`, at every route and every drawer
panel. What a too-wide row should do instead — drop columns, take a second line,
or scroll deliberately — is `design/README.md`, under Responsive.

**Conditional interactivity is two branches, not a ternary.**
`role={covered ? 'button' : undefined}` with a matching `tabindex` ternary is a
real accessibility bug — a focusable element with no interactive role is a
keyboard trap. Write both branches sharing a `{#snippet}` for the contents, as
`SearchResultRow` does. Neither the screener rows nor the map tiles need it any
more: both open every row they draw, so there is no condition left to fork on —
which is the better fix where it is available.

**One computation, two consumers.** `SignalsTab` renders the `Read` the page
already built; it never calls `checks()` itself, so the sentence and the board
cannot disagree. The meter's bar labels and the checks the sentence names come
from one table, `domain/checkNames.ts`, so every check the sentence names is a
bar a reader can find — named on hover only (the slot's title, and the crest's
own label under the pointer), with no row of the eleven names under the bars at
any width, the owner's choice of October 2026; what is under them from 1280 is
the four group words of `CHECK_GROUPS` in the same file (#199) — and the stance describes the signals ("AAPL's signals tilt bearish"), never the
price. The watchlist rail's meters are the same read again: `readFor` in
`domain/signalRead.ts` is the one function the page and `/api/read` both call,
and the open name's row draws the band's own read once its inputs are in.
Same principle behind the map's sector averages, its breadth count and the rail's movers being reductions of one set of rows — the S&P 500's
last-session moves. The screener is a different population on purpose (see
below), and nothing on the map is computed from it.

**A page's name is one table, for a tab and an unfurl** (#423, #424;
`domain/pageHead.ts`). Each route's `<svelte:head>` sets its title from it —
the terminal's is the header's headline, `NVDA 122.55 +2.79% · Meridian` — and
because the app is `ssr = false` a crawler sees only `src/app.html`, whose
site-wide description, Open Graph and Twitter tags `hooks.server.ts` rewrites
per path from the same table (`headFor`, `rewriteHead`): words only, a
company's name only where the roster is held in memory (`nasdaq.heldName`),
never an upstream read or an await, never a price.

**Errors are panel-scoped.** `ErrorPanel` is a component, not a route-level
`+error.svelte`, because a route boundary takes down the whole view when one
panel's upstream failed.

**Animation is rare and specified**, and everything that moves is one of two
things: a change the reader chose, or a measurement drawn once as it arrives.

The first is the route change — 220ms fade and rise as the workspace is
replaced — and one dated exception: the terminal's condensed bar slides in and
out over the same 220ms (height and opacity on `--ease` / `--dur-view`) when
the reader scrolls into or out of the drawer, because it answers a scroll the
reader chose and never moves on a data refresh (owner's choice, October 2026). The ⌘K panel, the drawer's tabs and a mark that drew
itself were all built against this rule and all removed: individually fine,
together they made the product acknowledge every click, and a terminal that
answers back competes with the figures on it. The bar is a whole workspace
vanishing, not a click. The Earnings tab's flow built a ribbon-drawing arrival
and lost it too, at the owner's request (October 2026): it is simply there when
it loads.

The second is where the motion actually goes — the conviction meter, the
fear & greed dial, the map's sector blocks, the Earnings tab's
reaction bars — and it carries a condition: **on arrival, never on a refresh.**
These all sit over polled upstreams, and the keys enforce it: a sector keyed by
name, a tile keyed by symbol and a bar card keyed by its reported date are updated rather than replaced when prices move, so a mount animation has nothing
to replay on. A value that changes after it is drawn eases instead
(the dial's needle), which moves colour or angle but never position.

Sets of related results land on one beat (`--stagger`, or `--stagger-wave` for
the meter's checks); the signal board, the meter's other rendering of one
`read()`, appears at once rather than replaying an arrival on every opening of
the Signals tab; the earnings bar cards land on `--stagger` in chronological order, oldest to
newest, so the strip finishes on the most recent print. The design still forbids animating price digits, rows on sort, the
watchlist on reorder, or the chart on range change.

CSS animations opt out via `@media (prefers-reduced-motion: reduce)`, which
covers everything drawn on arrival; the route change reads the preference in JS
(`prefersReducedMotion`), since no media query reaches a `fly`; the condensed
bar snaps under it. The tick flash
and the map tile's hover hairline are kept under it; everything else goes.
`design/README.md` has the full statement, including what was turned down.


