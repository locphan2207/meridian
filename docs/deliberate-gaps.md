# Deliberate Gaps & Design Choices

> Moved from `CLAUDE.md` during agent file cleanup. See [AGENTS.md](../AGENTS.md) for the summary and rules.

## Things that are deliberate, not oversights

- **Meridian draws its own chart**: one line of closing prices in plain SVG,
  with no charting library — nothing to license or credit. It reads the same
  `/api/bars` as the toolbar's readout and the checks, so the sentence cannot
  contradict the picture above it. `domain/chart.ts` folds the live streamed
  price (4 s hot lane in the regular session, or 20 s REST fallback) into the
  last bar once, while Nasdaq's market status says the market is open, and the
  page hands that one result to both the chart and the readout.
  On the daily ranges it also draws the evidence three checks read (#205):
  the 20-day and 200-day means, toggled in the toolbar by chips showing the
  board rows' figures, each reported print as a rule and an "E" badge whose
  tip is the Earnings check's finding, and the last price as a tag on the axis
  — all from the checks' own code over their own bars
  (`domain/chartOverlays.ts`). Still no candles, volume, zoom or drawing tools.
  The TradingView iframe that drew it before is kept behind
  `PUBLIC_TRADINGVIEW_CHART=on`, read at runtime from the server's
  environment; it draws from TradingView's own delayed feed, and in that mode
  the chart and the figures can disagree by however far behind that feed runs.
- **The 1D chart is the regular session, with the extended hours beside it in
  grey** (owner's choice, 31 October 2026). The session, 09:30–16:00 ET (or
  to an early close), is the coloured line with its wash, measured from the
  previous session's close as the daily bars record it, and it is all
  `/api/bars?range=1D` answers — the toolbar's readout, the live-price fold
  and the `5D` collection read it alone. Nasdaq's intraday feed runs
  from 21:00 the evening before to 20:00 (the Night Session's minutes, from
  6 December 2026) and writes Eastern wall-clock time as if it were UTC;
  `sources/nasdaq.ts` converts it and marks each bar outside the session
  `night`, `pre` or `post`, served from the same read and cache entry by
  `/api/bars/{symbol}/extended`; `intradaySession` keeps only the unmarked
  bars, so no night bar reaches `5D` or the intraday store. The chart draws them as an unfilled
  `--chart-extended` line: after hours whenever it exists, the axis running to
  20:00; the pre-market only before the session has a bar, so it never
  squeezes the session into two-fifths of a phone. A day with neither draws
  09:30–16:00 exactly (`intradayDay` in `domain/chart.ts`). The header's
  extended print **is** folded onto the grey line, at the time it traded
  (`withExtendedPrint`; owner, 6 November 2026). This was declined while
  the print was stamped only when fetched; it now carries `tradedAt`, the
  trades table's own time, so it can be placed exactly as the live price is
  placed on the session's line — a print older than the line's last bar, or
  undated, or from another session or day, leaves the line alone. In an
  extended session the page also re-reads the grey line once a minute, the
  server's hold of the chart read, so it no longer stops where it was when
  the name was opened. The reverse holds too (owner, 9 November 2026): the
  header's print is never older than the grey line's newest point. The
  trades table runs about fifteen minutes behind and the chart read about one
  (18:22 against 18:37, 10 November), so `server/market.ts` `extendedHours`
  weighs the two and shows the table's print only when its trade is at least
  as new as the chart's last extended minute, else that point, at its minute,
  measured from the same official close (`domain/extendedPrint`). And a trade
  timed outside its session is never the extended print — `post` from the
  regular close (or the early close) to 20:00, `pre` 04:00–09:30 — because
  right after the close the delayed table can still answer the regular
  session's last trade (RIVN, a 14:53 trade shown at 16:02 as an after-hours
  −2.86%); such a print, or one that cannot be dated, is no print and no
  as-of line. The header's print says how current it is on the as-of
  line, marked for its session by an icon, a moon after hours and a sunrise
  before the open, in place of the words (owner, 7 November 2026): the trade's
  time on the reader's clock and its refresh — `"refreshes every 4s"` when
  streamed on the open SSE hot lane (`event: extended`, merged monotonically
  onto the second line and the `1D` grey line while keeping the headline locked
  to the regular close), or the slower of the server's REST hold
  (`ApiExtended.refreshMs`) and the page's 20 s ask when falling back to
  `/api/extended` (`extendedStamp` in `domain/priceStamp.ts`). The print itself
  is set in the body ink with its move green or red by sign (owner, 10 November
  2026); only its icon is muted. An after-hours bar's move is measured from
  the session's official close, as that print's is. `5D` is five sessions of
  fifteen-minute closes, collected as each session closes because the feed
  keeps nothing older, with the newest session drawn from the `1D` read itself
  — or, until five sessions have been collected for the name, five daily
  closes with a note saying why (see "Intraday sessions for 5D" above). `5D`
  draws no extended hours.
  Overnight, from 21:00, when Nasdaq's read has rolled to the Night Session's
  day and `1D` answers no regular or pre-market bar, `1D` draws the session
  that closed from the intraday store — its fifteen-minute closes ending on
  the daily close, from the previous close, under "Dec 10 session · 15-minute
  closes", with no open, high or low — or, with none stored, "No intraday
  chart overnight · Dec 10 closed at $341.43" over a dashed line at that
  close. Composed on the client (`domain/overnightDay.ts`); `/api/bars` stays
  Nasdaq's read. **Once the read has a night minute** (owner, 11 December
  2026; `design/overnight-session.md`, Part B) the night replaces the stored
  session, which `5D` then carries: one grey unfilled line through the night
  and the pre-market, its evening minutes dated to the next trade date
  (`tradeDay` in `domain/chart.ts`), the axis from 21:00 the evening before
  to 16:00, the previous close dashed — and at the open both fall away, as
  the pre-market alone does. The line is re-read once a minute in the night
  as in the other extended sessions.
  **The overnight print.** From 21:00, once a night trade exists, the
  header's second line is the Night Session's print, marked with stars in
  the moon's and sunrise's muted ink: "✦ 1:28 AM EST · refreshes every 30s",
  titled "Last overnight trade 1:28 AM EST, from Nasdaq's quote. Re-read
  every 30s." There is no night table, so it is the quote page's
  `primaryData` — taken only under the Night Session's word, with a stamp
  inside the night on its own date and not after the moment of asking, and,
  where the chart read has that minute, within its prices
  (`pickNightPrint` in `domain/extendedPrint.ts`; `primaryData` once held the
  regular close under the current minute) — else the chart read's newest
  night minute; and only on a night the market calendar states from its
  `pmOpenRaw`, so Sunday 21:00 needs no rule and a wrong inference reads as
  no night. It is measured from the headline's official close: today's
  before midnight, the last before today after it and on Sunday night,
  never Nasdaq's own change. Before the night's first trade, in the
  20:00–21:00 pause, and from Friday 20:00 to Sunday 21:00, the after-hours
  print stays at its own time. The headline, the rail, the map, the
  screener, breadth, movers, Signal Read and `5D` never carry a night move.
- **The map is finviz's default: the S&P 500 by GICS sector, coloured by the
  last regular session's move at every hour.** Membership, weight and sector
  are State Street's — SPY's daily holdings and the eleven Select Sector SPDRs,
  which partition it exactly (`sources/ssga.ts`); the industry under each sector
  is Nasdaq's label, which is a different scheme and is disclosed as such rather
  than mapped. The terminal header's tag beside the name is that same label,
  read from the same screener feed (`nasdaq.screenerRow`), so the header and
  the tile cannot word one company two ways; Nasdaq's coarse sector is drawn
  there only where no industry is published, and nothing where neither is
  (owner's report, November 2026). Tiles are sized by index weight, per share class, so Alphabet is
  not counted twice. The prices are the price store's (`prices.prices(members)`,
  every member in its fast tier), so the map makes no price read of its own;
  the screener feed, cached for hours, gives only the industry and the share count
  behind the hover card's cap (at the store's price, as everywhere; #405).
  In the session a tile is the store's `live` move. Outside it no feed answers
  the last session's move for five hundred names, so the store's `close` basis
  joins two that each hold half — the batch quote's last close and the
  screener feed's close a session earlier — and the join is dated and
  price-checked against one quote page before anything is coloured by it
  (`domain/lastSession.ts`, read by `dating` in `server/prices.ts`, the only
  caller). Where the join cannot be dated — the screener a session behind at
  a price that is not that session's close, as on 6 November 2026 — a row
  whose close its own stamp dates is measured from the batch quote's own
  previous close, once the anchor's quote page confirms both figures to the
  half cent (`previousClosesConfirmed` in `domain/priceStore.ts`) and that
  row's previous close is the one the session's live move was measured from,
  as the store's own sweeps of the session read it (`sessionPrev`) — on 18
  November 2026, 408 of 503 rows stated the session before's, and 163 changed
  between two reads; a store that did not see the session moves none this
  way; that is also
  what stamps replay's bases at 16:20. The index and sector funds have no
  screener row (it lists common stock only), so the join also reads each
  fund's own quote page — fifteen reads, outside the session only, at most
  once in ten minutes — and a fund's move is that page's "Closed at" change
  once it is dated to the last session at the row's close, ahead of its
  previous close, which the batch quote answered a session stale for some
  rows and not others on 18 November 2026 (`join.stated` in
  `domain/priceStore.ts` `headline`). A name neither can establish is drawn
  without a colour, never with a guess, and the eyebrow names the close the
  colours belong to. The
  sector averages, breadth and the rail's movers are reductions of these rows.
  **Replay** plays a stored session over today's members and weights: the
  newest six intraday sessions stored for `5D`, 15-minute frames each measured
  from the previous official close, the last frame the close itself, so it ends
  on the map after the close (`design/heatmap-replay.md`; `domain/mapReplay.ts`,
  and `reduceTape` in `domain/heat.ts`, which the live map's sectors and
  breadth use too). A session stored without bases is not offered; the memory
  driver has no Replay button.
- **The terminal's headline price and day move are Nasdaq's, through the
  price store, and the regular session's at every hour**, as the map's colours
  are. During the session they stream over `GET /api/stream` from the store's
  latest sweep of Nasdaq's batch quote — every 4 s on the bounded hot lane for
  the open terminal symbol and TopBar index funds, every 25 s for background
  fast-tier names, and every five minutes for the rest (with 20 s REST
  fallback if the stream drops).
  Before the open, after the close, overnight, on weekends and on holidays
  they remain locked to the last regular close and its move from the close
  before it, by the map's dated join (`domain/priceStore.ts` `headline`), while
  active extended-hours (`pre`, `post`, `night`) prints for the open terminal
  symbol stream every 4 s over `GET /api/stream` (`event: extended`) onto the
  header's second line and `1D` grey line. The rail and the
  chart's live fold read the same snapshot, so the header, the readout, the
  chart and the rail cannot disagree; a slow-tier rail row shows its price's
  time, and the header's line beside the price says its time and its tier's
  cadence (`domain/priceStamp.ts`). Open, high and low
  are the `1D` read's session (`domain/sessionRange.ts`), absent when it is
  another session's; the volume is the batch quote's, else the quote page's.
  A name the store does not hold yet waits for its first sweep, is promoted,
  and is priced meanwhile by one Nasdaq quote read (`domain/dayMove.ts`).
  Nasdaq is the one price source (owner, 5 November 2026), so every feature
  agrees. Cboe, which once answered the option chain, went behind Cloudflare
  on 25 November 2026: the chain moved to Nasdaq, implied vol left the
  product, and `sources/cboe.ts` is deleted. The extended
  print is never the headline: a delayed quote that follows the extended
  session answered INTC on a Saturday at Friday's after-hours trade beside a
  previous close already rolled to Friday's regular close, and read its
  after-hours −1.32% as its day after a −28.58% Friday. That print stays on its
  own line beside the headline (`domain/extendedBasis.ts`). Where the close
  cannot be read, the move is absent and the header shows a dash. Composed
  once in `server/market.ts` `snapshot`.
- **The screener searches every listing, on the server.** Every common-equity
  listing (~5,300: Nasdaq's roster and sectors, the exchange from its three
  per-exchange lists) is joined in memory to the price store's price — the
  regular session's at every hour, so outside it the last close and its move,
  dated in the eyebrow — and to the per-company columns (P/E, yield, beta, RSI,
  consensus), which a column warmer reads every ninety minutes for
  listings over $2B only, backed up to the market-data store so a restart
  does not lose them (owner, 5 November 2026; `server/screen.ts`, and "The
  screener's columns" above). `GET /api/screen` filters on any column, sorts and
  pages fifty rows, and answers the total; the URL carries the whole query, and
  a malformed one is a 404. A name with no value in a filter's column fails it
  and is counted as not checked, never as zero, and an empty result names the
  filter that emptied it (`domain/marketScreen.ts`). Preferreds, notes, ZONES,
  warrants and units are dropped by name, because the feed has no
  security-type field and prices each at its parent's market cap
  (`domain/equity.ts`).
- **The Option Chain tab is drawn only where there is a chain.** It is hidden
  once the nearest-expiry read has settled with none — Nasdaq failing, a refusal, or
  "no listed options" — and shown while that read is pending (owner, 25
  November 2026; `domain/drawerTabs.ts`). The drawer then shows Overview if the
  chain was the chosen tab, without overwriting the choice. A dated expiry the
  reader chose later failing stays inside the tab, as before.
- **The chain reads, it doesn't trade.** No ticket, no leg selection, no order
  path, and nothing in `domain/options.ts` prices a position.
- **The Earnings tab is two sections, both open, and the history opens on
  Bars, running oldest to newest.** The reaction history leads and the income
  statement sits under it with a header of its own — not a third view behind
  the Bars · Table toggle, where a reader had to find it — and each section
  loads, fails and states its absence on its own, so a fund or a fresh IPO
  with no prints still gets its statement. The
  tab's question is how the tape took the print, and that is a shape before it
  is a figure; the table is a click away and keeps the newest-first order a
  record is read in, along with the accounting columns the cards have no room
  for. A strip of bars is a series, though, so left to right is earlier to later
  as it is on any chart. The four bar cards share the row; where four would not
  hold their windows — a phone, a narrow drawer — they are a 2×2 grid in the
  same order, so the newest print is on screen without a sideways scroll
  (#242).
- **The Earnings tab measures four quarters, not the design's eight**, because
  four is what Nasdaq answers with for every symbol and no parameter raises it.
  The panel labels the span it has rather than drawing eight rows and dashing
  half — the same call the chatter panel makes about its own window. Its revenue
  consensus and guidance columns are permanently absent for the same class of
  reason: nothing keyless publishes either. The revenue *actual* is real, off the
  quarterly income statement, joined to the surprise table on the fiscal quarter.
- **The Earnings tab's Flow view draws profit green and a loss red**, the owner's decision of October 2026 that green and red mean gain and loss rather than price alone (`design/README.md`, rule 5). Costs are a muted red, mixed from the loss red by alpha so a loss still stands out from spending; revenue and its segments keep the accent; the pair is `--flow-profit` / `--flow-loss` in `tokens.css`.
- **Every flow reads left to right and ends on its bottom line** — Net profit or Net loss, in the last column either way (owner's choice, October 2026). A loss is a red node that carries on rightward (Operating loss → Pre-tax loss → Net loss); costs that nothing covered keep their full bar with the uncovered end outlined in red, and the loss beside them in the same column is that much. That pairing (`matched`) is how the figures balance without drawing a loss twice, once paying the costs and once carried forward. Income that offsets a loss branches off it. The full reasoning is the docblock of `domain/incomeFlow.ts`.
- **The Earnings tab's Flow section draws filed figures, not adjusted ones**, so
  META's year-ago quarter keeps its 87% effective tax rate and the margin change
  is the GAAP one, not a press release's. It is **a quarter behind until the
  10-Q** — EDGAR has the statement when it is filed and indexed, which is the
  next day for META and weeks later for a bank — and the caption says which
  quarter it is when the print is newer. It carries **no one-off annotations**
  ("includes a $10B legal charge"): those are press-release prose, and no filing
  tags a charge as part of a line. Its shape follows whatever lines the filer
  tags, and where they do not add up it draws nothing and says which lines
  disagree, rather than a balancing remainder nobody filed
  (`domain/incomeFlow.ts`). **Revenue by segment** is a column before Revenue,
  read from the filing's own XBRL instance because `companyfacts` carries no
  breakdowns: the reported segments when they sum to revenue within half a
  percent, products nested only where the filing nests them, and — the owner's
  call for Apple-shaped filers — the product split instead when the segments
  are only regions. Otherwise there is no column and the panel says why
  (segments that do not sum, one segment, none); never an "Other" to balance
  it. Segment operating income is a callout on Operating profit, not a ribbon.
  The segment read is settled apart from the statement: its failure draws the
  flow from revenue, says so, and is held five minutes
  (`domain/incomeSegments.ts`). Banks are not read for segments.
- **The earnings reaction windows are cumulative from one anchor**, the last
  close before the print could be traded — so `+1d` contains the gap and `+1w`
  contains everything, and a row reads as one story rather than five unrelated
  returns. Which session is the anchor depends on whether the company reported
  before the open or after the close, and no upstream publishes that for a *past*
  print, so the windows follow the slot the next scheduled report carries. That
  is the one inference in `domain/earnings.ts` and the tab's caption discloses
  it.
- **The macro view shows no market-implied rate path**, which is the number a
  reader arrives for. It comes from fed funds futures and no free keyless source
  publishes them; a figure derived from the curve would look exactly like the
  real thing and be invented, which rule 2 of `design/README.md` forbids
  outright. The panel states the gap and draws the two real things it has: the
  Committee's own median path, and the curve the market trades.
- **It is a median path, not a dot plot.** The published dot plot is nineteen
  participants' dots and their spread is most of what it is read for. The feed
  carries the medians alone, so the panel draws a path and calls it one.
- **The release calendar is a rolling window, the schedule is not.** Nasdaq
  answers for roughly six weeks either side of today; the Board publishes the
  current year and the next. So October's meeting has a date and no figures, and
  the row says so with a dash rather than being hidden. The next decision day is
  fetched explicitly even when it falls past the window, because it is the one
  row anyone came for.
- **Insider counters and insider rows come from different upstream tables**, and
  they do not reconcile: Nasdaq reports eleven open-market buys in three months
  while none appears in fifty rows of the transaction table. Both are shown, the
  footnote says they are separate reads, and neither is quietly adjusted to
  agree with the other. Signal Read's insider check counts the rows, never the
  counters, because only the rows can tell a scheduled-plan sale from a
  decision.
- **Plus holds six things, and each is locked whole** (owner, 4–8 December
  2026, reversing the one-tier decision of 2026-10-31; locked whole, the free
  slices removed, owner, 10 December 2026): the Earnings tab, the Ownership
  tab, Macro, Congress, Notes and ten watchlists. Without Plus each is its
  showcase — what the feature is for, the lock's buttons and framed product
  shots of fictional example data, never a real name or real data (owner,
  10–11 December 2026); what still
  travels from a gated route is only what a free
  feature reads — Signal Read's inputs, the chart's "E" badges, the rail's
  Rates block, the account page's kept notes to delete. Quotes, the chart, the company
  record, the map, fear & greed, search, news, Signal Read whole — and the
  option chain, the screener's per-symbol columns, extended-hours prices and
  the chatter history, which the dormant layer once named — are free to
  everyone. See `## Billing: Meridian Plus`, including why the gate is in
  `routes/api/` and nowhere else.
- **There is no Google or SSO sign-in.** Both would need a registered client
  with a third party, which is the one thing this repository has never required
  of anyone running it. They were first drawn disabled with a label saying so;
  the owner had the buttons removed in October 2026, because a control that
  does nothing is a lie on the screen whose whole job is to be believed.
- **The chain has no implied vol and no greeks, and nothing on screen is
  implied volatility** (owner, 26 November 2026): Nasdaq's chain carries
  neither, its greeks endpoint answers an IV of zero on every row, and
  computing either from delayed mids would look exactly like the published
  figure and be ours (`design/chain-from-nasdaq.md`, section 4). The
  Positioning card, the options-positioning check and the screener carry none.
- The root `README.md` has the full list under "Known gaps, all deliberate".


