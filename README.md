# Meridian

An equities terminal: a persistent watchlist rail plus three workspace views
(Terminal, Market map, Screener) and a signed-out account screen. Its signature
is **The read** — the product states an opinion in a full sentence, derived from
seven per-symbol checks, instead of only showing numbers.

**Nothing on screen is simulated, and there is no API key to get.** Every figure
comes from a public source that charges nothing and asks for no account:

| Source | What it fills |
| --- | --- |
| **Cboe** delayed quotes | The option chain — every listed contract with its real bid/ask, implied volatility, greeks and open interest — plus 30-day implied vol |
| **Nasdaq** | Fundamentals, analyst ratings and price targets, short interest, daily and intraday bars, the earnings calendar, extended-hours prints, listing search, the news wire, and a ~5,800-name universe |
| **CNN** | The Fear & Greed index |
| **Stocktwits** | Retail positioning and message volume |
| **TradingView** | The price chart (an embedded widget fetching its own history) |

A Finnhub key is the one optional extra, and it buys exactly one thing:
websocket streaming, so prices tick rather than poll. Without it the feed
refreshes every 20 seconds — a slower feed, not a fake one.

## Why there is a server

None of those upstreams sends CORS headers, and CNN rejects any request carrying
an `Origin` outright. A browser cannot call them. So `src/routes/api/` is not an
indirection added for tidiness — it is the only way this data is reachable, and
it is also the only place a cache can be shared across every open tab. The app
itself is still rendered entirely on the client (`ssr = false`); this is an API,
not SSR.

## Running

```bash
npm install
npm run dev         # http://localhost:5173
npm run check       # svelte-check
npm run test        # unit tests over src/lib/domain/
npm run check:api   # put every route and upstream on the wire
npm run build       # node server + client bundle
npm run build:pages # static client alone, for GitHub Pages — needs VITE_API_ORIGIN
```

`test` covers the pure layer — the seven checks, The read, the statistics, the
screener query, the formatters and the account rules — plus the whole account
flow against in-memory drivers. It needs no network and runs in about a
second. `check:api` is the complement: it spends ~110 real upstream requests to
assert the *shapes* every route returns, and SSR-loads every state and domain
module, which is what catches a circular import or an init-time throw.

To run it somewhere other people can open, use a Codespace:
`.devcontainer/` installs, starts the dev server and forwards port 5173 with
public visibility, which is a working URL and no configuration. The caveats of a
port with no sign-in in front of it are in
[.devcontainer/README.md](.devcontainer/README.md). For something durable,
[deploy/](deploy/README.md) puts it on Cloud Run.

**GitHub Pages can host the pages and not the API**, for the reason in the
section above: Pages serves files and runs nothing, and every figure on screen
arrives through `src/routes/api/`. So it is half a deployment, and the other half
has to be running somewhere first — `npm run build:pages` produces the static
client, `.github/workflows/pages.yml` publishes it, and
[deploy/pages/](deploy/pages/README.md) is the procedure and the four things it
costs. Where being on `github.io` is not the point, the single-origin deployment
is the better one.

No configuration for the market data. Accounts are the exception: with
`IDENTITY_PLATFORM_API_KEY` and `GOOGLE_CLOUD_PROJECT` set they use Identity
Platform and Firestore, and without them they are held in memory for
development — the process says so at startup and refuses to run that way in
production. See [.env.example](.env.example), [SETUP.md](SETUP.md) for the
optional streaming key, and [CLAUDE.md](CLAUDE.md#accounts) for how the two
drivers, the session cookie and the throttle fit together.

## Stack

SvelteKit (Svelte 5 runes) + TypeScript + Vite on `adapter-node`. State is runes
in `.svelte.ts` modules; styling is per-component `<style>` blocks over the
tokens in `src/styles/tokens.css`. The price chart is TradingView's embedded
Advanced Chart widget; every other visualisation is hand-rolled SVG.

## Layout

| Path | Holds |
| --- | --- |
| `src/styles/tokens.css` | Every colour, type step, radius and duration. Components never hard-code these. |
| `src/routes/api/` | The eleven endpoints the browser reads. Thin — parse, compose, cache. |
| `src/routes/(app)/` | Routes inside the app frame, which fills the window. The group's `+layout.svelte` owns the top bar, the watchlist rail, and starting the feed. |
| `src/routes/(auth)/` | The standalone 1120×700 account screen — different chrome, so a separate group. |
| `src/lib/server/` | Upstream adapters, the shared cache, and the composition that turns eight reads into one company record. Never imported by the client. |
| `src/lib/server/accounts/` | The one part that is not a cached read of something public: sign-up, sign-in, sessions, preferences and the personal watchlist, over Identity Platform and Firestore. |
| `src/lib/data/` | The wire contract (`api.ts`), the client-side view shape (`view.ts`), the provider seam, and the provider that reads our own API. |
| `src/lib/state/` | Shared runes state, one module per concern. |
| `src/lib/domain/` | Pure TypeScript — the seven checks, The read, option reshaping, indicators, statistics, search, formatting. Unit-testable on its own. |
| `src/lib/shell/`, `terminal/`, `map/`, `screener/`, `ui/` | Components. |
| `deploy/` | Cloud Run: the single-origin deployment. `deploy/pages/` is the GitHub Pages half-deployment and what it costs. |
| `.github/workflows/` | The Pages build-and-publish workflow. |

`CLAUDE.md` carries the architecture in full — the dependency direction both
halves keep, the state conventions, and the rules every layer holds to. Per-module
reasoning lives in docblocks beside the code.

## Two rules the data layer keeps

**Absent means absent.** Every optional field that is missing means "we asked and
there is none" — never zero, never a plausible substitute. A fund has no P/E, a
name with no listed options has no implied volatility, a listing younger than a
year has no 52-week low. Those render as an em dash.

**"Loading" and "none" are different answers.** One means ask again, the other
means stop asking. Pending reads draw a skeleton; settled-but-empty draws the
dash. Conflating them tells a reader either to keep waiting for something that
will never arrive, or to stop waiting for something that will.

Both rules exist because the dataset this replaced broke them. It had a value for
every field of every symbol, because for names outside a thirteen-entry fixture
the figures were derived from a hash of the ticker string — indistinguishable on
screen from a real P/E.

## What that changed

The migration removed more than a data source. Things that were wrong and are now
right, in rough order of how much they mattered:

- **The seven checks read real prices.** Three of them — trend, RSI and MACD —
  were computed from a *seeded random walk*, and The read turned those verdicts
  into a confident English sentence. The terminal was stating opinions derived
  from a pseudo-random number generator.
- **A check can now say "no data".** Every input is optional, so `ABSENT` is a
  first-class verdict, excluded from the evidence rather than counted as neutral.
  Conviction divides by the checks that answered, and the sentence names how many
  did when some did not.
- **RSI means fourteen days.** It followed the chart's range chip, so selecting
  `1D` produced a fourteen-*bar* RSI over five-minute candles under the same
  label. The checks read daily bars now, whatever the toolbar shows.
- **Trend and MACD are two checks again.** Both keyed off the MACD histogram, so
  they could never disagree — one check counted twice, inflating conviction.
- **The option chain is real contracts.** Prices came from what the code called
  "a caricature of Black–Scholes", with a fake volatility smile, ramped deltas
  and seeded open interest. The put-side greeks were the call-side values times
  0.94, 0.98 and 1.03 — an invented skew, which is one of the few things a chain
  is read to discover.
- **The map and screener can update at all.** Both were module-level constants
  evaluated once at import. The map's day moves were also a *second, independent*
  set of hand-written numbers, so TSLA could render green in the watchlist and red
  on the map simultaneously.
- **Any listed symbol opens.** Five separate gates keyed off a thirteen-name
  fixture: map tiles were inert `div`s, screener rows no-oped, `/terminal/NFLX`
  silently kept the previous symbol, search results wouldn't run, and the
  watchlist refused real tickers.
- **Fear & greed is market-wide.** Every symbol had its own score, which was never
  a real quantity — CNN publishes one composite for the whole tape.
- **PEG is a PEG ratio.** It was `P/E ÷ (forward P/E × 0.4)`, which contains no
  growth term at all.
- **After hours is a real print.** It was 12% of the day's move.
- **Market movers rank the market.** They ranked the same thirteen names.
- **The skeletons and error panels do something.** `Skeleton.svelte` and
  `ErrorPanel.svelte` matched the design spec and were dead code, because nothing
  was ever genuinely loading or failing.

## Disclosure

The design handoff asks for a simulated-data disclosure "until real data is
wired". It is wired, so the top bar's chip no longer says `SIMULATED DATA` — it
reports **provenance** instead: `DELAYED PX` while polling, `LIVE PX` on a
stream, `FEED ERROR` when a refresh fails. Hovering names the sources.

Per-field marks moved the same way. The dotted underline that meant "this figure
is simulated" now means "this figure is real but not current" — a short-interest
report is published fortnightly and carries its settlement date; implied vol is
delayed. The `sim` pill that marked a whole block is gone rather than unused: a
mark that can never be set still makes a claim by existing.

## Known gaps, all deliberate

- **Social buzz is hours, not days.** The design draws fourteen bars of daily
  chatter. Stocktwits pages thirty messages at a time, so an actively discussed
  name burns through that in a few hours and a fortnight of history would cost
  hundreds of requests. The series is hourly and the panel labels the window it
  actually sampled rather than asserting one it did not.
- **The crowd is a sample, and says so.** It is the bull/bear split of the third
  or so of recent messages whose authors tagged one — not a survey. The panel
  reports `tagged of sampled`, because 90% bullish over nine messages and over
  nine hundred are different claims.
- **"IV rank" is ranked against realised vol.** No free source carries an
  implied-vol time series, so implied vol is placed inside a year of *realised*
  vol. That is a real, comparable statistic and a different one, so it is labelled
  as what it is rather than borrowing the usual name.
- **Intraday bars are aggregated, not exchange bars.** The `1D` feed is a
  one-minute price line with no volume, so its OHLC is reduced from real prints
  rather than reported. `ApiBar.volume` is absent there rather than zero.
- **Screener columns hydrate per page.** P/E, yield, RSI, IV and consensus are
  five upstream reads *each*, so they load for the ~40 rows on screen rather than
  for 5,800 names. Sorting by one of those columns therefore orders only the rows
  that have it, and the sentence above the table says so — "Sorted by P/E across
  the 40 that have one loaded" — because rows without a value sort to the bottom
  and a truncated ranking otherwise looks like a complete one.
- **Search matches headline titles, not body text.** The design specifies
  "headline substring or tag prefix", so that is what `domain/search.ts` does.
- **Drawing tools are presentational.** The design specifies the row and marks the
  first icon active, but no behaviour.
- **Accounts need a Google Cloud project, or they live in memory.** With
  `IDENTITY_PLATFORM_API_KEY` and `GOOGLE_CLOUD_PROJECT` set, sign-up and
  sign-in go to Identity Platform and the watchlist to Firestore. Without them
  the app still runs and accounts are held in memory — it says so on the console
  and refuses to start that way under `NODE_ENV=production`. See
  [CLAUDE.md](CLAUDE.md#accounts).
- **Google and SSO sign-in are drawn but disabled.** Both need a registered
  client with a third party, which is the one thing this repository has never
  required of anyone running it. They render disabled with a label saying so
  rather than as live controls that do nothing.
- **The paid tier has no UI yet.** The backend is complete — checkout, the
  customer portal, a signed webhook, and server-side enforcement on the four
  gated routes — and `ApiEntitlements` is on the wire for a client to draw from.
  What is not built is the drawing: there is no Upgrade button, and a free
  account meets the paywall as a panel-scoped message where the data would be
  ("The option chain is part of Meridian Pro"). That is honest and it is not
  finished.
- **Billing is off unless Stripe is configured, and then nothing is gated.**
  A gate is a promise there is a way through it, and with no keys there is no
  checkout page. Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and
  `STRIPE_PRICE_PRO` to turn the paid tier on. See
  [CLAUDE.md](CLAUDE.md#billing).
- **A GitHub Pages deployment is half an app, and deep links answer `404`.**
  Pages serves files and runs nothing, so the SPA goes there and
  `src/routes/api/` has to be deployed somewhere else — two origins, a
  cross-site session cookie, and a `404` status on every path Pages has no file
  for, which is the fallback that makes client-side routing work at all. All
  four costs and the procedure are in
  [deploy/pages/README.md](deploy/pages/README.md). Single-origin is the better
  deployment where the hostname is not the point.
- **There is still no brokerage connection**, which is the half of the account
  screen's disclosure that stays true.
- **TradingView attribution is missing.** Their embed terms ask for a
  `tradingview-widget-copyright` block and this implementation drops it. Worth
  confirming against current terms before this goes anywhere public.

## Design

`design/README.md` holds the design **intent** — the rules a new screen inherits,
the brand, the type pairing, the motion and state stances. It is deliberately
short: it carries only what cannot be derived from something else.

The **current look** is generated, not documented:

```bash
npm run design:snapshot -- --bundle    # drives the real app → design/current/ (gitignored)
```

That folder is captures of every view, a resolved token dump, and a `BUNDLE.md`
carrying all of it as one attachable brief — it is what to hand a design tool.
The full procedure is under "Catching a design session up" in
`design/README.md`. It replaced a committed set of prototype screenshots that
had drifted far enough to be actively misleading — a hand-maintained picture of a
running product always loses to the product.

`src/styles/tokens.css` is the source of truth for every colour, type step,
radius and duration.
