import type {
	ApiBar,
	ApiChain,
	ApiCompany,
	ApiCrowd,
	ApiEarningsAnswer,
	ApiIntradayHistory,
	ApiMapReplay,
	ApiMapSessions,
	ApiIncome,
	ApiExtended,
	ApiMacroAnswer,
	ApiPolitician,
	ApiPoliticians,
	ApiPoliticiansWindow,
	ApiOverview,
	ApiOwnershipAnswer,
	ApiPriceTick,
	ApiProfile,
	ApiSignalRead,
	ApiSymbolSocial,
	ApiScreen,
	ApiScreenRow,
	BarRange
} from './api';

/**
 * The vendor-neutral provider seam.
 *
 * Everything above this file speaks in these shapes and never names a vendor.
 * Swapping one feed for another means writing one more module that satisfies
 * `MarketDataProvider` and changing the export at the bottom.
 *
 * Scope grew twice. It was price only, then price plus the company record, and
 * it is now the whole terminal: the option chain, price targets, short
 * interest, implied volatility, the crowd, the tape, the universe and the bars
 * behind the indicator checks. That last expansion is why the default provider
 * changed. Those fields were not simulated because the work was outstanding —
 * they were simulated because the vendor behind this interface sells every one
 * of them, and the free tier answers 403. They are real now because Meridian
 * serves them from its own API instead, over upstreams that charge nothing.
 *
 * The methods split accordingly. The block ending at `earnings` is the original
 * vendor surface, from when Finnhub sat behind this interface; the block after
 * it is everything that vendor could not answer. Finnhub itself is gone — see
 * `meridian.ts` for why — and Meridian's own API implements both blocks.
 *
 * Every field on every record is optional, and that is not defensive habit. The
 * upstreams are genuinely sparse and disagree about what they carry, so a
 * caller has to be able to tell "we asked and there is none" from "zero". A
 * fund has no P/E; a name with no listed options has no implied volatility.
 */

/** A point-in-time reading. Enough to seed a symbol and compute its day move. */
export interface Snapshot {
	symbol: string;
	/** Last traded price. */
	px: number;
	open?: number;
	high?: number;
	low?: number;
	/** Previous session's close — the denominator for every day-move figure. */
	prevClose?: number;
	/** When the provider stamped it. */
	at: number;
}

/**
 * A single print or price update off the stream.
 *
 * Carries `symbol`, `px`, and `at` at minimum, plus optional authoritative
 * session and move fields matching `ApiPriceTick` so both bare prints and full
 * SSE ticks satisfy `Trade`.
 */
export interface Trade extends Partial<ApiPriceTick> {
	symbol: string;
	px: number;
	at: number;
}

/**
 * A listing the vendor knows about. Identity only — a lookup answers "what is
 * this called", never "what is it worth". Pricing one takes a `snapshot`.
 */
export interface SymbolMatch {
	symbol: string;
	/** Company or fund name, as the vendor writes it. */
	name: string;
	/** Security type, e.g. "Common Stock", "ETP". Empty when the vendor omits it. */
	type: string;
}

/** A published article. */
export interface Headline {
	id: string;
	title: string;
	/** Publication. Absent when the feed names none. */
	source?: string;
	/** Published at, epoch ms. Absent when the feed carries no usable date. */
	at?: number;
	/** The original article — the only place a headline can be read in full. */
	url: string;
	summary: string;
	/** Tickers the vendor tagged. Frequently empty, so never a filter key. */
	related: string[];
	/** Vendor's own category, e.g. "company", "forex". Often uninformative. */
	category?: string;
	/** `gdelt` for stored GDELT coverage, which the News tab cites. */
	origin?: 'gdelt';
}

/** Who the company is. Identity and classification, no figures worth charting. */
export interface Profile {
	symbol: string;
	name: string;
	/** The vendor's industry classification — what the UI calls a sector. */
	industry: string;
	exchange: string;
	currency: string;
	/** Market capitalisation, in *millions* of `currency`. */
	marketCap: number;
	/** Shares outstanding, in millions. */
	shareOutstanding: number;
	logo: string;
	/** IPO date, `YYYY-MM-DD`. */
	ipo: string;
	weburl: string;
}

/**
 * The fundamentals behind the key-statistics grid.
 *
 * Everything is optional and everything is a number: formatting into `4.41T` or
 * `0.44%` is the display layer's job, and a provider that guessed at it would
 * be deciding presentation for every caller.
 *
 * Units are the awkward part and are stated per field. The vendor reports both
 * market cap and average volume in millions, which is a factor of a million
 * away from what the figures read as on screen.
 */
export interface Fundamentals {
	symbol: string;
	/** In millions of the listing's currency. */
	marketCap?: number;
	/** Trailing twelve-month P/E. */
	peTTM?: number;
	/** Forward P/E. Rarely present on the free tier — expect `undefined`. */
	peForward?: number;
	/** Trailing twelve-month earnings per share. */
	epsTTM?: number;
	/** Indicated annual dividend yield, already in percent. `0` means none. */
	dividendYield?: number;
	beta?: number;
	week52High?: number;
	week52Low?: number;
	/** Three-month average daily volume, in *millions* of shares. */
	avgVolume?: number;
	/** Price returns, in percent, over the trailing window each names. */
	return5D?: number;
	return13W?: number;
	return26W?: number;
	return52W?: number;
	returnYTD?: number;
}

/**
 * Analyst recommendation counts for one period.
 *
 * Five buckets rather than three, because that is how the vendor reports and
 * collapsing them here would throw away the distinction between a `buy` and a
 * `strongBuy` before any caller got to decide whether it mattered.
 */
export interface Ratings {
	symbol: string;
	/** The month the counts describe, `YYYY-MM-DD`. */
	period: string;
	strongBuy: number;
	buy: number;
	hold: number;
	sell: number;
	strongSell: number;
}

/** A scheduled or reported earnings release. */
export interface EarningsEvent {
	symbol: string;
	/** `YYYY-MM-DD`. */
	date: string;
	/** `bmo` before open, `amc` after close, `dmh` during hours. Often empty. */
	hour: string;
	year: number;
	quarter: number;
	epsEstimate?: number;
	epsActual?: number;
}

export type StreamStatus = 'open' | 'closed' | 'error';

export interface StreamOptions {
	/** Subset of `symbols` eligible for the server's fast hot lane. */
	hot?: string[];
	/** Receives batched extended-hours prints pushed on `event: extended`. */
	onExtended?: (ticks: ApiExtended[]) => void;
}

export interface MarketDataProvider {
	readonly name: string;

	/**
	 * One reading per symbol. Symbols the provider doesn't know are omitted
	 * rather than returned empty, so callers can tell "no data" from "zero".
	 */
	snapshot(symbols: string[]): Promise<Snapshot[]>;

	/**
	 * Subscribes to live price ticks. Returns an unsubscribe function.
	 *
	 * Optional: callers must handle its absence (or a dropped connection) by
	 * polling `snapshot` instead. `options.hot` names the subset of `symbols`
	 * (the open terminal symbol and TopBar index funds) eligible for the
	 * server's fast hot lane; non-hot symbols still push whenever their tier
	 * sweep changes them.
	 */
	stream?(
		symbols: string[],
		onTrade: (trades: Trade[]) => void,
		onStatus: (status: StreamStatus) => void,
		options?: StreamOptions
	): () => void;

	/**
	 * Free-text listing lookup — the whole exchange rather than the modelled
	 * universe. Takes an `AbortSignal` because the caller is a search box: every
	 * keystroke supersedes the request before it, and a stale response landing
	 * last would overwrite the right answer with an older one.
	 *
	 * Optional. Without it, search falls back to matching the local universe,
	 * which is what it did before any of this existed.
	 */
	lookup?(query: string, signal?: AbortSignal): Promise<SymbolMatch[]>;

	/**
	 * Recent market-wide headlines, newest first.
	 *
	 * Market-wide rather than per-symbol on purpose: search matches words, not
	 * tickers, so a per-symbol endpoint would need a symbol before it could
	 * answer — which is the thing being searched for.
	 */
	headlines?(signal?: AbortSignal): Promise<Headline[]>;

	/**
	 * The company behind a ticker. `null` when the provider has no record —
	 * which is the common answer for an ETF, and not an error.
	 */
	profile?(symbol: string, signal?: AbortSignal): Promise<Profile | null>;

	/**
	 * Key ratios and the 52-week range. `null` when the provider answers with
	 * nothing usable; individual absent fields come back `undefined` instead, so
	 * a caller can fall back field by field rather than all or nothing.
	 */
	fundamentals?(symbol: string, signal?: AbortSignal): Promise<Fundamentals | null>;

	/**
	 * Current analyst recommendation counts — the most recent period only.
	 * History is available from the vendor but nothing on screen plots it.
	 */
	ratings?(symbol: string, signal?: AbortSignal): Promise<Ratings | null>;

	/**
	 * News for one symbol, newest first.
	 *
	 * Distinct from `headlines` and not a filtered view of it: that one is the
	 * market-wide wire search reads, this is the drawer's News tab. The vendor
	 * tags only some wire items with tickers, so filtering the wire by symbol
	 * would silently drop most of a company's coverage.
	 */
	companyNews?(symbol: string, signal?: AbortSignal): Promise<Headline[]>;

	/**
	 * Upcoming earnings releases, soonest first. Empty when none is scheduled,
	 * which is the honest state between a report and the next announcement.
	 */
	earnings?(symbol: string, signal?: AbortSignal): Promise<EarningsEvent[]>;

	/* ---- The rest of the terminal --------------------------------------- */

	/**
	 * Everything below here was simulated for as long as the only provider was
	 * a vendor that sells it. Meridian's own API answers all of it from free,
	 * keyless upstreams, so these are the methods that turned the terminal real.
	 *
	 * They are optional for the same reason the block above is: a provider that
	 * cannot answer should say so by not implementing, and the caller degrades.
	 *
	 * All shapes come from `api.ts`, which is the wire contract our routes
	 * satisfy. A future vendor adapter would map its own payloads into them.
	 */

	/**
	 * The whole company record in one call — fundamentals, coverage, short
	 * interest, volatility, options positioning, trailing returns, earnings.
	 *
	 * Deliberately one method rather than the four above it. The composition is
	 * eight upstream reads and belongs where those are reachable and cached, so
	 * the browser asks once and the server does the fanning out.
	 */
	company?(symbol: string, signal?: AbortSignal): Promise<ApiCompany | null>;

	/**
	 * The quarters a symbol has already reported, newest first.
	 *
	 * Separate from `earnings` above, which is the *next* scheduled report and
	 * belongs to the original vendor surface. This is the history behind the
	 * drawer's Earnings tab: what was estimated, what was printed, and — the
	 * field that makes the panel possible — the date each print landed on, which
	 * is what lets a caller measure the move around it against `bars`.
	 *
	 * Empty is an ordinary answer. A listing that has never reported has no
	 * quarters, and a fund never will.
	 */
	earningsHistory?(symbol: string, signal?: AbortSignal): Promise<ApiEarningsAnswer | null>;

	/**
	 * The latest filed quarter's income statement and its year-ago quarter —
	 * the Earnings tab's Flow view.
	 *
	 * From SEC EDGAR rather than the vendor that answers `earningsHistory`, so
	 * it can be a quarter behind it: the filing lands with the 10-Q, not the
	 * print. A name the SEC has nothing for answers with `absent`, not `null`.
	 */
	income?(symbol: string, signal?: AbortSignal): Promise<ApiIncome | null>;

	/**
	 * Who owns the name and who has been trading it — 13F register and Form 4s.
	 *
	 * Optional like the rest of this block, because it is one of the reads the
	 * original vendor could not answer for. An empty register is an ordinary
	 * answer rather than a failure: nobody files a Form 4 on a fund.
	 */
	ownership?(symbol: string, signal?: AbortSignal): Promise<ApiOwnershipAnswer | null>;

	/**
	 * What the company is — its description, headquarters, inception,
	 * founders, chief executive and logo — for the top of Overview. Every
	 * fact optional: a fund has almost none of them, and that is the answer.
	 * Not `profile` above, which is the original vendor's shape and which
	 * nothing implements now.
	 */
	companyProfile?(symbol: string, signal?: AbortSignal): Promise<ApiProfile | null>;

	/**
	 * One symbol's read reduced to its meter, for the watchlist rail.
	 *
	 * Composed on the server from the five reads the terminal loads for an open
	 * symbol — see `ApiSignalRead`. `null` for a symbol nothing has heard of.
	 */
	signalRead?(symbol: string, signal?: AbortSignal): Promise<ApiSignalRead | null>;

	/**
	 * The policy view — the FOMC calendar, the target range, the scheduled
	 * releases and the Treasury curve.
	 *
	 * The one method here that takes no symbol. It is a fact about the rates
	 * everything else is priced off, not about any one listing.
	 */
	macro?(signal?: AbortSignal): Promise<ApiMacroAnswer | null>;

	/**
	 * The congressional trades disclosed in a window, with each chamber's
	 * standing. Like `macro`, about no listing: the window is the only key.
	 */
	politicians?(window: ApiPoliticiansWindow, signal?: AbortSignal): Promise<ApiPoliticians | null>;

	/** One sitting member's page, by bioguide ID; `null` when the ID has no page (a 404). */
	politician?(id: string, signal?: AbortSignal): Promise<ApiPolitician | null>;

	/**
	 * Historical bars, oldest first. Daily for `5D` and longer; intraday for
	 * `1D`. These feed the price chart, the toolbar readout and the indicator
	 * checks — unless `PUBLIC_TRADINGVIEW_CHART` is on, when the chart is a
	 * TradingView embed fetching its own history.
	 */
	bars?(symbol: string, range: BarRange, signal?: AbortSignal): Promise<ApiBar[]>;

	/**
	 * The `1D` day's pre-market and after-hours bars, each marked by session —
	 * the chart's grey line. Empty for a name nothing traded outside hours.
	 */
	extendedBars?(symbol: string, signal?: AbortSignal): Promise<ApiBar[]>;

	/**
	 * The intraday sessions this deployment has stored for a name, which `5D`
	 * draws with today's `1D` bars (`domain/fiveDay.ts`).
	 */
	sessions?(symbol: string, signal?: AbortSignal): Promise<ApiIntradayHistory>;

	/** The stored sessions the market map can replay, newest first. Any failure throws, with its words. */
	mapSessions?(signal?: AbortSignal): Promise<ApiMapSessions>;

	/** One stored session as the map's frames; `null` when nothing is stored for the date (a 404). */
	mapReplay?(date: string, signal?: AbortSignal): Promise<ApiMapReplay | null>;

	/** One expiry of the option chain, windowed around the money. */
	chain?(symbol: string, expiry?: string, signal?: AbortSignal): Promise<ApiChain | null>;

	/** The market-wide read: sectors, breadth, session status, fear & greed. */
	overview?(signal?: AbortSignal): Promise<ApiOverview | null>;

	/** The largest listings, for the search box's instant matches. */
	universe?(signal?: AbortSignal): Promise<ApiScreenRow[]>;

	/**
	 * One page of the screener's search over every listing. `query` is
	 * `serializeQuery`'s output; a malformed one is refused by the server (404)
	 * and thrown with its words.
	 */
	screen?(query: string, signal?: AbortSignal): Promise<ApiScreen>;

	/** Retail positioning and message volume. See `ApiCrowd` on what it is not. */
	crowd?(symbol: string, signal?: AbortSignal): Promise<ApiCrowd | null>;

	/**
	 * Reddit chatter for one name, with whatever history has been collected.
	 *
	 * The only method here backed by our own store rather than a read-through
	 * to an upstream, because the sources behind it keep no archive. It never
	 * 404s for a quiet name — an unmentioned symbol answers with the counts
	 * absent, which is a different fact from "no such symbol".
	 */
	social?(symbol: string, signal?: AbortSignal): Promise<ApiSymbolSocial | null>;

	/** The pre- or post-market print, when the session has one. */
	extended?(symbol: string, signal?: AbortSignal): Promise<ApiExtended | null>;
}

export type {
	ApiBar,
	ApiChain,
	ApiChainRow,
	ApiCompany,
	ApiCrowd,
	ApiEarningsHistory,
	ApiEarningsPrint,
	ApiExtended,
	ApiExpiry,
	ApiFearGreed,
	ApiIntradayHistory,
	ApiMatch,
	ApiNews,
	ApiOverview,
	ApiPositioning,
	ApiPriceTick,
	ApiReturns,
	ApiSectorHeat,
	ApiShortInterest,
	ApiSocialPoint,
	ApiSocialRow,
	ApiSymbolSocial,
	ApiTargets,
	ApiScreen,
	ApiScreenRow,
	BarRange
} from './api';

export { meridian as provider } from './meridian';
