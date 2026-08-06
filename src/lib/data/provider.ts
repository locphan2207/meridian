/**
 * The provider seam the data README has been describing.
 *
 * Everything above this file speaks in these shapes and never names a vendor.
 * Swapping Finnhub for Alpaca or Polygon means writing one more module that
 * satisfies `MarketDataProvider` and changing the export at the bottom.
 *
 * Scope was originally price only. It is now price *plus the company record* —
 * fundamentals, analyst coverage, the earnings date and per-symbol news — which
 * is the set the vendor's free tier actually answers for. What it still does
 * not cover is deliberate rather than pending: price targets, social sentiment,
 * options chains and historical candles are all premium on this vendor, so
 * those fields stay simulated and this interface does not pretend otherwise.
 *
 * Every field on `Fundamentals` is optional. That is not defensive habit — the
 * vendor's metric map is genuinely sparse and its keys vary by symbol, so a
 * caller has to be able to tell "we asked and there is none" from "zero".
 */

/** A point-in-time reading. Enough to seed a symbol and compute its day move. */
export interface Snapshot {
	symbol: string;
	/** Last traded price. */
	px: number;
	open: number;
	high: number;
	low: number;
	/** Previous session's close — the denominator for every day-move figure. */
	prevClose: number;
	/** When the provider stamped it. */
	at: number;
}

/** A single print off the stream. Price only; the day move is derived. */
export interface Trade {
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
	/** Publication. */
	source: string;
	/** Published at, epoch ms. */
	at: number;
	/** The original article — the only place a headline can be read in full. */
	url: string;
	summary: string;
	/** Tickers the vendor tagged. Frequently empty, so never a filter key. */
	related: string[];
	/** Vendor's own category, e.g. "company", "forex". Often uninformative. */
	category?: string;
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

export interface MarketDataProvider {
	readonly name: string;

	/**
	 * One reading per symbol. Symbols the provider doesn't know are omitted
	 * rather than returned empty, so callers can tell "no data" from "zero".
	 */
	snapshot(symbols: string[]): Promise<Snapshot[]>;

	/**
	 * Subscribes to live prints. Returns an unsubscribe function.
	 *
	 * Optional because not every provider or transport can stream — see
	 * `streamUrl()` in transport.ts, which returns null under a proxy. Callers
	 * must handle its absence by polling `snapshot` instead.
	 */
	stream?(
		symbols: string[],
		onTrade: (trades: Trade[]) => void,
		onStatus: (status: StreamStatus) => void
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
}

export { finnhub as provider } from './finnhub';
