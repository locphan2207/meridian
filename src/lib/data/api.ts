/**
 * The wire contract between Meridian's own API and its browser.
 *
 * This file is the seam. `src/routes/api/**` produces these shapes and
 * `meridian.ts` consumes them, and neither imports the other's modules — the
 * routes may not be imported by the client at all (they pull in `$lib/server`,
 * which SvelteKit refuses to bundle), so a shared *type-only* module is the
 * only place the two halves can agree.
 *
 * ## Why there is a server at all
 *
 * Every upstream the terminal reads — Nasdaq for
 * prices, fundamentals, bars and the option chain, CNN for fear & greed, Stocktwits for the crowd —
 * answers without an API key and *without CORS headers*, and CNN refuses a
 * request carrying an `Origin` outright. A browser cannot call any of them. So
 * the server is not an indirection added for tidiness: it is the only way this
 * data can be read at all. It is also the only place a cache can be shared
 * across every open tab, which is what keeps unmetered-but-not-unlimited
 * upstreams from being hammered.
 *
 * ## Two rules every shape here follows
 *
 * 1. **Numbers, not strings.** `marketCap` is `4572794419400`, not `"4.57T"`.
 *    Formatting is the display layer's decision and a server that pre-formatted
 *    would be making it for every caller. The one exception is a date, which is
 *    `YYYY-MM-DD` because that is the only unambiguous way to put one in JSON.
 *
 * 2. **Absent means absent.** Every field a source might not answer for is
 *    optional, and an optional field that is missing means "we asked and there
 *    is none" — never zero, and never a plausible substitute. A name with no
 *    listed options has no `positioning`; a fund has no `peTTM`. The UI's job
 *    is to say so. This is the rule the simulated dataset broke, and the reason
 *    it had to go: a hashed P/E is indistinguishable from a real one on screen.
 */

/* ---- Failure ------------------------------------------------------------ */

/**
 * What every route returns instead of data when something upstream broke.
 *
 * `error` is a sentence, because it is rendered: the status chip's tooltip and
 * search's footer both show it verbatim. `source` names the upstream that
 * refused rather than the route that asked, which is the difference between a
 * user filing a useful report and an unactionable one.
 */
export interface ApiError {
	error: string;
	source?: string;
	status?: number;
	/**
	 * Machine-readable reason — `email_taken`, `bad_credentials`, `rate_limited`.
	 *
	 * Added with the account routes. A client that branches on prose breaks the
	 * moment a sentence is reworded, and these sentences are written to be
	 * rendered rather than matched.
	 */
	code?: string;
	/**
	 * The input the sentence is about, when it is about one: `email`,
	 * `password`, `symbol`. It decides which field a form marks, not what the
	 * message says.
	 */
	field?: string;
}

export function isApiError(value: unknown): value is ApiError {
	return typeof value === 'object' && value !== null && typeof (value as ApiError).error === 'string';
}

/* ---- Snapshots ---------------------------------------------------------- */

/**
 * Which upstream priced it. Nasdaq, always: it is the one price source, read
 * through the server's price store. Kept on the wire so a reader of a raw
 * response can see it, and so a second source would have to be named.
 */
export type SnapshotSource = 'nasdaq';

/** The price store's tier for a name: how often it is repriced in the session. */
export type PriceTier = 'fast' | 'slow';

/**
 * A point-in-time reading of one symbol.
 *
 * The price and move are Nasdaq's, from the server's price store
 * (`server/prices.ts`), which every feature reads. The session's open, high
 * and low come from the `1D` intraday read, and are absent rather than
 * collapsed onto `px` when that read is not the price's session.
 */
export interface ApiSnapshot {
	symbol: string;
	/**
	 * The regular session's price: the live quote during it, and its last close
	 * before the open, after the close, overnight, on weekends and holidays. An
	 * extended-hours trade is never here — it is `ApiExtended`, beside it. See
	 * `domain/dayMove.ts`.
	 */
	px: number;
	/**
	 * The regular session's move in percent, against `prevClose`. Outside the
	 * session, the last session's — Friday's on a Saturday. Absent when that
	 * session cannot be established.
	 */
	pct?: number;
	/** The session's first price. Absent when the `1D` read is not this price's session. */
	open?: number;
	/** The session's high, widened by `px`. Absent with `open`. */
	high?: number;
	/** The session's low, widened by `px`. Absent with `open`. */
	low?: number;
	/** The regular close before the session `px` belongs to. */
	prevClose?: number;
	volume?: number;
	source: SnapshotSource;
	/**
	 * The price's time, epoch ms: when Nasdaq answered the sweep that priced it.
	 * During the session up to 20 s old for a `fast` name and five minutes for
	 * a `slow` one; outside it, when the close was captured. Epoch ms rather
	 * than an ISO string because the chart's live fold (`domain/chart.ts`)
	 * compares it with bar times as a number.
	 */
	at: number;
	/**
	 * The store's tier for this name: `fast` is repriced every 20 s in the
	 * session, `slow` every five minutes. Absent for a name the store did not
	 * hold yet, priced by one read of its own. The rail labels a `slow` row
	 * with `at`.
	 */
	tier?: PriceTier;
	/**
	 * How often the store reprices this name's tier in the session, ms: the
	 * server's `PRICE_STORE_FAST_MS` / `PRICE_STORE_SLOW_MS` as it parsed them
	 * (20 000 and 300 000 by default). On the wire rather than written into the
	 * client, so the terminal's "refreshes every 20s" beside the price cannot
	 * name a cadence the server is not running. Absent with `tier`.
	 */
	refreshMs?: number;
	/**
	 * What `px` is: `live` during the regular session, `close` the last regular
	 * close outside it. The terminal's freshness line says "Close" rather than
	 * a refresh interval for the second, because overnight nothing refreshes it.
	 */
	basis: 'live' | 'close';
	/** For `close`, the session date (`YYYY-MM-DD`, New York) the close belongs to, where known. */
	closeDate?: string;
}

/**
 * One price update pushed on `GET /api/stream` (SSE `event: tick`, framed as
 * an `ApiPriceTick[]` batch).
 *
 * Carries `pct`, `prevClose`, `basis`, `closeDate`, and `refreshMs` rather than
 * `{ symbol, px, at }` alone so session boundaries stay exact without extra
 * HTTP round trips: a tab opened at 09:28 ET holds yesterday's close and
 * `prevClose`, so recomputing `(px - prev.prevClose) / prev.prevClose` on the
 * client at 09:30 ET would measure today's live price against two days ago and
 * leave `basis` stuck on `'close'`. Sending `PriceStore`'s authoritative fields
 * keeps both the 09:30 ET open and the 16:00 ET close exact.
 */
export interface ApiPriceTick {
	symbol: string;
	px: number;
	/** Regular-session move in percent; absent when it cannot be established. */
	pct?: number;
	/** Regular close prior to the session `px` belongs to. */
	prevClose?: number;
	/** Shares traded in the session; absent outside regular hours or when unknown. */
	volume?: number;
	/** `live` during the regular session; `close` for the last regular close outside it. */
	basis: 'live' | 'close';
	/** For `close`, the session date (`YYYY-MM-DD`, New York) the close belongs to, where known. */
	closeDate?: string;
	/** Effective server cadence in ms (4 s when hot, rotated above `HOT_MAX`, or tier cadence). */
	refreshMs?: number;
	/** Epoch ms when the upstream sweep priced it. */
	at: number;
}

/* ---- Extended hours ----------------------------------------------------- */

/**
 * `night` is Nasdaq's Night Session, 21:00–04:00 ET: the night print, from the
 * quote page or the chart read (`domain/extendedPrint` `pickNightPrint`),
 * measured from the headline's close. Before the night's first trade, or on a
 * night the market calendar does not state, the answer is the evening's
 * after-hours print and says `post` (`design/overnight-session.md`, B1).
 */
export type Session = 'pre' | 'post' | 'night' | 'closed';

/**
 * The pre- or post-market print, when there is one.
 *
 * Separate from `ApiSnapshot` because it is a different fact with a different
 * lifetime: a regular-session close stands all night, while an after-hours
 * print is only meaningful attached to the session that produced it.
 */
export interface ApiExtended {
	symbol: string;
	session: Session;
	px?: number;
	/** Change against the regular-session close. */
	change?: number;
	pct?: number;
	volume?: number;
	/**
	 * When `px` traded, epoch ms — the trade's own time, which the quote header
	 * shows on the reader's clock. The newer of the extended-trading page's
	 * trades table (about fifteen minutes behind; Eastern wall clock, dated by
	 * the session) and the chart read's last extended minute (about one behind),
	 * and always inside the session (`domain/extendedPrint`; owner, 9 November
	 * 2026). A print that cannot be dated inside its session is not sent: no
	 * `px` without a `tradedAt`. Never `at`, which is when we asked.
	 */
	tradedAt?: number;
	/** When the server read it, epoch ms. Not a trade time. */
	at: number;
	/**
	 * How long the server holds one read of the print, ms — the slowest a new
	 * trade can reach the page however often it asks. The hold of whichever
	 * read the print came from (both a minute). The header's line says
	 * the slower of this and its own interval. Absent on a `closed` answer.
	 */
	refreshMs?: number;
}

/**
 * How many names the market map is built from: the S&P 500, which is 503 lines
 * rather than 500 because a few companies are in it with two share classes.
 *
 * Quoted on the map's caption. The count the map *draws* is whatever State
 * Street's holdings list on the day, and the client draws fewer on a narrow
 * viewport — see the map page — so this names the index rather than holding
 * the map to a number.
 */
export const MAP_UNIVERSE = 'S&P 500';

/* ---- Bars --------------------------------------------------------------- */

/** The ranges the chart toolbar offers. */
export const BAR_RANGES = ['1D', '5D', '1M', '3M', '6M', '1Y', '5Y'] as const;
export type BarRange = (typeof BAR_RANGES)[number];

/**
 * One bar. `date` is `YYYY-MM-DD` for daily bars and an ISO instant for
 * intraday, which is why it is a string rather than a number: the caller
 * displays it, and the two ranges want different precision.
 *
 * `volume` is optional because the intraday feed is a price line — it carries
 * no per-bar volume at all. Writing a zero there would be indistinguishable
 * from a genuinely untraded minute, so an intraday bar simply has none.
 */
export interface ApiBar {
	date: string;
	open: number;
	high: number;
	low: number;
	close: number;
	volume?: number;
	/**
	 * The extended session an intraday bar belongs to: `pre` is 04:00–09:30 ET,
	 * `post` 16:00–20:00, `night` the Night Session, 21:00–04:00 — whose
	 * evening minutes belong to the next trade date. Absent on a regular-session bar and on every daily
	 * bar, so `/api/bars` never carries it — only `/api/bars/{symbol}/extended`
	 * does, and every bar that route answers has one.
	 */
	session?: ApiBarSession;
}

/** The extended sessions an intraday bar can be marked with. */
export type ApiBarSession = 'pre' | 'post' | 'night';

/**
 * `GET /api/bars/AAPL/sessions` — the intraday sessions this deployment has
 * stored for one name, which `5D` draws.
 *
 * Nasdaq's chart feed serves one session of minute prices and nothing before
 * it, so a five-session intraday chart is built from sessions a scheduled run
 * kept as each one closed (`domain/intraday.ts`). This route answers only the
 * stored part; the client draws the newest session from the `1D` read it
 * already makes, so `5D` and `1D` agree on today, and ends every session on
 * that day's daily close, so `5D` agrees with `1M` (`domain/fiveDay.ts`).
 *
 * Public, like every other part of the chart, and never edge-cached longer
 * than the process holds it.
 */
export interface ApiIntradayHistory {
	symbol: string;
	/**
	 * Whether this deployment keeps intraday sessions at all. With `false`
	 * there is no database and `sessions` is always empty — `5D` is five daily
	 * closes and says why — as distinct from `true` with too few sessions yet,
	 * which is a fresh deployment or a name nobody had opened. The same job
	 * `durable` does for chatter history.
	 */
	durable: boolean;
	/** Minutes per point. 15. */
	interval: number;
	/** Stored sessions holding this name, oldest first. */
	sessions: ApiIntradaySession[];
	/**
	 * `YYYY-MM-DD` of stored sessions for which this name was read and the read
	 * failed. A gap is a session we did not collect, never a session with no
	 * prices, and the chart does not draw one as either.
	 */
	gaps: string[];
}

/**
 * `GET /api/map/sessions` — the stored sessions the market map can replay
 * (`design/heatmap-replay.md`). Read out of the same newest-six session
 * documents `5D` reads, so it costs no database read of its own.
 */
export interface ApiMapSessions {
	/**
	 * Whether this build keeps sessions at all, as on `ApiIntradayHistory`.
	 * `false` is the memory driver: no Replay button, unless a session was
	 * stored by hand in this process (it lasts until the restart).
	 */
	durable: boolean;
	/** Newest first. Only sessions stored with their bases — see `ApiMapReplay.moves`. */
	sessions: ApiMapSessionEntry[];
}

export interface ApiMapSessionEntry {
	/** `YYYY-MM-DD`, the exchange's calendar. Never shifted for the reader. */
	date: string;
	/** When the session closed, with the exchange's offset: `…T16:00:00-05:00`, or `…T13:00:00-05:00`. */
	closeAt: string;
	/** Frames in the session: 26, or 14 on an early close. */
	frames: number;
	/**
	 * The session before it, when the session list proves it: the stored
	 * session immediately before, with no weekday between them. Absent
	 * otherwise — the caption then says "the previous close" without a date.
	 */
	previous?: string;
}

/**
 * `GET /api/map/sessions/2026-11-05` — one stored session as the map's frames.
 *
 * Weights, sectors and names are not here: the page has them from
 * `/api/overview` and overlays these moves on the same rows, so a replay is
 * today's members and weights coloured by that session.
 */
export interface ApiMapReplay {
	/** `YYYY-MM-DD`, the exchange's calendar. Never shifted for the reader. */
	date: string;
	durable: boolean;
	/** `stored` for a finished session; `live` is reserved for today, so far (phase 2). */
	origin: 'stored' | 'live';
	/** Minutes between frames. 15. */
	interval: number;
	/**
	 * Each frame's instant with the exchange's offset, oldest first: 09:45,
	 * 10:00 … the close. A frame is the price as of that instant; the last is
	 * the official close, so the last frame is the map after the close.
	 */
	frames: string[];
	/**
	 * Each current member's move from the previous session's official close at
	 * each frame, in percent to two places. `null` before the name's first
	 * print in the session. A bucket with no print shows the last print before
	 * it within the session, never across sessions. A member with no row is
	 * not here at all: see `missing`.
	 */
	moves: Record<string, (number | null)[]>;
	/**
	 * Current members with no moves: not collected that session, failed, or
	 * stored without a base. Counted against today's membership, never read
	 * from the stored gaps (a session stored without the index lists none).
	 */
	missing: string[];
	/** When the run that wrote the session finished, epoch ms. */
	collectedAt: number;
}

/** One regular session of one name, at fifteen-minute closes. */
export interface ApiIntradaySession {
	/** `YYYY-MM-DD`, the exchange's calendar. */
	date: string;
	/**
	 * When the session closed, with the exchange's offset:
	 * `2026-10-30T16:00:00-04:00`, or `…T13:00:00-05:00` on an early close.
	 */
	closeAt: string;
	/**
	 * Oldest first. A fifteen-minute bucket with no print has no point, rather
	 * than a carried-forward price.
	 */
	points: ApiIntradayPoint[];
}

export interface ApiIntradayPoint {
	/**
	 * The start of the bucket, with the exchange's offset:
	 * `2026-10-30T09:30:00-04:00`. Explicit rather than `Z`, so it reads as the
	 * exchange time it is and survives a daylight-saving change unambiguously.
	 */
	at: string;
	/** The last price in the bucket. */
	close: number;
}

/* ---- The company record ------------------------------------------------- */

/**
 * Analyst coverage: where the price target and the consensus both come from.
 *
 * `analystCount` is the number of firms behind the *target*, which is not
 * always the number behind the buy/hold/sell split — the two are published
 * separately and a firm can rate without publishing a target.
 */
export interface ApiTargets {
	low?: number;
	mean?: number;
	high?: number;
	/** The upstream's own word: "Buy", "Hold", "Sell". */
	consensus?: string;
	analystCount: number;
	buy: number;
	hold: number;
	sell: number;
	/**
	 * `true` when Nasdaq published a target but it is not shown: a recent
	 * split, and the target could not be shown to be in new shares
	 * (`domain/splits.ts` `perShareShown`). `low`, `mean` and `high` are then
	 * absent. Drawn as a dash in the target's slot, never as "no published
	 * target", which would be false. Absent otherwise.
	 */
	withheld?: true;
}

/**
 * Short interest, finviz's (owner, 6 November 2026): its quote page as the
 * daily scrape read it on the morning of `asOf` (`domain/finvizShort.ts`).
 * Absent — never zero — when finviz has no row for the name, printed no
 * shares short, or the run is more than a week old.
 */
export interface ApiShortInterest {
	/** finviz's Short Interest, shares. */
	shares: number;
	/** finviz's Short Float, in percent. Absent when it printed none. */
	percentOfFloat?: number;
	/** finviz's Shs Float, a share count. */
	floatShares?: number;
	/** finviz's Short Ratio, in days. */
	daysToCover?: number;
	source: 'finviz';
	/** `YYYY-MM-DD`, the New York day finviz's page was read. */
	asOf: string;
	/**
	 * `YYYY-MM-DD`, FINRA's settlement date, from Nasdaq's short-interest
	 * table — present only when Nasdaq's shares short are finviz's within 1%,
	 * the same report (`domain/finvizShort.ts` `sameReport`). Settled twice a
	 * month and published about eight business days later.
	 */
	settlementDate?: string;
	/** Change against the previous settlement, in percent; Nasdaq's, under the same match. */
	changePct?: number;
}

/** Open-interest and volume ratios across every listed expiry. */
export interface ApiPositioning {
	putCallOI?: number;
	putCallVolume?: number;
	totalCallOI?: number;
	totalPutOI?: number;
	expiryCount?: number;
}

/** Total returns in percent over the window each field names. */
export interface ApiReturns {
	d5?: number;
	m1?: number;
	m3?: number;
	m6?: number;
	y1?: number;
	/** The 5-session return minus the benchmark's over the same sessions. */
	relative5d?: number;
}

export interface ApiEarningsDate {
	/** `YYYY-MM-DD`. */
	date: string;
	/** Time of day, as the upstream words it. Often empty. */
	hour: string;
	epsEstimate?: number;
	/** The fiscal period being reported, e.g. "Sep 2026". */
	period?: string;
	/**
	 * Zacks projected this date from the company's past reporting dates; the
	 * company has not announced it, and it may move. Absent means confirmed.
	 *
	 * Disclosed rather than dropped: a projection is still the best date there
	 * is, but it must not read as one the company set. A projected date never
	 * carries an `hour`, so the reaction windows' slot inference does not lean
	 * on it.
	 */
	estimated?: true;
}

/**
 * Everything the drawer knows about one company, in a single response.
 *
 * One request rather than eight: the composition happens server-side because
 * that is where the upstreams are reachable and where the hour-long cache
 * lives. None of this ticks — a P/E, a short-interest report and a price target
 * are the same figures a minute later — so it is fetched once per symbol and
 * held, leaving the request budget to the price snapshot that does move.
 *
 * `partial` names the upstreams that failed. It is not an error: a company with
 * no analyst coverage and no listed options is a normal state, and the record
 * is still worth rendering. It exists so the UI can distinguish "there is no
 * short interest for this name" from "the short-interest source was down",
 * which look identical in the data and mean different things to a reader.
 */
export interface ApiCompany {
	symbol: string;
	name: string;
	/**
	 * Nasdaq's classification, from its screener feed — the map's labels — and
	 * from the quote summary only where the feed lacks the name. `industry`
	 * ("Computer Manufacturing") is the terminal header's tag; `sector`
	 * ("Technology") stands in for it where no industry is published.
	 */
	sector?: string;
	industry?: string;
	exchange?: string;
	assetClass?: string;

	/**
	 * Shares outstanding, as Nasdaq publishes them: the screener feed's cap
	 * over the close it was stated at (`domain/marketCap.ts`). The header and
	 * Key statistics multiply it by the headline price they draw, so the cap
	 * moves with the price on screen and matches the screener's row (#405).
	 * Absent for a name the feed does not list (funds) or around a recent
	 * split (`domain/splits.ts`).
	 */
	sharesOutstanding?: number;
	/**
	 * `sharesOutstanding` at the price store's price when the record was
	 * answered, whole currency units. Absent without either. The page draws
	 * its own `capAt(sharesOutstanding, px)`; this is for callers with no
	 * snapshot.
	 */
	marketCap?: number;
	peTTM?: number;
	peForward?: number;
	epsTTM?: number;
	epsForward?: number;
	/**
	 * Forward earnings growth in percent, from trailing to forward EPS.
	 *
	 * Computed server-side because it is the missing half of a PEG ratio: the
	 * old code divided P/E by a constant fraction of forward P/E and called the
	 * result PEG, which is not what PEG is. `peTTM / earningsGrowthForward` is.
	 * Absent when either EPS is missing or trailing EPS is not positive, since
	 * growth from a loss is not a meaningful denominator.
	 */
	earningsGrowthForward?: number;
	/** Indicated annual dividend yield, already in percent. */
	dividendYield?: number;
	annualDividend?: number;
	beta?: number;
	week52Low?: number;
	week52High?: number;
	avgVolume?: number;

	targets?: ApiTargets;
	shortInterest?: ApiShortInterest;
	positioning?: ApiPositioning;
	returns?: ApiReturns;
	earnings?: ApiEarningsDate;

	/** Upstreams that failed, by name. Empty when everything answered. */
	partial: string[];
	at: number;
}

/* ---- Reported earnings -------------------------------------------------- */

/**
 * One quarter that has already been reported.
 *
 * `reported` is the field the whole panel turns on. Every other figure here is
 * an accounting number, but this one is a *date on the tape*, and it is what
 * lets the client line the print up against the daily bars and measure the four
 * moves around it. A row without one would be a row whose reaction cannot be
 * computed, so the server drops it rather than sending it.
 *
 * Three fields are optional in the strong sense this repository means: no
 * keyless upstream publishes them at all, so they are always absent today
 * rather than absent for this symbol. They are on the contract because the
 * columns that would show them are on screen, and a reader of this file should
 * be able to see why those columns are permanently em dashes:
 *
 * - `revenueEstimate` — Nasdaq's analyst endpoints forecast EPS only.
 * - `guidance` — nothing free carries it in any form.
 * - `hour` — the calendar knows `bmo`/`amc` for a *scheduled* report and
 *   answers `time-not-supplied` for every past one.
 *
 * If a source for any of them ever appears, the field is already here and the
 * column already draws it.
 */
export interface ApiEarningsPrint {
	/** The fiscal quarter reported, as the upstream words it — e.g. `Jul 2026`. */
	period: string;
	/** The session the print landed on, `YYYY-MM-DD`. */
	reported: string;
	/** `bmo`, `amc`, or absent. Always absent for a reported quarter — see above. */
	hour?: string;
	epsEstimate?: number;
	epsActual?: number;
	/** Whole units of the listing's currency, never millions and never a string. */
	revenueEstimate?: number;
	revenueActual?: number;
	/** The company's own outlook, in its own words. See above. */
	guidance?: string;
}

/**
 * `GET /api/reports/2026-11-19` — every company on one day of Nasdaq's
 * earnings calendar: who reported (or is scheduled to), for which fiscal
 * quarter, and the EPS estimate and actual where the calendar carries them.
 * The X poster reads it to find the large companies that reported lately
 * (`domain/socialPost.ts`); nothing on screen does.
 */
export interface ApiReportDay {
	/** `YYYY-MM-DD`, Eastern — the calendar's own day. */
	date: string;
	prints: {
		symbol: string;
		/** The fiscal quarter as the surprise table words it: `Sep 2026`. */
		period: string;
		epsEstimate?: number;
		epsActual?: number;
	}[];
}

/**
 * The reported quarters behind the drawer's Earnings tab, newest first.
 *
 * **Four is the number, and the panel says four.** Nasdaq answers with exactly
 * four quarters for every symbol, and no parameter raises it. The design this
 * was drawn from asks for eight, and the honest response is the one the social
 * panel already makes for its own short window: report the span actually
 * sampled rather than draw eight slots and dash half of them. `quarters` is on
 * the wire so the client labels what it got — "last four quarters", "Median ·
 * 4Q" — instead of asserting a number this upstream cannot support.
 *
 * An empty list is an ordinary answer, not a failure: a listing that has never
 * reported has no quarters, and a fund never will.
 */
export interface ApiEarningsHistory {
	symbol: string;
	prints: ApiEarningsPrint[];
	/** How many quarters came back. The panel labels itself from this. */
	quarters: number;
	/**
	 * Which read the report dates came from: Nasdaq's surprise table, or — while
	 * that table is silent — its day-by-day earnings calendar, searched for each
	 * quarter. Both carry Zacks's figures; the table wins when it answers.
	 */
	origin: 'surprise' | 'calendar';
	/**
	 * Quarters the income statement shows as reported that the calendar search
	 * could not place, worded like `period`. Absent when the history is whole.
	 * Present, the history is partial and the panel says so — three prints with
	 * one missing is not a company with three quarters on file.
	 */
	missing?: string[];
	at: number;
}

/* ---- The filed income statement ----------------------------------------- */

/**
 * One quarter's income-statement lines, in whole US dollars, as filed.
 *
 * Every line is optional in the strong sense: a missing line is one the filer
 * does not tag, never a zero. Four in ten large filers have no cost of revenue,
 * one in ten splits sales and marketing from G&A, and a bank has no operating
 * income line at all — so a statement here is whichever subset its filer files,
 * and the Flow view's shape follows it rather than a template.
 *
 * Signs are the filing's: an operating loss is a negative `operatingIncome`, a
 * tax benefit a negative `incomeTax`, a non-operating loss a negative
 * `nonOperating`. The figures are GAAP as filed — not adjusted, not "excluding
 * items" — because the filing is what this reads, and an adjusted figure is a
 * press release's argument rather than a line.
 *
 * `sellingGeneralAndAdministrative` is the combined line a filer that does not
 * split S&M from G&A files instead. A filer may tag both the split and the
 * total; the Flow view draws the split then, and never splits a combined line
 * by estimate.
 */
export interface ApiIncomeLines {
	revenue?: number;
	costOfRevenue?: number;
	grossProfit?: number;
	researchAndDevelopment?: number;
	sellingAndMarketing?: number;
	generalAndAdministrative?: number;
	sellingGeneralAndAdministrative?: number;
	/** Operating expenses *excluding* cost of revenue, where the filer totals them. */
	operatingExpenses?: number;
	operatingIncome?: number;
	/** Non-operating income less expense — the whole line, never one part of it. */
	nonOperating?: number;
	pretaxIncome?: number;
	incomeTax?: number;
	/** Attributable to the parent's shareholders, the figure a print is quoted at. */
	netIncome?: number;
	/** The bank lines. A bank's revenue is net of the interest it pays. */
	netInterestIncome?: number;
	noninterestIncome?: number;
	noninterestExpense?: number;
	creditProvision?: number;
}

export type ApiIncomeLine = keyof ApiIncomeLines;

/** One fiscal quarter: its span, its lines, and which of them were computed. */
export interface ApiIncomeQuarter {
	/** First and last day of the quarter, `YYYY-MM-DD`. */
	start: string;
	period: string;
	lines: ApiIncomeLines;
	/**
	 * The lines that are arithmetic rather than a filed figure. Today that is
	 * only a fiscal Q4, which a 10-K does not report: it is the year less the
	 * first nine months, both filed, and every line read that way is named here
	 * so the panel can mark it. Empty for an ordinary 10-Q quarter.
	 */
	derived: ApiIncomeLine[];
}

/**
 * The latest filed quarter, with the same quarter a year earlier.
 *
 * **Filed, not printed.** EDGAR has the statement when the 10-Q (or 10-K) is
 * filed, which for META is the day after the print and for JPM is weeks after
 * it. So this can be a quarter behind the earnings history; `filed` and
 * `period` are here so the panel says so — "Q3 reported 13 Oct; the filed
 * figures are Q2's" — rather than presenting last quarter as this one.
 *
 * `prev` is absent when the filer has no comparable quarter a year back — a
 * recent listing — and every Y/Y figure is then absent with it.
 */
export interface ApiIncomeStatement extends ApiIncomeQuarter {
	/** The filing's own fiscal year and quarter, where it states them. */
	fiscalYear?: number;
	fiscalQuarter?: 1 | 2 | 3 | 4;
	/** `10-Q`, `10-K`, or either's amendment. */
	form: string;
	filed: string;
	accession: string;
	prev?: ApiIncomeQuarter;
}

/**
 * Why a name has no statement. Each is an ordinary state, not a failure:
 *
 * - `no-filer` — SEC's ticker map does not list the symbol.
 * - `no-facts` — the filer exists and has no XBRL financial data at all. A fund
 *   (SPY) files N-CSRs and N-PORTs, not a 10-Q.
 * - `no-quarters` — facts, but no US GAAP quarter: a foreign private issuer
 *   (TSM) files a 20-F once a year under IFRS.
 * - `stale` — the latest quarterly figures are over a year old, so the filer
 *   has stopped filing 10-Qs; drawing its last one as "the latest quarter"
 *   would be the false currency this panel exists to avoid.
 */
export type ApiIncomeAbsence = 'no-filer' | 'no-facts' | 'no-quarters' | 'stale';

/**
 * One member of a breakdown the filing reports — a segment, or a product or
 * service — for the statement's quarter.
 */
export interface ApiSegmentFigure {
	/**
	 * The member as the filing writes it, `meta:FamilyOfAppsMember`. Stable
	 * from one quarter to the next, so it is what a node is keyed by.
	 */
	member: string;
	/** The filer's own name for it, from its label linkbase, else read off the member. */
	label: string;
	value: number;
	/** The same quarter a year earlier, as this filing states it. Absent when not filed. */
	prev?: number;
}

/** A revenue source, and the products or services the filing itself nests inside it. */
export interface ApiRevenueSegment extends ApiSegmentFigure {
	/**
	 * Present only when the filing breaks this segment down itself (META's
	 * Advertising and Other inside Family of Apps) and the parts are the whole
	 * of it. Never allocated by us.
	 */
	parts?: ApiSegmentFigure[];
}

/**
 * Where revenue came from, and what each reported segment earned.
 *
 * `by` says which breakdown `revenue` is. `segment` is the reported business
 * segments, which must sum to revenue within half a percent. `product` is the
 * product and service split, drawn instead only when the reported segments
 * are purely regions — Apple's Americas, Europe and Greater China — and the
 * products sum to revenue; a reader comes for iPhone against Services.
 * `operating` stays the *reported* segments' operating income either way, so
 * for a regional filer it names regions while `revenue` names products.
 *
 * Read from the filing's XBRL instance, which `companyfacts` leaves out, and
 * from the same filing as `statement`: every `prev` is the comparative column
 * of that filing, so no figure here pairs with a year-ago figure from another
 * document. `derived` is the fiscal Q4 case, exactly as on the statement.
 */
export interface ApiIncomeSegments {
	by: 'segment' | 'product';
	revenue: ApiRevenueSegment[];
	/** Operating income by reported segment, when the filing gives it for every one. */
	operating?: ApiSegmentFigure[];
	derived: boolean;
}

/**
 * Why there is no segment column. The first four are answers about the
 * filing; `failed` is the read failing, and is held for minutes, not hours.
 *
 * - `none` — no business segment carries revenue in the filing.
 * - `single` — one reportable segment, which is the company.
 * - `unbalanced` — the segments do not sum to revenue within half a percent,
 *   and an "Other" to make them would be invented.
 * - `too-large` — the instance is over what the server will read.
 * - `failed` — the SEC did not answer, in its own words.
 */
export type ApiSegmentsAbsence =
	| { reason: 'none' }
	| { reason: 'single' }
	| { reason: 'unbalanced'; sum: number; revenue: number }
	| { reason: 'too-large'; bytes: number; limit: number }
	| { reason: 'failed'; message: string };

/**
 * `GET /api/income/:symbol` — the filed income statement behind the Earnings
 * tab's Flow view.
 *
 * Exactly one of `statement` and `absent` is present. A name SEC has nothing
 * for answers 200 with `absent`, because a fund or a 20-F filer is a normal
 * state that must not raise the stale banner; a malformed symbol is a 404 and
 * SEC being down a 502, as everywhere.
 *
 * With a statement, at most one of `segments` and `segmentsAbsent` is
 * present. Neither means no segments were asked for: a bank, whose shape this
 * view draws without them, or a statement the flow refuses. The segment read
 * is settled apart from the statement, so its failure is `segmentsAbsent`
 * rather than a failed response.
 */
export interface ApiIncome {
	symbol: string;
	/** The filer's name as SEC has it, when SEC knows the filer. */
	filer?: string;
	statement?: ApiIncomeStatement;
	absent?: ApiIncomeAbsence;
	segments?: ApiIncomeSegments;
	segmentsAbsent?: ApiSegmentsAbsence;
	at: number;
}

/* ---- Company profile ---------------------------------------------------- */

/**
 * Who published one fact on the profile.
 *
 * - `nasdaq` — the company's listed name and website, as it gives them to Nasdaq.
 * - `sec` — the business address the company files with the SEC.
 * - `wikidata` — everything neither of those publishes: inception, founders,
 *   chief executive, headcount, the logo's file, and a headquarters for a
 *   listing the SEC has no address for. CC0.
 * - `wikipedia` — the summary: the lead of the English article the Wikidata
 *   entity links to. CC BY-SA 4.0, attributed under the text.
 */
export type ApiProfileSource = 'nasdaq' | 'sec' | 'wikidata' | 'wikipedia';

/** The facts of `ApiProfile` that carry a source. */
export type ApiProfileFact = 'name' | 'summary' | 'website' | 'headquarters' | 'founded' | 'founders' | 'ceo' | 'employees' | 'logo';

/**
 * The chief executive, only when Wikidata establishes the statement as the
 * current one — see `domain/profile.ts`, and Intel, whose nine CEO
 * statements include Robert Noyce's and establish none of them.
 */
export interface ApiProfileCeo {
	name: string;
	/** The year the statement says the term began. Absent when it gives none. */
	since?: number;
}

/** The latest headcount Wikidata dates, and the year it is for. */
export interface ApiProfileEmployees {
	count: number;
	/** `YYYY`, the year of its point in time. A figure without one is not sent. */
	asOf: string;
}

/**
 * The logo's file on Wikimedia Commons.
 *
 * The page draws `API.logo(symbol)`, never a Commons URL: `/api/*` is the only
 * thing it talks to. `page` is the file's own page, which carries its licence,
 * and is the link the tab puts beside the image.
 */
export interface ApiProfileLogo {
	/** `Intel logo 2023.svg`. */
	file: string;
	page: string;
}

/**
 * The Wikipedia article the summary is the lead of — what the attribution
 * under it links to, as CC BY-SA asks.
 */
export interface ApiProfileArticle {
	/** The canonical title, `Apple Inc.`. */
	title: string;
	/** `https://en.wikipedia.org/wiki/Apple_Inc.` */
	url: string;
}

/**
 * `GET /api/profile/:symbol` — the company profile at the top of Overview.
 *
 * Four reads settled independently (`server/profile.ts`): Nasdaq's company
 * profile, the SEC's submissions record, Wikidata, and the Wikipedia article
 * Wikidata's entity links to. Every fact is optional, and absent means the
 * source that publishes it has nothing — a fund has no founders, no CEO and
 * no article. `partial` names a read that *failed*, which is a different
 * state and is held for minutes rather than a day.
 *
 * `founded` is a date at the precision Wikidata gives it: `1968-07-18` to the
 * day, `1955` to the year, never a year padded out to the first of January.
 */
export interface ApiProfile {
	symbol: string;
	/** The company's name as Nasdaq lists it. */
	name?: string;
	/**
	 * The first paragraph of the company's English Wikipedia article, as
	 * Wikipedia has it. Wikipedia's only: no article, or a disambiguation
	 * page, is no summary — never another source's description instead.
	 */
	summary?: string;
	/** The article `summary` is from; present exactly when `summary` is. */
	article?: ApiProfileArticle;
	website?: string;
	/** `Santa Clara, CA`; `Hsinchu, Taiwan`; a city alone where only Wikidata knows it. */
	headquarters?: string;
	/** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, as precise as the source is. */
	founded?: string;
	founders?: string[];
	ceo?: ApiProfileCeo;
	employees?: ApiProfileEmployees;
	logo?: ApiProfileLogo;
	/** The Wikidata entity the facts came from, `Q248`, for the source link. */
	wikidata?: string;
	/** Which upstream each present fact came from. A fact that is absent has no entry. */
	sources: Partial<Record<ApiProfileFact, ApiProfileSource>>;
	/** Reads that failed: `nasdaq/profile`, `sec`, `wikidata`, `wikipedia`. Empty when all answered. */
	partial: string[];
	at: number;
}

/* ---- The option chain --------------------------------------------------- */

/**
 * One strike, both sides, as Nasdaq publishes them.
 *
 * Every figure is optional, and that is a property of real chains rather
 * than defensiveness: a strike far from the money has no two-sided market,
 * and Nasdaq prints `--` where it has no figure — for volume and open
 * interest as much as for a quote, and never a literal zero — so `--` arrives
 * as absent. There is no implied vol and no greek: no keyless source
 * publishes either honestly (`design/chain-from-nasdaq.md`, section 4).
 */
export interface ApiChainRow {
	strike: number;

	callLast?: number;
	callChange?: number;
	callBid?: number;
	callAsk?: number;
	putLast?: number;
	putChange?: number;
	putBid?: number;
	putAsk?: number;

	callVolume?: number;
	putVolume?: number;
	callOI?: number;
	putOI?: number;
}

export interface ApiExpiry {
	/** `YYYY-MM-DD`. */
	date: string;
	/** Whole days until expiry. A same-day expiry is `0`. */
	dte: number;
}

/**
 * One expiry's chain, windowed around the money.
 *
 * Nasdaq's whole chain runs to thousands of contracts — 1,799 strikes for
 * AAPL — so the strike window is applied server-side. The ratios and
 * `maxPain` are computed over the *whole* expiry before windowing, because
 * open interest far from the money is exactly what moves them.
 */
export interface ApiChain {
	symbol: string;
	/**
	 * The price store's price, as the terminal header shows it. Absent when no
	 * snapshot answered: then there is no spot rule, no in-the-money shading
	 * and no straddle, and the window sits on the middle strikes.
	 */
	spot?: number;
	/** Every listed expiry, ascending. What the expiry chips render. */
	expiries: ApiExpiry[];
	/** The expiry these rows belong to. */
	expiry: string;
	dte: number;
	rows: ApiChainRow[];
	/**
	 * The at-the-money straddle: the call's and put's bid/ask mids added, at
	 * the listed strike nearest spot. Absent without spot, or without a
	 * two-sided market on both legs there — never filled from the last trade.
	 */
	straddle?: number;
	/** The strike `straddle` was read at. */
	straddleStrike?: number;
	maxPain?: number;
	putCallOI?: number;
	putCallVolume?: number;
	/** Sums of the open interest published; a `--` adds nothing. */
	totalCallOI: number;
	totalPutOI: number;
	/** When we read the chain: Nasdaq's answer carries no time of its own. */
	at: number;
}

/* ---- The tape ----------------------------------------------------------- */

/**
 * CNN's Fear & Greed index.
 *
 * A composite of seven market-wide inputs, which settles a question the
 * simulated dataset left open: **fear & greed is a property of the market, not
 * of a symbol.** The per-symbol values this replaces were never a real
 * quantity, so it belongs on the tape and is shown as a market reading
 * wherever a symbol's panel displays it.
 */
export interface ApiFearGreed {
	/** 0–100. Below 50 is fear, above is greed. */
	score: number;
	/** CNN's own words: "extreme fear" … "extreme greed". */
	rating: string;
	at: number;
	previousClose?: number;
	weekAgo?: number;
	monthAgo?: number;
	yearAgo?: number;
}

/**
 * One sector's slice of the map: a GICS sector of the S&P 500.
 *
 * Membership, sector and weight are State Street's — the SPY holdings file and
 * the Select Sector SPDR that holds each name (`server/sources/ssga.ts`). The
 * industry is Nasdaq's label for the company, nested under the GICS sector it
 * does not belong to a scheme with; and `marketCap` is Nasdaq's whole-company
 * share count at the price store's price — the terminal header's and the
 * screener's figure (`domain/marketCap.ts`, #405) — which counts Alphabet's two
 * share classes once each at full size and is therefore not what the tiles are
 * sized by.
 *
 * **`weight` is index weight, in percent of SPY.** It is the tile's area, and
 * per share class, so GOOGL and GOOG are each their own line rather than two
 * copies of the company. It is deliberately not called `cap`: everywhere else
 * on the wire `cap` is dollars.
 *
 * **`pct` is the last regular session's move, at every hour** — today's during
 * the session, and the most recent completed session's before the open, after
 * the close and overnight, which is what the reference map shows. It is the
 * price store's (`server/prices.ts`): its `live` basis in the session, its
 * `close` basis outside it. It is absent for a name whose move could not be
 * established; see `domain/lastSession.ts`. A sector's `pct` is weighted over the names that
 * have one, and over all of them rather than the tiles a viewport draws.
 */
export interface ApiSectorHeat {
	/** A GICS sector name: "Information Technology", "Financials"… */
	name: string;
	/**
	 * The Select Sector SPDR that holds the sector — `XLK`, `XLF`… — as State
	 * Street partitions SPY. On the wire so the terminal's rail can quote the
	 * sector as a fund without a second copy of the table in client code
	 * (`SECTOR_FUNDS` in `server/sources/ssga.ts` is the only one). Every
	 * sector has one: membership *is* which fund holds a line.
	 */
	fund: string;
	/** The sector's share of the index, in percent. */
	weight: number;
	/** Weighted move; absent when no member has one. */
	pct?: number;
	names: {
		/** As State Street spells it: `BRK.B`. */
		symbol: string;
		name: string;
		/** Nasdaq's industry for the company. Blank where Nasdaq has none —
		 * the map files those under the sector's own name. */
		industry: string;
		/** Weight in the index, in percent. The tile's area. */
		weight: number;
		pct?: number;
		/** The whole company's market cap, whole currency units: shares at the store's price. Absent without either. */
		marketCap?: number;
	}[];
}

/**
 * The market-wide read: the map, the breadth count, the session and the index.
 *
 * The map's sectors, the breadth count and the rail's movers are reductions of
 * one set of rows — the S&P 500's last-session moves — so they cannot disagree.
 * Breadth is counted over the whole index rather than the drawn tiles —
 * counting tiles would make "how many names are green" a fact about the layout
 * instead of the market.
 */
export interface ApiOverview {
	fearGreed?: ApiFearGreed;
	/** The upstream's own word for the session: "Open", "Closed", "Pre Market". */
	status: string;
	/**
	 * The session the tape is in — most of the map's stored prices'. Read from
	 * the price store rather than from `status`, which is SPY's. Absent when Nasdaq used a
	 * word `domain/session.ts` does not know.
	 */
	session?: TapeSession;
	/**
	 * The session now, by Nasdaq's market calendar (`sessionNow` in
	 * `domain/session.ts`): the top bar's word and dot, and nothing else.
	 * Differs from `session` outside the regular session, when the store's
	 * prices are a capture of the last close — `post` the next morning and all
	 * weekend. Absent when neither the calendar nor a sweeping store says.
	 */
	sessionNow?: TapeSession;
	/**
	 * Outside the regular session, the `YYYY-MM-DD` of the completed session
	 * the map's moves describe. Absent during the session, when they are
	 * today's, and absent if Nasdaq's quote page did not date it.
	 */
	lastSession?: string;
	/** `YYYY-MM-DD` State Street's holdings — the membership — are as of. */
	membersAsOf?: string;
	/** Members drawn with no move because none could be established. */
	unpriced: number;
	advancing: number;
	declining: number;
	/** Members whose move is exactly zero: priced, neither up nor down. */
	unchanged: number;
	sectors: ApiSectorHeat[];
	/**
	 * Why the map has nothing to draw, in the failing upstream's words — State
	 * Street's, usually. Carried here rather than as the response's status
	 * because the session status and fear & greed in the same answer are
	 * fine, and the shell reads those.
	 */
	mapError?: ApiError;
	at: number;
}

/**
 * The session a move on the tape was measured in: over the day (`regular`,
 * and `closed` once it has ended), or since the last close (`pre`, `post`).
 * `domain/session.ts` reads it from Nasdaq and says what it means; it is spelled
 * out here because this file imports nothing.
 */
export type TapeSession = 'regular' | 'pre' | 'post' | 'night' | 'closed';

/* ---- The screener ------------------------------------------------------- */

/**
 * The columns `GET /api/screen` can filter and sort on, as the URL spells them.
 *
 * Three kinds (`domain/marketScreen.ts` holds the table): numbers take `gt`,
 * `gte`, `lt` and `lte`; categories take `is` and `not`, with `|` between
 * alternatives; text takes `has` and `is`. Anything else is a 404.
 */
export type ScreenColumn =
	| 'sym'
	| 'name'
	| 'sector'
	| 'industry'
	| 'exchange'
	| 'country'
	| 'px'
	| 'pct'
	| 'cap'
	| 'pe'
	| 'dy'
	| 'beta'
	| 'rsi'
	| 'rel5d'
	| 'cons'
	| 'today';

export type ScreenOp = 'gt' | 'gte' | 'lt' | 'lte' | 'is' | 'not' | 'has';

/** One filter as the URL carries it: `f=cap:gt:10000000000`. */
export interface ApiScreenFilter {
	column: ScreenColumn;
	op: ScreenOp;
	/** As written: a plain number for a number column, words otherwise. */
	value: string;
}

/**
 * One listing in the screener: every common-stock listing has one.
 *
 * Identity, sector, industry, country and cap are Nasdaq's roster (the cap a
 * session or more late, which sizes a company correctly); `exchange` is
 * Nasdaq's per-exchange lists. `px` and `pct` are the price store's, the
 * regular session's at every hour, and absent for a name the store has not
 * priced. The per-company columns from `pe` to `analysts` are the column
 * warmer's, which reads only listings over `ApiScreen.columns.floor`: below it,
 * or before the warmer has reached a name, they are absent — never zero.
 */
export interface ApiScreenRow {
	symbol: string;
	name: string;
	sector: string;
	industry?: string;
	exchange?: 'NYSE' | 'Nasdaq' | 'NYSE American';
	country?: string;
	/**
	 * Nasdaq's share count at `px`, whole currency units (`domain/marketCap.ts`):
	 * the same figure the terminal header draws at the same price, and the one
	 * the `cap` filter, sort and presets read. Absent with no `px`, and for a
	 * name whose split is recent, until Nasdaq's can be shown restated
	 * (`domain/splits.ts`).
	 */
	marketCap?: number;
	px?: number;
	/** In percent. */
	pct?: number;
	peTTM?: number;
	/** Percent. */
	dividendYield?: number;
	beta?: number;
	/** Daily RSI 14 — the same definition the Signals tab uses. */
	rsi14?: number;
	/** 5-session return minus the benchmark's, in percent. */
	relative5d?: number;
	/** The upstream's consensus word, e.g. "Buy". */
	consensus?: string;
	analystCount?: number;
	/**
	 * The screener's Today column (`todayOf` in `domain/marketScreen.ts`): the
	 * day's move of at least 0.5% either way, kept `UP` or `DOWN` only where RSI
	 * and the consensus word do not argue against it, else `MIXED`. A screen of
	 * the day's tape, not Signal Read, and never in its words (#417). Absent
	 * with no move.
	 */
	today?: 'UP' | 'DOWN' | 'MIXED';
}

/**
 * One page of a search over every listing, and what it can and cannot say.
 *
 * `total` counts every match, not the page. Each filter carries `unchecked`:
 * how many names passed every other filter but have no value in this filter's
 * column, so the filter could not check them and they are not in `total`.
 * `blocking` is set only when nothing matched: the filter whose removal frees
 * the most names, and how many.
 */
export interface ApiScreen {
	rows: ApiScreenRow[];
	total: number;
	page: number;
	pages: number;
	pageSize: number;
	/** Every listing searched. */
	universe: number;
	sort: ScreenColumn;
	dir: 'asc' | 'desc';
	filters: (ApiScreenFilter & { unchecked: number })[];
	/** Matches with a value in the sort column, when fewer than `total` have one. */
	sortedOver?: number;
	blocking?: { index: number; wouldShow: number };
	prices: {
		/** `live` in the session; `close` is the last regular close and its move. */
		basis: 'live' | 'close' | 'none';
		/** For `close`, the session it closed, where the store dated it. */
		closeDate?: string;
		/** The oldest price on the page's population, epoch ms. */
		asOf?: number;
		/** Listings the store holds a price for. */
		priced: number;
	};
	columns: {
		/** Market cap a listing needs before the warmer reads its columns. */
		floor: number;
		eligible: number;
		warmed: number;
		/**
		 * When the warmer last finished a pass, epoch ms — this process's, or,
		 * before its first, the pass whose saved table it restored at start.
		 */
		at?: number;
	};
	/** The sectors present, for the filter builder. */
	sectors: string[];
}

/* ---- Lookup and the wire ------------------------------------------------ */

export interface ApiMatch {
	symbol: string;
	name: string;
	/** Security type, e.g. "Common Stock", "ETF". */
	type: string;
	exchange: string;
}

/**
 * A published article: Nasdaq's wire, or — for one symbol — GDELT coverage
 * we collected and stored (`origin: 'gdelt'`).
 *
 * The two arrive in one list, newest first, because a reader asking "what is
 * the news on this company" is not asking who indexed it. What differs is
 * disclosed per item rather than hidden: a GDELT item's `source` is the
 * publisher's domain (`cnbc.com`), its `at` is when GDELT processed it (the
 * files carry no publication time), and it has no summary, because only the
 * headline is ours to show. The News tab cites GDELT once when any is drawn.
 */
export interface ApiNews {
	id: string;
	title: string;
	/** Publication. Absent when the feed names none — never a stand-in. */
	source?: string;
	/** Published at, epoch ms. Absent when the feed carries no usable date. */
	at?: number;
	url: string;
	/** Empty when the source carries none, which GDELT never does. */
	summary: string;
	/** Tickers the upstream tagged. Often empty, so never a filter key. */
	related: string[];
	category?: string;
	/** `gdelt` for stored GDELT coverage. Absent for Nasdaq's wire. */
	origin?: 'gdelt';
	/**
	 * GDELT only: `about` when the headline names the company, `mentions` when
	 * only the article's body does. Both are drawn; the tier is kept so a
	 * later view can tell them apart.
	 */
	tier?: 'about' | 'mentions';
}

/* ---- The crowd ---------------------------------------------------------- */

/**
 * Retail positioning, from Stocktwits' tagged messages.
 *
 * This is the one place where naming the source is part of reporting the
 * number honestly. It is not "the crowd" and it is not a survey: it is the
 * bull/bear split of the subset of recent messages whose authors chose to tag
 * one, which is roughly a third of them. `tagged` and `messages` are both
 * returned so the UI can say what the split is *of* — a 90% bullish reading
 * over ten tagged messages is a different claim from the same figure over a
 * thousand, and a panel that showed only the percentage would conflate them.
 */
export interface ApiCrowd {
	symbol: string;
	/**
	 * Percent of tagged messages marked bullish, and its complement.
	 *
	 * Both absent when `tagged` is 0 — a name nobody has tagged has no split,
	 * and 50/50 would be a fabrication that reads as genuine ambivalence.
	 */
	bullish?: number;
	bearish?: number;
	/** How many of the sampled messages carried a sentiment tag. */
	tagged: number;
	/** How many messages were sampled. */
	messages: number;
	/** People following the symbol on the platform. A slow-moving audience size. */
	watchers?: number;
	/**
	 * Message counts per hour, oldest first — the buzz series.
	 *
	 * Hours, not days, and that is a limit of the source rather than a choice.
	 * The stream pages 30 messages at a time and an active name burns through
	 * that in a few hours, so the days of history the panel was designed around
	 * would cost hundreds of requests to reconstruct. What is cheap and real is
	 * the last several hours at hourly resolution, so that is what this is, and
	 * `spanHours` exists so the panel can label itself with the window it
	 * actually got instead of a fixed claim about fourteen days.
	 *
	 * A zero count inside the window is a real observation — the sample is
	 * complete over its own span, which runs from the oldest message sampled to
	 * the read, so the last bucket is the hour the stream was read in — but the
	 * series never extends past the oldest message sampled, because absence of
	 * data is not absence of chatter. See `domain/buzz.ts`.
	 */
	buzz: { date: string; count: number }[];
	/**
	 * The most recent bucket against the mean of the rest, in percent. Absent
	 * when nothing was posted in the hours before it.
	 */
	buzzDelta?: number;
	/** Hours from the oldest message sampled to the read. */
	spanHours?: number;
	at: number;
}

/* ---- Reddit chatter ------------------------------------------------------
 *
 * The one part of this contract served from our own database rather than
 * read through to an upstream, and the docblock on
 * `lib/server/history/ports.ts` explains why that exception exists: ApeWisdom
 * and Tradestie answer *what is happening now* and keep no archive, so a
 * multi-week series can only be accumulated, never fetched.
 *
 * Two fields appear on every shape here and are not decoration:
 *
 * **`origin`** says whether a reading came from our store or straight from the
 * upstream. Both are real; they differ in age, and the panel labels which it
 * got rather than implying live.
 *
 * **`durable`** says whether this deployment keeps history at all. Without it
 * an empty `series` is ambiguous between "nothing collected yet" and "this
 * build does not collect", and those want different words on screen.
 * ------------------------------------------------------------------------ */

/** Where a chatter reading came from. Disclosed, never assumed. */
export type ApiSocialOrigin = 'stored' | 'live';

/**
 * One name's chatter, as counted across the investing subreddits.
 *
 * `mentions` is volume and carries no direction — a name at the top of this
 * list is being *talked about*, which is not the same as being liked, and the
 * two are conflated constantly. `score` is the direction, and it is absent for
 * most names because the source that reads tone covers one board and a few
 * dozen tickers. **Absent must not render as neutral**: on a -1..1 scale, 0 is
 * a reading of "the comments are balanced", which is a claim we do not have.
 */
export interface ApiSocialRow {
	symbol: string;
	mentions: number;
	/** Reddit upvotes behind those mentions — reach, as distinct from count. */
	upvotes: number;
	/** Comment tone, -1..1, where a source covers the name. */
	score?: number;
	/** Comments the tone was read from. Travels with `score` so a panel can
	 * say what the score is *of* — 0.5 over four comments is not 0.5 over four
	 * hundred, the same rule `ApiCrowd` follows for its tagged split. */
	comments?: number;
}

/** One hour of chatter across a series. */
export interface ApiSocialPoint {
	/** The hour, epoch ms. */
	at: number;
	mentions: number;
	upvotes: number;
	score?: number;
}

/** `GET /api/social` — the loudest names on Reddit right now. */
export interface ApiMarketSocial {
	/** The hour this covers, epoch ms. */
	at: number;
	rows: ApiSocialRow[];
	/** Names in the full snapshot, which is more than `rows` carries. */
	total: number;
	origin: ApiSocialOrigin;
	durable: boolean;
}

/**
 * `GET /api/social/AAPL` — one name now, and its accumulated history.
 *
 * Free to everyone, the history included (owner, December 2026: chatter
 * history is not one of the six Plus features).
 */
export interface ApiSymbolSocial {
	symbol: string;
	at: number;
	/**
	 * All absent when nobody mentioned the name this hour.
	 *
	 * Not `0`: the snapshot counted and found none, but rendering that as a
	 * zero reads as a statement about the name rather than about our sample.
	 * Most listings are in this state most of the time, and it is ordinary.
	 */
	mentions?: number;
	upvotes?: number;
	score?: number;
	comments?: number;
	/** 1-based position in the full snapshot. */
	rank?: number;
	/**
	 * Hourly, oldest first. Empty when none has been collected — see `durable`.
	 */
	series: ApiSocialPoint[];
	/** Latest hour against the mean of the prior ones, percent. */
	delta?: number;
	/**
	 * Hours inside the series window that were never collected.
	 *
	 * A gap is not a quiet hour. The scheduler was paused, the deploy was
	 * mid-revision, or the name sat below the tracking floor — none of which is
	 * "nobody posted", so the gaps are reported rather than drawn as zeros.
	 * (`ApiCrowd.buzz` *does* fill its gaps, correctly: its sample is complete
	 * over its own span. This one is not, and the difference is real.)
	 */
	gaps: number;
	origin: ApiSocialOrigin;
	durable: boolean;
}

/* ---- Ownership ----------------------------------------------------------- */

/**
 * One insider transaction, as the drawer's Ownership tab draws it.
 *
 * `price` is the field to read this shape by. It is **absent on a grant**,
 * because a grant of restricted stock has no market price — Nasdaq reports
 * `$0.00` and that is an absence wearing a number's clothes. The source layer
 * coerces it with `positive()` so it never arrives as a real zero, and the
 * panel renders an em dash. A `$0.00` under a column headed "Price" would be a
 * figure the reader cannot tell from a trade that happened at nothing.
 */
export interface ApiInsiderTrade {
	insider: string;
	/** The insider's role in the filing's words — `Director`, `Officer`. */
	relation: string;
	/** `YYYY-MM-DD`. */
	date: string;
	/** The upstream's own word for the transaction, rendered as it came. */
	type: string;
	/**
	 * What the transaction actually was.
	 *
	 * The distinction the whole tab turns on: `market-buy` and `market-sell` are
	 * decisions taken at the price they printed at, where `scheduled-sell` and
	 * `grant` happened on a timetable set months earlier. Folding those together
	 * into one "insider selling" figure destroys the only part worth reading.
	 */
	kind: 'market-buy' | 'market-sell' | 'scheduled-sell' | 'grant' | 'disposal' | 'other';
	shares: number;
	/** Execution price. Absent where there was no market price — see above. */
	price?: number;
	heldAfter?: number;
	/** Held directly, as opposed to through a trust or partnership. */
	direct: boolean;
}

/**
 * One institution's line on the register.
 *
 * `filed` is per holder and not per panel, and that is deliberate. 13Fs are
 * filed on each institution's own schedule: a name's largest holder can be
 * reporting to December while the rest of the register has filed to June, and a
 * single "change" column across those rows silently compares two different
 * quarters. The date travels with the row so the panel can mark the ones that
 * are behind.
 */
export interface ApiHolder {
	name: string;
	/** The quarter this holder filed to, `YYYY-MM-DD`. */
	filed: string;
	sharesHeld: number;
	/** Change since this holder's previous filing. Negative for a trim. */
	sharesChange?: number;
	changePct?: number;
	/** Position value in whole currency units — never thousands. */
	value?: number;
}

/** The upstream's Form 4 counters. */
export interface ApiInsiderSummary {
	buys3m?: number;
	sells3m?: number;
	trades12m?: number;
	sharesBought3m?: number;
	sharesSold3m?: number;
	sharesBought12m?: number;
	sharesSold12m?: number;
	sharesTraded12m?: number;
}

/** The 13F aggregates. */
export interface ApiInstitutionalSummary {
	/** Percent of shares outstanding held by institutions. */
	institutionalPct?: number;
	holders?: number;
	sharesHeld?: number;
	/** Total reported value in whole currency units. */
	value?: number;
	increasedHolders?: number;
	increasedShares?: number;
	decreasedHolders?: number;
	decreasedShares?: number;
	newHolders?: number;
	newShares?: number;
	soldOutHolders?: number;
	soldOutShares?: number;
}

/**
 * Everything the Ownership tab knows about one name.
 *
 * Both sentences are always present — each has a shape for an empty register —
 * so the panel never has to decide what to say when a name has no filings. An
 * empty `trades` list with an empty `partial` is a real answer: nobody has
 * filed a Form 4 on this symbol, which is the normal state for a fund.
 */
export interface ApiOwnership {
	symbol: string;
	insiderSentence: string;
	insiderSummary: ApiInsiderSummary;
	trades: ApiInsiderTrade[];
	institutionalSentence: string;
	institutional: ApiInstitutionalSummary;
	holders: ApiHolder[];
	/** The quarter most of the register filed to, `YYYY-MM-DD`. */
	modalFiling?: string;
	/** Shares added less shares trimmed across the register. */
	net?: number;
	/** Upstreams that failed, as distinct from ones that answered with nothing. */
	partial: string[];
	at: number;
}

/* ---- Signal reads -------------------------------------------------------- */

/** One check's verdict. The same four values as `CheckVerdict` in `domain/checks.ts`. */
export type ApiVerdict = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'ABSENT';

/**
 * One symbol's read, reduced to the meter — what the watchlist rail draws.
 *
 * Computed on the server by `readFor` in `domain/signalRead.ts`, the function
 * the terminal page builds its own read with, over the same five reads the
 * terminal loads: the company record, a year of daily bars, the crowd, the
 * ownership record and the earnings history. One request per row from the
 * browser instead of five, and only the verdicts cross the wire — a year of
 * bars and fifty Form 4 rows per name stay on the server, where `cache.ts`
 * already holds them for every tab.
 *
 * `meter` is one cell per check in check order; an `ABSENT` cell is a check
 * with no input, drawn as an outline, never as neutral. The counts are the
 * ones `Read` carries, so the hover title and the meter cannot disagree.
 *
 * `partial` names the reads that *failed* — `company`, `bars`, `crowd`,
 * `ownership`, `earnings`, or `company/<source>` and `ownership/<source>` for
 * one of those records' own upstreams. Those checks are absent here exactly as they are on the band when
 * the same read fails there, and the answer is held for a minute rather than
 * five, so an outage is not remembered as a name with no data.
 */
export interface ApiSignalRead {
	symbol: string;
	meter: ApiVerdict[];
	bullish: number;
	bearish: number;
	neutral: number;
	absent: number;
	/** The stance phrase `read()` puts in the sentence: "lean bullish", "are neutral". */
	stance: string;
	/**
	 * The sentence the band writes over this read, character for character
	 * (`Read.sentence`), for the sign-in screen's live card (#207). Copied off
	 * `readFor`'s answer by `server/read.ts`, never rebuilt from the counts, so
	 * a page that draws it says what `/terminal/<symbol>` says. Optional:
	 * the rail draws no sentence, and the open name's row, which is the band's
	 * own read reduced by `meterOf`, carries none.
	 */
	sentence?: string;
	/** `sentence` in its parts (`Read.parts`, #200): joined, exactly `sentence`. */
	parts?: ApiReadPart[];
	partial: string[];
	at: number;
}

/**
 * One part of a read's sentence — `ReadPart` in `domain/theRead.ts`, spelled
 * out here because this file imports nothing. `stance` carries the side its
 * colour is; `check` the full name of the check it names; `basis` is
 * "(on 10 of 11 checks)".
 */
export type ApiReadPart =
	| { kind: 'text'; text: string }
	| { kind: 'stance'; text: string; tone: 'bull' | 'bear' | 'ink' }
	| { kind: 'check'; text: string; check: string }
	| { kind: 'basis'; text: string };

/* ---- Macro --------------------------------------------------------------- */

/**
 * One FOMC meeting, from the Federal Reserve's own calendar.
 *
 * **The dates come from the Board and never from the release feed.** Nasdaq's
 * economic calendar carries its own `Fed Interest Rate Decision` row, but the
 * Board is the Federal Reserve saying when it meets, so the schedule is scraped
 * from the Board's page and the feed is read only for figures. (The feed once
 * looked a day late — September 2026's decision under the 17th — because its
 * `date=` answers for the day before; `sources/nasdaq.ts` now corrects that.)
 */
export interface ApiFomcMeeting {
	/** First day, `YYYY-MM-DD`. */
	start: string;
	/** Last day — the day the decision lands. */
	end: string;
	/** Whether this meeting carries projections and a press conference. */
	projections: boolean;
	/** The Board's own parenthetical, e.g. `notation vote`. */
	note?: string;
	/** When the minutes were released. Absent for a meeting still inside the embargo. */
	minutes?: string;
}

/**
 * One scheduled economic release.
 *
 * The three figures are **strings, not numbers**, and this is the one place the
 * wire deliberately breaks its own "numbers, not strings" rule. They are
 * published in mixed units within a single column — `0.2%`, `7.359M`,
 * `-73.30B`, `203K`, `55.3` — so there is no numeric type that carries them
 * without also throwing away what they mean. Nothing downstream does arithmetic
 * on them; they are printed.
 *
 * All three are optional and absent means absent: most series carry no survey
 * at all, so `consensus` is an em dash permanently rather than pending.
 */
export interface ApiRelease {
	/** `YYYY-MM-DD`, the day it is released in New York. */
	date: string;
	/** `HH:MM` on New York's clock; the feed's own words when it gives no `HH:MM`, empty when nothing. */
	time: string;
	eventName: string;
	actual?: string;
	consensus?: string;
	previous?: string;
}

/**
 * One median from the Summary of Economic Projections.
 *
 * A median, and labelled as one everywhere it is drawn. The published dot plot
 * is nineteen participants' dots and the spread between them is most of what it
 * is read for; this feed carries the middle value alone, so calling it a dot
 * plot would promise a distribution that is not on the wire.
 */
export interface ApiRateProjection {
	/** The feed's own horizon label — `Current`, `1st Yr`, `Longer`. */
	horizon: string;
	percent: number;
	/** False when this is the previous round carried forward rather than a new print. */
	reported: boolean;
}

/** One point on the Treasury par yield curve. */
export interface ApiCurvePoint {
	/** `1M`, `2Y`, `30Y`. */
	tenor: string;
	/** Months to maturity — what orders the curve, since `1M` sorts after `1Y` as text. */
	months: number;
	/** Par yield in percent: `4.34` is 4.34%. */
	yield: number;
}

/** One published session of the curve. */
export interface ApiCurveDay {
	date: string;
	points: ApiCurvePoint[];
}

/**
 * Where policy is set, and where cash actually trades.
 *
 * The target range comes from the New York Fed's own reference-rate feed rather
 * than from a constant, because a hard-coded policy rate is wrong within a
 * quarter and silently wrong at that.
 */
export interface ApiPolicyRates {
	targetLow?: number;
	targetHigh?: number;
	effr?: number;
	sofr?: number;
	/** The session these are effective for. They are published a day in arrears. */
	effectiveDate?: string;
}

/**
 * The whole macro view in one response.
 *
 * Four upstreams settled independently, so `partial` is the field that matters:
 * a dead release feed leaves the schedule, the band and the curve current, and
 * the panel scopes an error to the calendar rather than blanking the view.
 *
 * What is deliberately **not** here is any market-implied probability of a cut.
 * That number comes from fed funds futures and no free keyless source publishes
 * them; a curve-derived substitute would look exactly like the real thing and
 * be invented. The panel states the gap and draws the Committee's own median
 * path beside the curve the market actually trades.
 */
export interface ApiMacro {
	/** The server's day, `YYYY-MM-DD`. Every countdown is relative to it. */
	today: string;
	sentence: string;
	rates?: ApiPolicyRates;
	meetings: ApiFomcMeeting[];
	next?: ApiFomcMeeting;
	/** Sessions until the next decision day, counting it and not counting today. */
	sessions?: number;
	releases: ApiRelease[];
	projections: ApiRateProjection[];
	curve?: { latest?: ApiCurveDay; comparison?: ApiCurveDay };
	partial: string[];
	at: number;
}

/* ---- Congressional trades --------------------------------------------------
 *
 * The Politicians view: the periodic transaction reports members of Congress
 * file within 45 days of a trade, read once at ingest and stored
 * (`domain/congressArchive.ts`), answered here a window at a time. Section 9
 * of `design/politicians.md` sketched these shapes; they follow what the
 * store actually keeps.
 *
 * Paper filings are not here at all (owner, 1 November 2026): a scan is
 * never transcribed, so it has no rows, and the feed's table, counts and
 * sentence leave it out rather than counting what nobody read.
 * ------------------------------------------------------------------------ */

export type ApiChamber = 'house' | 'senate';
export type ApiParty = 'D' | 'R' | 'I';

/**
 * The feed's windows, by filing date. Six months are kept, so there is no 1Y.
 * The list is `WINDOWS` in `domain/congress.ts`, which is checked against this.
 */
export type ApiPoliticiansWindow = '14D' | '30D' | '90D';

/** A sitting member, as their chamber's own list has them. */
export interface ApiCongressMember {
	/** The bioguide ID, `S000250` — the key everywhere, and the member page's path. */
	id: string;
	/** As the chamber writes it: `Pete Sessions`. */
	name: string;
	party: ApiParty;
	chamber: ApiChamber;
	/** Postal code. */
	state: string;
	/** Absent for senators, at-large seats and delegates. */
	district?: number;
}

export type ApiTradeKind = 'purchase' | 'sale' | 'partial-sale' | 'exchange';

/** One row of a periodic transaction report, as filed. */
export interface ApiCongressTrade {
	/** `H-20030891#3`: the filing and the row's place in it. Stable across runs. */
	id: string;
	chamber: ApiChamber;
	/** `H-20030891`. */
	filing: string;
	/** The filing's PDF — the record every cell below was read from. */
	url: string;
	/** The bioguide ID. Absent when the filer is on neither chamber's current list. */
	member?: string;
	/** The filer as the index names them, `Kathy Manning`: what an unmatched row shows. */
	filer: string;
	/** The seat it was filed from, `TX17`, as the index gives it. */
	seat?: string;
	/** `YYYY-MM-DD`. Absent when the date cell could not be read (`unread`). */
	traded?: string;
	/** The Clerk's filing date. */
	filed: string;
	notified?: string;
	/** Absent when the type cell could not be read. */
	kind?: ApiTradeKind;
	/** Absent: not stated. The form makes the label optional, so a blank is never "Self". */
	owner?: 'spouse' | 'joint' | 'child';
	/** 0–10, the form's eleven ranges in its order. Absent for an exact figure or an unread cell. */
	band?: number;
	/** As filed, always. */
	amount: string;
	/** As filed, with the filer's ticker and type code: `Walt Disney Company (DIS) [ST]`. */
	asset: string;
	/** `ST`, `OP`, `GS`… as filed. */
	assetType?: string;
	/** The terminal symbol, only when the filer's ticker resolved to a listed company. */
	symbol?: string;
	/** Options only: the filer's own description of the contract. */
	description?: string;
	/**
	 * From an amending filing: `matched` replaced exactly one earlier row
	 * (now hidden); `unmatched` matched none, or several, and stands alone.
	 */
	amendment?: 'matched' | 'unmatched';
	/** Cells the reader could not fill; each is drawn as a dash with the filing a click away. */
	unread?: ('asset' | 'type' | 'date' | 'notified' | 'amount' | 'owner' | 'status')[];
}

/**
 * One chamber's standing, design rule 1's three states: `ok` read; `absent`
 * not collected (the Senate, for now, and a store nothing has run against);
 * `failed` the store read failed, or the collection has stopped — its last
 * run is more than three days old — and `message` says which in its own words.
 */
export interface ApiChamberState {
	state: 'ok' | 'failed' | 'absent';
	/** The newest filing date stored. */
	through?: string;
	/** When the collection last read the Clerk's index, epoch ms. */
	checkedAt?: number;
	message?: string;
	/** A failed read's status. */
	status?: number;
}

export interface ApiPoliticians {
	window: ApiPoliticiansWindow;
	/** The server's day, and the window's first: filings dated `since` to `today`, both included. */
	today: string;
	since: string;
	/** Newest filing first, then the order the filing lists them. Electronic filings only. */
	trades: ApiCongressTrade[];
	/** Every member a trade names, by bioguide ID. */
	members: Record<string, ApiCongressMember>;
	chambers: Record<ApiChamber, ApiChamberState>;
	/** As `ApiSymbolSocial.durable`: whether an empty feed means "none yet" or "this build keeps nothing". */
	durable: boolean;
	at: number;
}

/*
 * The member page, `/politicians/{bioguide}`: one sitting member's six months
 * of trades, the filings behind them (paper included, as links), and the
 * latest annual report's holdings. Two stored documents feed it and each half
 * degrades alone (`server/congress.ts`, `politician`): the member-year packs
 * are the transactions, the member document is the filings and the holdings.
 */

/** One half of the member page: read, nothing stored, or a read that failed in its own words. */
export interface ApiMemberPart {
	state: 'ok' | 'absent' | 'failed';
	message?: string;
	status?: number;
}

/** A periodic transaction report as the member page lists it. */
export interface ApiCongressFiling {
	/** `H-20030891`. */
	id: string;
	filed: string;
	url: string;
	/** `paper` is a scan, never transcribed; `missing` a PDF the Clerk answered 404 for a week. */
	state: 'read' | 'partial' | 'paper' | 'missing';
	pages?: number;
	/** The self-check, electronic filings only: rows the form lists, and rows read. */
	rows?: { expected: number; read: number };
}

/** One Schedule A asset, as filed. */
export interface ApiCongressHolding {
	/** As filed, codes and all: `SPDR S&P 500 (SPY) [EF]`. */
	asset: string;
	/** The account it sits in — the text before `⇒` on the form. */
	account?: string;
	/** Absent: not stated. As on a trade, a blank is never "Self". */
	owner?: 'spouse' | 'joint' | 'child';
	assetType?: string;
	/** Only when the filer's own ticker resolved to a listed company. */
	symbol?: string;
	/** 0–12, Schedule A's thirteen value steps. Absent for an exact figure, `Undetermined` or an unread cell. */
	band?: number;
	/** As filed, always. */
	value: string;
	unread?: ('asset' | 'owner' | 'value')[];
}

/**
 * The member's latest annual Financial Disclosure Report, whatever its age —
 * a year behind by construction, and never added to.
 */
export interface ApiCongressHoldings {
	/** `H-10075701`. */
	id: string;
	/** The calendar year the report covers. */
	year: number;
	filed: string;
	url: string;
	kind: 'annual' | 'amendment';
	state: 'read' | 'partial' | 'paper' | 'missing';
	/** Electronic reports: `none-disclosed` is the filer's own "None disclosed." */
	scheduleA?: 'table' | 'none-disclosed' | 'not-found';
	/** The self-check: value cells, and rows read. */
	rows?: { expected: number; read: number };
	/** Electronic reports only, in the order filed. */
	assets?: ApiCongressHolding[];
}

export interface ApiPolitician {
	member: ApiCongressMember;
	/** The server's day, and the oldest filing date still kept: the page's six months. */
	today: string;
	since: string;
	/** Newest filing first, as the feed orders them. Electronic filings only. */
	trades: ApiCongressTrade[];
	/** Read from the member-year packs. Failed: `trades` is empty and says nothing. */
	transactions: ApiMemberPart;
	/** Every periodic transaction report in the six months, oldest first, paper included. */
	filings: ApiCongressFiling[];
	/** Absent when no annual report has been read for the member. */
	holdings?: ApiCongressHoldings;
	/** Read from the member document, which holds both `filings` and `holdings`. */
	record: ApiMemberPart;
	/** The House's standing: absent before any collection, failed when it has stopped. */
	house: ApiChamberState;
	durable: boolean;
	at: number;
}

/* ---- The account ---------------------------------------------------------
 *
 * Everything below is about *you* rather than about the market, and it is the
 * one part of this contract that is not a cached read-through to a public
 * upstream. Two rules the market shapes keep, restated because they matter
 * more here: numbers not strings, and absent means absent.
 *
 * A third rule applies only to this half: **nothing here ever carries a
 * credential.** No password, no hash, no token, no `refreshToken`. The session
 * lives in an `httpOnly` cookie that JavaScript cannot read, which is the whole
 * reason Identity Platform is driven from our server rather than from the
 * browser — see `lib/server/accounts/`.
 * ------------------------------------------------------------------------ */

/**
 * The drawer's tabs, in the order the tab bar draws them.
 *
 * Part of the contract because `ApiPrefs.drawerTab` still validates against it,
 * and the only list of them: `TABS` in `state/terminal.svelte.ts` is this array,
 * not a copy. There used to be a copy, and it gained Ownership while this one
 * did not — so a signed-in reader who left a stock on Ownership had every
 * preferences write rejected as `pref_invalid`, the range and greeks choices
 * riding in the same `PATCH` with it.
 *
 * Most-read first. Signals is second, straight after the fundamentals: it is
 * the product's own feature and carries its evidence too — the eleven checks,
 * then the coverage, positioning and crowd they were read from — so it is the
 * detail of Signal Read's sentence above the drawer rather than a side panel.
 * News follows it, then Earnings, Ownership after that, then the chain, the one
 * Pro tab, and Notes last (#318): the reader's own words, after Meridian's. Sentiment was a tab of its own until its figures moved under the
 * board; `prefsFromStore` and `applyPrefsPatch` still accept its id as an
 * alias for Signals (see `LEGACY_DRAWER_TABS` in `domain/account.ts`).
 */
export const DRAWER_TABS = [
	'overview',
	'signals',
	'news',
	'earnings',
	'ownership',
	'chain',
	'notes'
] as const;
export type DrawerTab = (typeof DRAWER_TABS)[number];

/** Which workspace a sign-in lands on. */
export const VIEWS = ['terminal', 'map', 'screener'] as const;
export type ViewId = (typeof VIEWS)[number];

/** An account as its owner sees it. */
export interface ApiUser {
	uid: string;
	email: string;
	/** As typed at sign-up. Absent for an account created without one. */
	displayName?: string;
	/** Whether Identity Platform has seen the address confirmed. */
	emailVerified: boolean;
	/** Uppercase initials, one or two letters, derived from the name. */
	initials: string;
	createdAt: number;
	/**
	 * When this session's sign-in happened, epoch ms: the verified cookie's
	 * `auth_time`, or the moment of a sign-in or sign-up that answers with it.
	 * The account page's "Signed in … · ends …" line reads it.
	 */
	authAt: number;
	/**
	 * When this session ends, epoch ms: the verified cookie's own expiry (its
	 * `exp`), so a one-day session says a day and a configured lifetime says
	 * what it is. Absent when the server could not tell; the line then leaves
	 * the end out rather than guessing it.
	 */
	sessionEndsAt?: number;
	/**
	 * When the password was last set, epoch ms, as Identity Platform records
	 * it (`passwordUpdatedAt`) — at sign-up, a reset, or a change. Absent when
	 * it did not answer; the Password row then shows a dash.
	 */
	passwordUpdatedAt?: number;
	/**
	 * When a confirmation link was last sent to this address, epoch ms (#328).
	 * Absent when none was recorded — the banner then names no date rather
	 * than inventing one.
	 */
	verifySentAt?: number;
}

/**
 * The preferences that follow an account between browsers.
 *
 * Every field is something the terminal already lets you choose and then
 * forgets on reload. Nothing was invented to fill a settings screen: a stored
 * preference the UI cannot act on reads as a promise the product does not keep.
 *
 * `drawerTab` is the exception, and a leftover: the drawer always opens on
 * Overview now, so nothing reads or writes it. Stored accounts carry it and the
 * server still validates it, which is the only reason it has not been retired.
 */
export interface ApiPrefs {
	defaultView: ViewId;
	/** Symbol the terminal opens on. Absent means "whatever is first on the list". */
	defaultSymbol?: string;
	chartRange: BarRange;
	drawerTab: DrawerTab;
	/**
	 * The chart's dashed mean overlays (#205): the 20-day and 200-day means the
	 * two trend checks read. View choices, like the range. A document written
	 * before they existed reads as the defaults, 20-day on and 200-day off.
	 */
	showMean20: boolean;
	showMean200: boolean;
	/** Seconds between polls when there is no stream. The app's own default is 20. */
	refreshSeconds: number;
	/**
	 * The list the rail shows (#317), remembered per account. Absent, or an id
	 * the account no longer has, is its first list (`activeListOf`).
	 */
	activeList?: string;
	updatedAt: number;
}

/**
 * One watchlist.
 *
 * `symbols` is an array because order is part of the value — the rail renders
 * top to bottom in the order its owner arranged, and a client that sorted it
 * would be overruling them. An account keeps up to `FREE_LISTS` (two) open on
 * Free and `PLUS_LISTS` (ten) on Plus, fifty names each; the first is
 * `watchlist`, and the server sets every later list's id.
 */
export interface ApiList {
	id: string;
	name: string;
	symbols: string[];
	updatedAt: number;
}

/* ---- Meridian Plus ----------------------------------------------------------
 *
 * Meridian has two tiers, Free and Plus (owner, 4–8 December 2026, reversing
 * the "one tier, nothing for sale" decision of 2026-10-31). Plus holds six
 * things — the Earnings tab, the Ownership tab, Macro, Congress, Notes and ten
 * watchlists — and a reader without Plus sees each locked whole, the lock card
 * and nothing of the feature (owner, 10 December 2026, reversing the free
 * slices of 4 December); what still travels is only what a free feature reads
 * (`domain/lockedAnswers.ts`). Billing stays off, and nothing is gated, until
 * the Stripe keys are set. `design/plus.md` is the design.
 *
 * The vocabulary lives here because it crosses the wire; the judgement — which
 * statuses entitle, what each plan may reach — lives in `domain/billing.ts`,
 * which reads these the same way `domain/account.ts` reads `BAR_RANGES`.
 *
 * **Nothing here is a credential and nothing here is an identifier Stripe would
 * accept.** No customer id, no subscription id, no payment method, no card. The
 * browser never talks to Stripe with anything it learned from this contract: it
 * asks our server for a Checkout or Portal URL and follows it. That keeps the
 * rule the account half already follows — `/api/*` is the only thing the page
 * talks to — and it means a stolen response body buys an attacker nothing.
 * ------------------------------------------------------------------------ */

/** The two plans. Every account is `free` until Stripe says otherwise. */
export const PLANS = ['free', 'plus'] as const;
export type Plan = (typeof PLANS)[number];

/**
 * Stripe's subscription statuses, verbatim.
 *
 * Carried through to the client rather than flattened to a boolean, because the
 * difference is something a reader needs to see: `past_due` still serves the
 * product but wants a card updated, and a UI that only knew "plus: true" could
 * not say so.
 */
export const SUBSCRIPTION_STATUSES = [
	'incomplete',
	'incomplete_expired',
	'trialing',
	'active',
	'past_due',
	'canceled',
	'unpaid',
	'paused'
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/**
 * What Plus holds (owner, 4 December 2026). Everything else is free to
 * everyone, Signal Read whole included — the option chain, the screener's
 * columns, extended-hours prices and the chatter history among it.
 *
 * On the wire because the client draws its chips from the same list the server
 * refuses from — see `ApiEntitlements`.
 */
export const PLUS_FEATURES = ['earnings', 'ownership', 'macro', 'congress', 'notes', 'lists'] as const;
export type PlusFeature = (typeof PLUS_FEATURES)[number];

/**
 * The subscription behind a plan, as its owner sees it.
 *
 * Present only when one has ever been created. `cancelAtPeriodEnd` is the state
 * that needs both fields to read correctly: a cancelled-but-not-yet-expired
 * subscription is still `active` and still serving, and the date is when that
 * stops. `interval`, `trialEnd`, `endedAt` and `cardOnFile` are filled from
 * the webhook by #358; until then a stored subscription answers none of the
 * optional three and `cardOnFile: false`.
 */
export interface ApiSubscription {
	status: SubscriptionStatus;
	/** The price's billing interval; absent when it could not be read. */
	interval?: 'month' | 'year';
	/** Stripe's `trial_end`, epoch ms. */
	trialEnd?: number;
	/** When the current paid period ends, epoch ms. */
	currentPeriodEnd?: number;
	/** Set when it will not renew. Access continues until `currentPeriodEnd`. */
	cancelAtPeriodEnd: boolean;
	/** Stripe's `ended_at`, epoch ms — "Plus ended on …". */
	endedAt?: number;
	/** The customer has a default payment method. */
	cardOnFile: boolean;
}

/**
 * What this account may actually do — the same table the server enforces from.
 *
 * Sent rather than inferred client-side, so the UI cannot disagree with the API
 * about what is behind the wall. A drawn control the server would refuse, or a
 * hidden one it would have served, are both this contract's fault to prevent.
 *
 * It is not a security boundary and is not meant to be one: the app is
 * `ssr = false`, so anything the client does with this is presentation. The
 * enforcement is in `src/routes/api/`, which is the only place it can be.
 *
 * Chips and nav read `features`; a panel draws from its own response
 * (`locked`, a 402, or the whole), never from this.
 */
export interface ApiEntitlements {
	plan: Plan;
	/** Every Plus feature this account may reach: empty on `free` while billing is on, all of them while it is off. */
	features: PlusFeature[];
	/** Lists this account may keep open: `FREE_LISTS` (2) or `PLUS_LISTS` (10). */
	lists: number;
	/** Symbols one watchlist may hold: `MAX_WATCHLIST` (50) on both plans. */
	watchlistSize: number;
	/**
	 * Whether this deployment sells anything at all.
	 *
	 * `false` when no payment provider is configured, which is what a fresh
	 * clone gets — and then *nothing is gated*, because there is no purchase
	 * that could lift a gate. The client needs to know the difference so it
	 * shows an upgrade path only where one exists, the same way `durable` on the
	 * chatter shapes distinguishes "not collected yet" from "this build does not
	 * collect".
	 */
	billable: boolean;
}

/** A price as Stripe publishes it: minor units (`200`) and a currency (`usd`). */
export interface ApiPrice {
	amount: number;
	currency: string;
}

/**
 * `GET /api/plus` — the terms, the same for everyone, so `public`.
 *
 * `prices` are #358's (read from Stripe's own price objects), absent when
 * billing is off or the read failed. `offer` is #366's launch offer, present
 * only while `LAUNCH_OFFER=on` runs (through `LAUNCH_OFFER_UNTIL`) and
 * billing sells (`server/billing/offer.ts`).
 */
export interface ApiPlusTerms {
	billable: boolean;
	prices?: { month: ApiPrice; year: ApiPrice };
	/** Present only while the launch offer runs. The one field every offer surface reads. */
	offer?: {
		trialDays: 90;
		/** `YYYY-MM-DD`, New York, inclusive. Absent: no end date, and no "Offer ends" sentence. */
		until?: string;
	};
}

/**
 * The owner's preview of Plus without Stripe (`domain/plusPreview.ts`): the
 * states the "View as" control picks, answered by `GET /api/me/preview` and
 * written by its `POST` — for an account `PLUS_PREVIEW` names, and a `404` for
 * everyone else. Kept in the reader's own browser, never in the accounts store.
 */
export const PREVIEW_STATES = ['free', 'plus', 'trial', 'past_due', 'ended', 'visitor'] as const;
export type PreviewAs = (typeof PREVIEW_STATES)[number];

export interface ApiPlusPreview {
	as: PreviewAs;
	/** `YYYY-MM-DD`, the trial's last day; absent, the launch trial's ninety days from today. */
	trialEnd?: string;
	/** The launch offer runs in this preview. */
	offer: boolean;
	/** `YYYY-MM-DD`, the offer's last day, New York; absent, no end date. */
	offerUntil?: string;
}

/**
 * A locked answer (owner, 10 December 2026: "lock the entire feature"). A
 * caller who is not entitled to a Plus feature sees the lock card and nothing
 * else, so where a gated route still answers `200` it is because a **free**
 * feature reads the same response — Signal Read's checks, the price chart's
 * "E" badges, the rail's Rates block — and the body carries exactly what
 * those read, marked `locked` with the feature's name. Nothing only the
 * locked surface would draw travels. A locked type **omits** what it
 * withholds rather than emptying it, so an empty list on a whole body keeps
 * meaning "none"; `partial` survives, so a feed that is down reads as down.
 * A route with no free reader refuses before its read instead (`402`).
 */
export type Whole<T> = T & { locked?: never };

/** Whether an answer is a locked one. */
export function isLocked<T extends { locked?: unknown }>(x: T): x is Extract<T, { locked: PlusFeature }> {
	return typeof (x as { locked?: unknown } | null)?.locked === 'string';
}

/** A check's finding, judged on the server where the locked answer withholds its input. */
export interface ApiCheckFinding {
	verdict: ApiVerdict;
	detail: string;
	value: string;
	/** The read the check needed failed — never a lock standing in for "none". */
	failed?: true;
}

/** What the Earnings check and a chart "E" badge read off a print, and nothing more. */
export type ApiEarningsMark = Pick<ApiEarningsPrint, 'period' | 'reported' | 'epsEstimate' | 'epsActual'>;

/** `GET /api/earnings/{s}` not entitled: every print as a mark, and `missing`, for the check and the badges. */
export interface ApiEarningsLocked extends Pick<ApiEarningsHistory, 'symbol' | 'missing'> {
	prints: ApiEarningsMark[];
	locked: 'earnings';
}
export type ApiEarningsAnswer = Whole<ApiEarningsHistory> | ApiEarningsLocked;

/** `GET /api/ownership/{s}` not entitled: the insider check's finding, judged on the whole record. */
export interface ApiOwnershipLocked extends Pick<ApiOwnership, 'symbol' | 'partial'> {
	insider: ApiCheckFinding;
	locked: 'ownership';
}
export type ApiOwnershipAnswer = Whole<ApiOwnership> | ApiOwnershipLocked;

/**
 * `GET /api/macro` not entitled: what the rail's Rates block draws — the 2- and
 * 10-year par yields on the latest curve, its date, and the next decision's days.
 */
export interface ApiMacroLocked extends Pick<ApiMacro, 'today' | 'partial'> {
	next?: Pick<ApiFomcMeeting, 'start' | 'end'>;
	/** The latest curve, its `2Y` and `10Y` points only. */
	curve?: { latest?: ApiCurveDay };
	locked: 'macro';
}
export type ApiMacroAnswer = Whole<ApiMacro> | ApiMacroLocked;

/** `GET /api/me/notes` not entitled: each name's count, for the account page to delete by — no note, no date. */
export interface ApiNoteIndexLocked {
	rows: { symbol: string; count: number }[];
	locked: 'notes';
}
export type ApiNoteIndexAnswer = Whole<ApiNoteIndex> | ApiNoteIndexLocked;

/**
 * A list kept past the plan's `lists` — lists 3–10 on Free after Plus ends.
 * Its symbols are withheld (the server is the gate); its name and count are
 * not, so the switcher can draw it behind the lock. Nothing is deleted.
 */
export interface ApiLockedList {
	id: string;
	name: string;
	count: number;
	updatedAt: number;
	locked: true;
}

/** Whether a list in `ApiAccount.lists` is one kept behind the lock. */
export function isLockedList(list: ApiList | ApiLockedList): list is ApiLockedList {
	return (list as ApiLockedList).locked === true;
}

/** `POST /api/billing/checkout` and `/portal` — a URL to send the browser to. */
export interface ApiRedirect {
	url: string;
}

/**
 * `GET /api/me` — profile, preferences and lists in one response.
 *
 * One request for the same reason `/api/company` composes eight upstream reads
 * into one: a terminal that boots with four round trips to draw its own chrome
 * feels slower than one that boots with a single read.
 */
export interface ApiAccount {
	user: ApiUser;
	prefs: ApiPrefs;
	/**
	 * Every list in stored order. On Free with more than `FREE_LISTS` kept, the
	 * lists past the open ones are `ApiLockedList`s (`openLists`).
	 */
	lists: (ApiList | ApiLockedList)[];
	/** What this account may do. Always present — a free account has one too. */
	entitlements: ApiEntitlements;
	/** Absent for an account that has never subscribed. */
	subscription?: ApiSubscription;
}

/** A preferences write. Absent key means "leave it"; `null` clears a symbol. */
export interface ApiPrefsPatch {
	defaultView?: ViewId;
	defaultSymbol?: string | null;
	chartRange?: BarRange;
	/** Unused — the drawer always opens on Overview. See `ApiPrefs`. */
	drawerTab?: DrawerTab;
	showMean20?: boolean;
	showMean200?: boolean;
	refreshSeconds?: number;
	/** `null` forgets it, and the rail opens on the first list. */
	activeList?: string | null;
}

/** `PATCH /api/me`. */
export interface ApiProfilePatch {
	displayName?: string;
	prefs?: ApiPrefsPatch;
}

/* ---- Notes -------------------------------------------------------------- */

/**
 * What a note's `price` is, worded as the terminal header labels it: the
 * session's live quote, the last regular close, or a pre-market, after-hours
 * or overnight print. `design/notes.md`, section 1.
 */
export type NoteBasis = 'live' | 'close' | 'pre' | 'post' | 'night';

/** Every basis, in one place, so the validator and the type cannot drift. */
export const NOTE_BASES = ['live', 'close', 'pre', 'post', 'night'] as const satisfies readonly NoteBasis[];

/**
 * One note a reader wrote on a name — private data, read only through
 * `/api/me/notes` and kept only in the accounts store.
 *
 * **Sentiment is not a field.** It is the last `#bullish` / `#neutral` /
 * `#bearish` in `text`, read by `domain/notes.ts` `sentimentOf`; storing it
 * apart would let the two disagree. Only `text` is editable — what the note
 * records about the moment it was written (`writtenAt`, `about`, `price`,
 * `basis`, `meridian`) is kept as saved.
 */
export interface ApiNote {
	id: string;
	/** Plain text, at most 2,000 characters; sentiment is a #tag inside it. */
	text: string;
	/** Epoch ms, set by the server. */
	writtenAt: number;
	/** `YYYY-MM-DD`, the session the note is about. */
	about: string;
	/** The price on screen when written. Absent means none was on screen. */
	price?: number;
	basis?: NoteBasis;
	/** Meridian's stance word when written; absent if the read had not answered. */
	meridian?: string;
	/** The latest edit, epoch ms. Absent if never edited. */
	editedAt?: number;
}

/** One name in `GET /api/me/notes`: how many notes, and the newest. */
export interface ApiNoteIndexRow {
	symbol: string;
	count: number;
	latest: ApiNote;
}

/** `GET /api/me/notes`. */
export interface ApiNoteIndex {
	rows: ApiNoteIndexRow[];
}

/** `GET /api/me/notes/{SYMBOL}` — newest first by `writtenAt`. */
export interface ApiSymbolNotes {
	symbol: string;
	notes: ApiNote[];
}

/** `POST /api/me/notes/{SYMBOL}`. The server sets `id` and `writtenAt`. */
export interface ApiNoteCreate {
	text: string;
	about: string;
	price?: number;
	basis?: NoteBasis;
	meridian?: string;
}

/** `PATCH /api/me/notes/{SYMBOL}/{id}` — the text and nothing else; any other field is a 422. */
export interface ApiNotePatch {
	text: string;
}

/**
 * The `mode` Identity Platform puts on every account mail's link (#324).
 *
 * One action URL serves all four, so the page dispatches on this. Anything else
 * is not a link Meridian sends and is a 404, never a guess.
 */
export const ACTION_MODES = ['resetPassword', 'verifyEmail', 'verifyAndChangeEmail', 'recoverEmail'] as const;
export type ApiActionMode = (typeof ACTION_MODES)[number];

/** The three modes `POST /api/auth/action` applies; a reset keeps its own route. */
export type ApiAppliedMode = Exclude<ApiActionMode, 'resetPassword'>;

/**
 * `POST /api/auth/action` `{ mode, oobCode }`, answered.
 *
 * `email` is the address the account has now: confirmed, changed to, or
 * restored. Absent only when the identity provider did not say.
 */
export interface ApiActionResult {
	mode: ApiAppliedMode;
	email?: string;
}

/* ---- Where each of those lives ------------------------------------------ */

const list = (symbols: string[]) => symbols.map((s) => s.toUpperCase()).join(',');

/**
 * The routes, in one object.
 *
 * Call sites build URLs through these rather than writing paths, so a route
 * that moves is one edit here instead of a grep. Symbols are upper-cased on the
 * way out because the upstreams are case-sensitive and the cache key should not
 * treat `aapl` and `AAPL` as two symbols.
 */
export const API = {
	snapshots: (symbols: string[]) => `/api/snapshots?symbols=${encodeURIComponent(list(symbols))}`,
	stream: (symbols: string[], hot?: string[]) =>
		`/api/stream?symbols=${encodeURIComponent(list(symbols))}` +
		(hot && hot.length > 0 ? `&hot=${encodeURIComponent(list(hot))}` : ''),
	extended: (symbol: string) => `/api/extended/${encodeURIComponent(symbol.toUpperCase())}`,
	company: (symbol: string) => `/api/company/${encodeURIComponent(symbol.toUpperCase())}`,
	earnings: (symbol: string) => `/api/earnings/${encodeURIComponent(symbol.toUpperCase())}`,
	income: (symbol: string) => `/api/income/${encodeURIComponent(symbol.toUpperCase())}`,
	profile: (symbol: string) => `/api/profile/${encodeURIComponent(symbol.toUpperCase())}`,
	/** An image, not JSON: the `<img>` on the profile draws it directly. */
	logo: (symbol: string) => `/api/logo/${encodeURIComponent(symbol.toUpperCase())}`,
	bars: (symbol: string, range: BarRange) =>
		`/api/bars/${encodeURIComponent(symbol.toUpperCase())}?range=${range}`,
	/** The `1D` day's pre-market and after-hours bars, marked by session. */
	extendedBars: (symbol: string) => `/api/bars/${encodeURIComponent(symbol.toUpperCase())}/extended`,

	sessions: (symbol: string) => `/api/bars/${encodeURIComponent(symbol.toUpperCase())}/sessions`,
	/** The stored sessions the map can replay, and one of them as frames. */
	mapSessions: () => '/api/map/sessions',
	mapReplay: (date: string) => `/api/map/sessions/${encodeURIComponent(date)}`,
	chain: (symbol: string, expiry?: string) =>
		`/api/chain/${encodeURIComponent(symbol.toUpperCase())}` +
		(expiry ? `?expiry=${encodeURIComponent(expiry)}` : ''),
	overview: () => '/api/overview',
	universe: () => '/api/universe',
	/** `query` is `serializeQuery`'s output, without the `?`. */
	screen: (query: string) => `/api/screen${query ? `?${query}` : ''}`,
	search: (query: string) => `/api/search?q=${encodeURIComponent(query)}`,
	news: (symbol?: string, limit?: number) => {
		const params = new URLSearchParams();
		if (symbol) params.set('symbol', symbol.toUpperCase());
		if (limit) params.set('limit', String(limit));
		const qs = params.toString();
		return `/api/news${qs ? `?${qs}` : ''}`;
	},
	crowd: (symbol: string) => `/api/crowd/${encodeURIComponent(symbol.toUpperCase())}`,
	ownership: (symbol: string) => `/api/ownership/${encodeURIComponent(symbol.toUpperCase())}`,
	signalRead: (symbol: string) => `/api/read/${encodeURIComponent(symbol.toUpperCase())}`,
	macro: () => '/api/macro',
	plus: () => '/api/plus',
	plusPreview: () => '/api/me/preview',
	politicians: (window: ApiPoliticiansWindow) => `/api/politicians?window=${window}`,
	politician: (id: string) => `/api/politicians/${encodeURIComponent(id)}`,
	portrait: (id: string) => `/api/politicians/${encodeURIComponent(id)}/portrait`,
	socialMarket: (limit?: number) => `/api/social${limit ? `?limit=${limit}` : ''}`,
	social: (symbol: string) => `/api/social/${encodeURIComponent(symbol.toUpperCase())}`,

	/*
	 * The account routes. Same object as the market ones, because the reason for
	 * the object is the same — a path that moves should be one edit here — even
	 * though these are writes and the others are reads.
	 */
	signup: () => '/api/auth/signup',
	signin: () => '/api/auth/signin',
	signout: () => '/api/auth/signout',
	resetPassword: () => '/api/auth/reset',
	confirmPasswordReset: () => '/api/auth/reset/confirm',
	applyAction: () => '/api/auth/action',
	me: () => '/api/me',
	list: (id: string) => `/api/me/lists/${encodeURIComponent(id)}`,
	/** Change the password, signed in (#327). */
	password: () => '/api/me/password',
	lists: () => '/api/me/lists',
	/** Every name with notes (`ApiNoteIndex`). */
	notes: () => '/api/me/notes',
	/** One name's notes (`GET`, `ApiSymbolNotes`), where a new one is `POST`ed, and `DELETE` for all of them. */
	symbolNotes: (symbol: string) => `/api/me/notes/${encodeURIComponent(symbol.toUpperCase())}`,
	/** One note: `PATCH` its text, or `DELETE` it. */
	note: (symbol: string, id: string) =>
		`/api/me/notes/${encodeURIComponent(symbol.toUpperCase())}/${encodeURIComponent(id)}`,

	/*
	 * Billing. Two entries rather than three: `/api/billing/webhook` is Stripe
	 * calling us, never us calling it, so it has no place in the object the
	 * browser builds URLs from.
	 */
	checkout: () => '/api/billing/checkout',
	billingPortal: () => '/api/billing/portal',

	/* The email row and the confirm banner (#328). */
	changeEmail: () => '/api/me/email',
	sendVerification: () => '/api/me/email/verify'
} as const;

/** The list every account starts with, and the one a signed-out rail is. */
export const PRIMARY_LIST = 'watchlist';

/* ---- Download your data (#326) -------------------------------------------
 *
 * `GET /api/me/export`: everything the account holds, in the wire's own
 * shapes, as one JSON file (design/account.md §7, Decision 10). The CSV per
 * list is built in the browser from this same body (`domain/accountExport.ts`),
 * so the two cannot disagree.
 * ------------------------------------------------------------------------ */

/**
 * One name's notes in the export, each as the wire's `ApiNote`. Until the
 * notes store (#314) exists the export carries none.
 */
export interface ApiExportedNotes {
	symbol: string;
	notes: ApiNote[];
}

/** The downloaded file, exactly as the server answered it. */
export interface ApiAccountExport {
	/** Epoch ms the server read the account. The file's date is this, on the reader's clock. */
	exportedAt: number;
	/** No `authAt` is meaningful in a file kept for later, but it is the wire's shape, so it stays. */
	user: ApiUser;
	prefs: ApiPrefs;
	lists: ApiList[];
	/** Every name with notes, `[]` for none. */
	notes: ApiExportedNotes[];
}

/** Where the export is read; beside its own block so the shared `API` object is left to other work. */
export const ACCOUNT_EXPORT_URL = '/api/me/export';

/* ---- First-party product metrics (#535) ----------------------------------
 *
 * `POST /api/metrics/event`: batched client-side feature and view counters.
 * Only events in `CLIENT_METRIC_EVENTS` are accepted from browsers; server-side
 * authoritative counters (`auth.*`, `notes.create/edit/delete`, list CRUD,
 * `billing.checkout_started`) live in `domain/metrics.ts` and are rejected if a
 * client submits them. No search query text, note contents, emails, or other
 * free-form strings ever cross this wire — only the closed event name and, for
 * `view.terminal`, an optional ticker validated server-side.
 * ------------------------------------------------------------------------ */

/** Every metric event a browser is allowed to submit to `POST /api/metrics/event`. */
export const CLIENT_METRIC_EVENTS = [
	// Traffic
	'visit',
	// Top-level views
	'view.terminal',
	'view.map',
	'view.screener',
	'view.macro',
	'view.congress',
	'view.congress_member',
	'view.account',
	'view.plus',
	// Terminal drawer sub-tabs
	'tab.overview',
	'tab.signals',
	'tab.news',
	'tab.earnings',
	'tab.ownership',
	'tab.chain',
	'tab.notes',
	// Sub-tab views & chart
	'earnings.view_bars',
	'earnings.view_table',
	'ownership.view_insider',
	'ownership.view_institutional',
	'ownership.open_market_only',
	'chain.expiry_change',
	'chart.range_1D',
	'chart.range_5D',
	'chart.range_1M',
	'chart.range_3M',
	'chart.range_6M',
	'chart.range_YTD',
	'chart.range_1Y',
	'chart.range_5Y',
	'chart.overlay_toggle',
	// Search
	'search.open',
	'search.query',
	'search.select_symbol',
	'search.select_news',
	'search.select_note',
	// Notes UI
	'notes.open',
	// Watchlist (client-side so signed-out localStorage readers are counted too)
	'watchlist.add',
	'watchlist.remove',
	'watchlist.list_switch',
	// Other features
	'screener.filter',
	'screener.sort',
	'screener.preview_open',
	'map.replay_play',
	'map.tile_click',
	'congress.window_change',
	'congress.filter',
	'share.open',
	'share.copy_image',
	'share.download',
	'share.copy_link',
	'theme.toggle',
	'plus.showcase_view'
] as const;

export type ClientMetricEvent = (typeof CLIENT_METRIC_EVENTS)[number];

/** One event in a client metrics batch. `symbol` is only honoured on `view.terminal`. */
export interface ApiMetricEvent {
	name: ClientMetricEvent;
	symbol?: string;
}

/** `POST /api/metrics/event` request body. Capped at 50 events server-side. */
export interface ApiMetricBatch {
	events: ApiMetricEvent[];
}

/** Where client metrics batches are posted; beside its own block to keep `API` conflict-free. */
export const METRICS_EVENT_URL = '/api/metrics/event';

