/**
 * Nasdaq — everything about a company that isn't the option chain.
 *
 * `api.nasdaq.com` is the feed behind nasdaq.com's own quote pages. Free, no
 * key, no CORS. It answers for every US listing, not just Nasdaq-listed ones,
 * and it is the only free source found that carries analyst price targets and
 * short interest without a paid tier.
 *
 * ## Two things to know about this API
 *
 * **Everything is a display string.** `"$311.00"`, `"0.524%"`, `"N/A"`,
 * `"4,538,789,980,000"`. Nothing is a number and nothing is null — an absent
 * value is the literal `"N/A"`. `money()` in `../http.ts` is the coercion, and
 * it returns `undefined` rather than `0` so a real zero stays distinguishable.
 *
 * **Every path is asset-class scoped.** `?assetclass=stocks` 400s for SPY,
 * which is an `etf`. The class is not derivable from the symbol, so it is
 * probed once and cached — see `assetClass()`.
 */

import { cached } from '../cache';
import { isoDate, money, positive, upstream } from '../http';

const BASE = 'https://api.nasdaq.com/api';

const QUOTE_TTL_MS = 30_000;
const QUOTE_SWR_MS = 90_000;
/** Fundamentals, targets and short interest move on a filing cadence, not a tick. */
const STATIC_TTL_MS = 6 * 60 * 60_000;
const BARS_TTL_MS = 30 * 60_000;
const NEWS_TTL_MS = 10 * 60_000;
const UNIVERSE_TTL_MS = 10 * 60_000;
const UNIVERSE_SWR_MS = 60 * 60_000;
const SEARCH_TTL_MS = 60 * 60_000;

interface Envelope<T> {
	data: T | null;
	status?: { rCode?: number };
}

/** A `{ label, value }` cell, which is how Nasdaq returns nearly every field. */
interface Cell {
	label?: string;
	value?: string | null;
}

type CellMap = Record<string, Cell | undefined>;

const cell = (map: CellMap | undefined, key: string): string | undefined => {
	const v = map?.[key]?.value;
	return typeof v === 'string' && v.trim() && !/^n\/?a$/i.test(v.trim()) ? v.trim() : undefined;
};

async function get<T>(path: string, source: string): Promise<T | null> {
	const body = await upstream<Envelope<T>>(`${BASE}${path}`, { source: `nasdaq/${source}` });
	return body?.data ?? null;
}

/* ---- Asset class -------------------------------------------------------- */

export type AssetClass = 'stocks' | 'etf' | 'index';

/**
 * Which class a symbol trades as.
 *
 * Probed against `/info`, cheapest of the scoped paths, and held for a day —
 * a listing does not become an ETF. `stocks` is tried first because it is the
 * overwhelming majority; `null` means Nasdaq has no record under either.
 */
export async function assetClass(symbol: string): Promise<AssetClass | null> {
	return cached(`nasdaq:class:${symbol}`, { ttl: 24 * 60 * 60_000 }, async () => {
		for (const klass of ['stocks', 'etf'] as const) {
			try {
				const data = await get<{ symbol?: string }>(
					`/quote/${encodeURIComponent(symbol)}/info?assetclass=${klass}`,
					'info'
				);
				if (data?.symbol) return klass;
			} catch {
				// A 400 here is "wrong class", not "upstream down" — try the next.
			}
		}
		return null;
	});
}

/* ---- Quote -------------------------------------------------------------- */

export interface NasdaqQuote {
	symbol: string;
	name: string;
	exchange: string;
	px: number;
	pct: number;
	change: number;
	prevClose?: number;
	volume?: number;
	week52Low?: number;
	week52High?: number;
	/** Nasdaq's own words: "Open", "Closed", "Pre Market", "After Hours". */
	marketStatus: string;
	assetClass: AssetClass;
}

interface InfoBody {
	symbol?: string;
	companyName?: string;
	exchange?: string;
	assetClass?: string;
	marketStatus?: string;
	primaryData?: {
		lastSalePrice?: string;
		netChange?: string;
		percentageChange?: string;
		volume?: string;
		deltaIndicator?: string;
	};
	keyStats?: { fiftyTwoWeekHighLow?: Cell };
}

/** `"202.16 - 344.57"` or `"$344.57/$202.16"` -> `[low, high]`. */
function rangePair(text: string | undefined): [number | undefined, number | undefined] {
	if (!text) return [undefined, undefined];
	const parts = text.split(/[/-]/).map((p) => money(p));
	const nums = parts.filter((n): n is number => n !== undefined);
	if (nums.length < 2) return [undefined, undefined];
	return [Math.min(...nums), Math.max(...nums)];
}

export async function quote(symbol: string): Promise<NasdaqQuote | null> {
	const klass = await assetClass(symbol);
	if (!klass) return null;

	return cached(
		`nasdaq:quote:${symbol}`,
		{ ttl: QUOTE_TTL_MS, staleWhileRevalidate: QUOTE_SWR_MS },
		async () => {
			const d = await get<InfoBody>(
				`/quote/${encodeURIComponent(symbol)}/info?assetclass=${klass}`,
				'info'
			);
			const px = money(d?.primaryData?.lastSalePrice);
			if (!d || px === undefined) return null;

			const change = money(d.primaryData?.netChange) ?? 0;
			const pct = money(d.primaryData?.percentageChange) ?? 0;
			const [low, high] = rangePair(d.keyStats?.fiftyTwoWeekHighLow?.value ?? undefined);

			return {
				symbol: (d.symbol ?? symbol).toUpperCase(),
				name: d.companyName ?? '',
				exchange: d.exchange ?? '',
				px,
				change,
				pct,
				// Nasdaq gives the change but not the base; the previous close is
				// the difference, and it is what every day-move figure divides by.
				prevClose: px - change || undefined,
				volume: positive(d.primaryData?.volume),
				week52Low: low,
				week52High: high,
				marketStatus: d.marketStatus ?? '',
				assetClass: klass
			} satisfies NasdaqQuote;
		}
	);
}

/* ---- Summary: sector, cap, averages ------------------------------------- */

export interface NasdaqSummary {
	symbol: string;
	sector?: string;
	industry?: string;
	/** In whole currency units, not millions — Nasdaq reports it unscaled. */
	marketCap?: number;
	avgVolume?: number;
	shareVolume?: number;
	prevClose?: number;
	week52Low?: number;
	week52High?: number;
	/** Already in percent. */
	dividendYield?: number;
	annualDividend?: number;
	exDividend?: string;
	/** Nasdaq's own one-year consensus target, when it carries one. */
	oneYearTarget?: number;
}

export async function summary(symbol: string): Promise<NasdaqSummary | null> {
	const klass = await assetClass(symbol);
	if (!klass) return null;

	return cached(`nasdaq:summary:${symbol}`, { ttl: STATIC_TTL_MS }, async () => {
		const d = await get<{ summaryData?: CellMap }>(
			`/quote/${encodeURIComponent(symbol)}/summary?assetclass=${klass}`,
			'summary'
		);
		const m = d?.summaryData;
		if (!m) return null;

		const [low, high] = rangePair(cell(m, 'FiftTwoWeekHighLow'));

		return {
			symbol,
			sector: cell(m, 'Sector'),
			industry: cell(m, 'Industry'),
			marketCap: positive(cell(m, 'MarketCap')),
			// ETFs report a 50-day average under a different key than equities.
			avgVolume: positive(cell(m, 'AverageVolume') ?? cell(m, 'FiftyDayAvgDailyVol')),
			shareVolume: positive(cell(m, 'ShareVolume')),
			prevClose: positive(cell(m, 'PreviousClose')),
			week52Low: low,
			week52High: high,
			dividendYield: money(cell(m, 'Yield')),
			annualDividend: money(cell(m, 'AnnualizedDividend')),
			exDividend: isoDate(cell(m, 'ExDividendDate')),
			oneYearTarget: positive(cell(m, 'OneYrTarget'))
		} satisfies NasdaqSummary;
	});
}

/* ---- Valuation: P/E and the EPS series ---------------------------------- */

export interface NasdaqValuation {
	symbol: string;
	/** Trailing P/E as Nasdaq computes it. */
	peTTM?: number;
	/** Sum of the last four reported quarters. */
	epsTTM?: number;
	/** Consensus EPS for the next full fiscal year — the forward multiple's denominator. */
	epsForward?: number;
	/** Next scheduled report, `YYYY-MM-DD`, when the calendar carries one. */
	nextEarnings?: string;
	/** The fiscal quarter the next report covers, e.g. `Sep 2026`. */
	nextEarningsPeriod?: string;
}

interface EpsBody {
	earningsPerShare?: {
		type?: string;
		period?: string;
		consensus?: number | string;
		earnings?: number | string;
	}[];
}

interface ForecastBody {
	yearlyForecast?: { rows?: { fiscalEnd?: string; consensusEPSForecast?: number | string }[] };
}

interface DividendBody {
	dividendHeaderValues?: { label?: string; value?: string }[];
}

export async function valuation(symbol: string): Promise<NasdaqValuation | null> {
	const klass = await assetClass(symbol);
	if (!klass) return null;

	return cached(`nasdaq:valuation:${symbol}`, { ttl: STATIC_TTL_MS }, async () => {
		const [epsRes, forecastRes, divRes] = await Promise.allSettled([
			get<EpsBody>(`/quote/${encodeURIComponent(symbol)}/eps`, 'eps'),
			get<ForecastBody>(`/analyst/${encodeURIComponent(symbol)}/earnings-forecast`, 'forecast'),
			get<DividendBody>(
				`/quote/${encodeURIComponent(symbol)}/dividends?assetclass=${klass}`,
				'dividends'
			)
		]);

		const value = <T>(r: PromiseSettledResult<T | null>): T | undefined =>
			r.status === 'fulfilled' && r.value ? r.value : undefined;

		const rows = value(epsRes)?.earningsPerShare ?? [];
		const reported = rows.filter((r) => r.type === 'PreviousQuarter');
		const upcoming = rows.find((r) => r.type === 'UpcomingQuarter');

		// Trailing twelve months is the last four *reported* quarters. Anything
		// short of four would be a partial year presented as a full one, so it
		// is left undefined rather than summed to a number that reads wrong.
		const last4 = reported.slice(-4).map((r) => money(r.earnings));
		const epsTTM =
			last4.length === 4 && last4.every((v) => v !== undefined)
				? Number(last4.reduce((a, b) => (a ?? 0) + (b ?? 0), 0)?.toFixed(2))
				: undefined;

		// The forecast rows are ascending by fiscal year and the first is the
		// year in progress. The *next* one is what a forward multiple means.
		const forecastRows = value(forecastRes)?.yearlyForecast?.rows ?? [];
		const forward = forecastRows[1] ?? forecastRows[0];

		const peCell = value(divRes)?.dividendHeaderValues?.find((v) =>
			/p\/e ratio/i.test(v.label ?? '')
		);

		return {
			symbol,
			peTTM: positive(peCell?.value),
			epsTTM,
			epsForward: positive(forward?.consensusEPSForecast),
			nextEarningsPeriod: upcoming?.period
		} satisfies NasdaqValuation;
	});
}

/* ---- Analyst coverage --------------------------------------------------- */

export interface NasdaqTargets {
	symbol: string;
	low?: number;
	mean?: number;
	high?: number;
	buy: number;
	hold: number;
	sell: number;
	/** Nasdaq's own worded consensus, e.g. "Hold", "Strong Buy". */
	consensus?: string;
	/** How many firms the consensus is based on. */
	analystCount: number;
}

interface TargetBody {
	consensusOverview?: {
		lowPriceTarget?: number;
		priceTarget?: number;
		highPriceTarget?: number;
		buy?: number;
		hold?: number;
		sell?: number;
	};
}

interface RatingsBody {
	meanRatingType?: string;
	ratingsSummary?: string;
	brokerNames?: string[];
}

export async function targets(symbol: string): Promise<NasdaqTargets | null> {
	return cached(`nasdaq:targets:${symbol}`, { ttl: STATIC_TTL_MS }, async () => {
		const [targetRes, ratingRes] = await Promise.allSettled([
			get<TargetBody>(`/analyst/${encodeURIComponent(symbol)}/targetprice`, 'targetprice'),
			get<RatingsBody>(`/analyst/${encodeURIComponent(symbol)}/ratings`, 'ratings')
		]);

		const overview =
			targetRes.status === 'fulfilled' ? targetRes.value?.consensusOverview : undefined;
		const ratings = ratingRes.status === 'fulfilled' ? ratingRes.value : undefined;

		const buy = overview?.buy ?? 0;
		const hold = overview?.hold ?? 0;
		const sell = overview?.sell ?? 0;

		// No target and no coverage means nothing is following this name — a
		// normal state for an ETF, and not the same as a failed request.
		if (!overview && !ratings?.meanRatingType) return null;

		// `"Based on 29 analysts offering recommendations"` is the only place the
		// firm count appears; the buckets are a subset that omits some firms.
		const counted = ratings?.ratingsSummary?.match(/(\d+)\s+analysts?/i);

		return {
			symbol,
			low: positive(overview?.lowPriceTarget),
			mean: positive(overview?.priceTarget),
			high: positive(overview?.highPriceTarget),
			buy,
			hold,
			sell,
			consensus: ratings?.meanRatingType?.trim() || undefined,
			analystCount: counted ? Number(counted[1]) : buy + hold + sell
		} satisfies NasdaqTargets;
	});
}

/* ---- Short interest ----------------------------------------------------- */

export interface NasdaqShortInterest {
	symbol: string;
	/** Settlement date of the most recent report, `YYYY-MM-DD`. */
	settlementDate: string;
	/** Shares held short. */
	shares: number;
	avgDailyVolume?: number;
	daysToCover?: number;
	/** Change in shares short versus the previous report, in percent. */
	changePct?: number;
}

interface ShortInterestBody {
	shortInterestTable?: {
		rows?: {
			settlementDate?: string;
			interest?: string;
			avgDailyShareVolume?: string;
			daysToCover?: string | number;
		}[];
	};
}

export async function shortInterest(symbol: string): Promise<NasdaqShortInterest | null> {
	const klass = await assetClass(symbol);
	if (!klass) return null;

	return cached(`nasdaq:si:${symbol}`, { ttl: STATIC_TTL_MS }, async () => {
		const d = await get<ShortInterestBody>(
			`/quote/${encodeURIComponent(symbol)}/short-interest?assetclass=${klass}`,
			'short-interest'
		);

		const rows = d?.shortInterestTable?.rows ?? [];
		if (!rows.length) return null;

		// Reported twice a month, newest first. The second row is what makes the
		// change figure possible.
		const latest = rows[0];
		const previous = rows[1];

		const shares = positive(latest.interest);
		const date = isoDate(latest.settlementDate);
		if (shares === undefined || !date) return null;

		const prevShares = positive(previous?.interest);

		return {
			symbol,
			settlementDate: date,
			shares,
			avgDailyVolume: positive(latest.avgDailyShareVolume),
			daysToCover: positive(latest.daysToCover),
			changePct: prevShares ? ((shares - prevShares) / prevShares) * 100 : undefined
		} satisfies NasdaqShortInterest;
	});
}

/* ---- Historical bars ---------------------------------------------------- */

export interface Bar {
	/** `YYYY-MM-DD`. */
	date: string;
	open: number;
	high: number;
	low: number;
	close: number;
	volume: number;
}

interface HistoricalBody {
	tradesTable?: {
		rows?: {
			date?: string;
			close?: string;
			open?: string;
			high?: string;
			low?: string;
			volume?: string;
		}[];
	};
}

const isoToday = () => new Date().toISOString().slice(0, 10);
const isoDaysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

/**
 * Daily OHLCV, oldest first.
 *
 * `days` is calendar days back, not bars — the endpoint takes a date window and
 * weekends and holidays simply aren't in it, so asking for a year of bars means
 * asking for 365 days and receiving ~252.
 */
export async function bars(symbol: string, days: number): Promise<Bar[]> {
	const klass = await assetClass(symbol);
	if (!klass) return [];

	return cached(`nasdaq:bars:${symbol}:${days}`, { ttl: BARS_TTL_MS }, async () => {
		const d = await get<HistoricalBody>(
			`/quote/${encodeURIComponent(symbol)}/historical?assetclass=${klass}` +
				`&fromdate=${isoDaysAgo(days)}&todate=${isoToday()}&limit=${Math.ceil(days) + 10}`,
			'historical'
		);

		const rows = d?.tradesTable?.rows ?? [];

		const out: Bar[] = [];
		for (const r of rows) {
			const date = isoDate(r.date);
			const close = positive(r.close);
			if (!date || close === undefined) continue;

			const open = positive(r.open) ?? close;
			out.push({
				date,
				open,
				// A thin session can report a high or low of "N/A"; the bar is
				// still real, so it degrades to the body rather than being dropped.
				high: positive(r.high) ?? Math.max(open, close),
				low: positive(r.low) ?? Math.min(open, close),
				close,
				volume: money(r.volume) ?? 0
			});
		}

		// Nasdaq returns newest first; every indicator here reads forwards.
		return out.sort((a, b) => (a.date < b.date ? -1 : 1));
	});
}

/* ---- Search ------------------------------------------------------------- */

export interface NasdaqMatch {
	symbol: string;
	name: string;
	/** "Common Stock", "ETF", "MUTUALFUNDS" — Nasdaq mixes two vocabularies. */
	type: string;
	exchange: string;
}

interface AutocompleteBody {
	data?: {
		symbol?: string;
		name?: string;
		subCategory?: string;
		asset?: string;
		exchange?: string;
	}[];
}

/** Tradeable US listings. Mutual funds have no intraday quote, so they're out. */
const TRADEABLE = /^(STOCKS|ETF)$/i;

export async function search(query: string, limit = 12): Promise<NasdaqMatch[]> {
	const q = query.trim();
	if (q.length < 1) return [];

	return cached(`nasdaq:search:${q.toLowerCase()}`, { ttl: SEARCH_TTL_MS }, async () => {
		const body = await upstream<AutocompleteBody>(
			`${BASE}/autocomplete/slookup/${limit * 3}?search=${encodeURIComponent(q)}`,
			{ source: 'nasdaq/autocomplete' }
		);

		const rows = body?.data ?? [];
		const upper = q.toUpperCase();
		const seen = new Set<string>();
		const out: NasdaqMatch[] = [];

		for (const r of rows) {
			const symbol = (r.symbol ?? '').toUpperCase().trim();
			if (!symbol || seen.has(symbol)) continue;
			if (!TRADEABLE.test(r.asset ?? '')) continue;

			seen.add(symbol);
			out.push({
				symbol,
				name: r.name ?? '',
				type: r.subCategory || (r.asset ?? ''),
				exchange: r.exchange ?? ''
			});
		}

		// Nasdaq returns these alphabetically, which for "appl" puts `AADX` and
		// `AAOI` above `AAPL` and buries Apple in the middle of the list. The
		// company name has to count for something too: "appl" is a prefix of
		// "Apple Inc." but not of the ticker `AAPL`, and the name match is what
		// makes that query land on the company a person meant.
		const rank = (m: NasdaqMatch) => {
			if (m.symbol === upper) return 0;
			if (m.name.toUpperCase().startsWith(upper)) return 1;
			if (m.symbol.startsWith(upper)) return 2;
			return 3;
		};

		return out
			.sort((a, b) => rank(a) - rank(b) || a.symbol.length - b.symbol.length)
			.slice(0, limit);
	});
}

/* ---- The universe ------------------------------------------------------- */

export interface UniverseRow {
	symbol: string;
	name: string;
	px: number;
	pct: number;
	marketCap: number;
	sector: string;
	industry: string;
	volume?: number;
}

interface ScreenerBody {
	rows?: {
		symbol?: string;
		name?: string;
		lastsale?: string;
		pctchange?: string;
		marketCap?: string;
		sector?: string;
		industry?: string;
		volume?: string;
	}[];
}

/**
 * Every US listing with a sector and a market cap — one request, ~7,000 rows.
 *
 * This is what the market map and the screener are built from, and it is the
 * reason both can show a real tape rather than a fixed list: the constituents,
 * their sectors, their caps and their moves all come from the same snapshot,
 * so nothing on either screen is stitched from a different moment.
 *
 * `download=true` is what adds `sector` and `volume`; without it the response
 * is symbol, price, change and cap only.
 */
export async function universe(): Promise<UniverseRow[]> {
	return cached(
		'nasdaq:universe',
		{ ttl: UNIVERSE_TTL_MS, staleWhileRevalidate: UNIVERSE_SWR_MS },
		async () => {
			const d = await upstream<Envelope<ScreenerBody>>(
				`${BASE}/screener/stocks?tableonly=false&limit=25000&offset=0&download=true`,
				{ source: 'nasdaq/screener', timeoutMs: 30_000 }
			);

			const rows = d?.data?.rows ?? [];
			const out: UniverseRow[] = [];

			for (const r of rows) {
				const symbol = (r.symbol ?? '').trim().toUpperCase();
				const px = positive(r.lastsale);
				const cap = positive(r.marketCap);
				const sector = (r.sector ?? '').trim();

				// No cap or no sector means it can't be sized or placed on the map.
				// Test issues and blank-sector shells are what this drops.
				if (!symbol || px === undefined || cap === undefined || !sector) continue;

				out.push({
					symbol,
					name: (r.name ?? '').replace(/\s+Common Stock\s*$/i, '').trim(),
					px,
					pct: money(r.pctchange) ?? 0,
					marketCap: cap,
					sector,
					industry: (r.industry ?? '').trim(),
					volume: positive(r.volume)
				});
			}

			return out.sort((a, b) => b.marketCap - a.marketCap);
		}
	);
}

/* ---- News --------------------------------------------------------------- */

export interface NewsArticle {
	id: string;
	title: string;
	source: string;
	at: number;
	url: string;
	summary: string;
	related: string[];
	category: string;
}

const RSS = 'https://www.nasdaq.com/feed/rssoutbound';

/** Strips CDATA and decodes the five XML entities that appear in these feeds. */
function xmlText(raw: string): string {
	return raw
		.replace(/^\s*<!\[CDATA\[/, '')
		.replace(/\]\]>\s*$/, '')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;|&apos;/g, "'")
		.replace(/&amp;/g, '&')
		.replace(/<[^>]+>/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function tag(item: string, name: string): string {
	const m = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
	return m ? xmlText(m[1]) : '';
}

/**
 * Nasdaq's RSS wire, per symbol or market-wide.
 *
 * RSS rather than a JSON endpoint because Nasdaq's article API is gated and
 * this is not — same articles, same publishers, and `<nasdaq:tickers>` carries
 * the symbol tags that a per-symbol view needs.
 */
export async function news(symbol?: string, limit = 40): Promise<NewsArticle[]> {
	const key = `nasdaq:news:${symbol ?? 'market'}`;
	const url = symbol ? `${RSS}?symbol=${encodeURIComponent(symbol)}` : `${RSS}?category=Markets`;

	return cached(key, { ttl: NEWS_TTL_MS, staleWhileRevalidate: NEWS_TTL_MS }, async () => {
		const xml = await upstream<string>(url, { source: 'nasdaq/rss', accept: 'text' });
		const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];

		const out: NewsArticle[] = [];
		for (const item of items) {
			const title = tag(item, 'title');
			const link = tag(item, 'link');
			if (!title || !link) continue;

			const published = Date.parse(tag(item, 'pubDate'));

			out.push({
				id: tag(item, 'guid') || link,
				title,
				// `dc:creator` is the publisher — "The Motley Fool", "Zacks".
				source: tag(item, 'dc:creator') || 'Nasdaq',
				at: Number.isFinite(published) ? published : Date.now(),
				url: link,
				summary: tag(item, 'description'),
				related: [
					...new Set(
						tag(item, 'nasdaq:tickers')
							.split(',')
							.map((s) => s.trim().toUpperCase())
							.filter(Boolean)
					)
				],
				category: tag(item, 'category')
			});
		}

		return out.sort((a, b) => b.at - a.at).slice(0, limit);
	});
}

/* ---- Earnings calendar -------------------------------------------------- */

interface CalendarBody {
	rows?: { symbol?: string; time?: string; epsForecast?: string; fiscalQuarterEnding?: string }[];
}

export interface CalendarEntry {
	symbol: string;
	date: string;
	/** `bmo` before open, `amc` after close, or empty. */
	hour: string;
	epsEstimate?: number;
	period?: string;
}

/**
 * Who reports on a given day.
 *
 * Scanned forward from today by `../market.ts` to find one symbol's next date —
 * there is no per-symbol endpoint for it, and a day of the calendar is cached
 * once and answers for every symbol that asks.
 */
export async function earningsOn(date: string): Promise<CalendarEntry[]> {
	return cached(`nasdaq:calendar:${date}`, { ttl: 12 * 60 * 60_000 }, async () => {
		const d = await get<CalendarBody>(`/calendar/earnings?date=${date}`, 'calendar');

		return (d?.rows ?? [])
			.filter((r) => r.symbol)
			.map((r): CalendarEntry => {
				const time = (r.time ?? '').toLowerCase();
				return {
					symbol: (r.symbol ?? '').trim().toUpperCase(),
					date,
					hour: time.includes('pre-market') ? 'bmo' : time.includes('after-hours') ? 'amc' : '',
					epsEstimate: money(r.epsForecast),
					period: r.fiscalQuarterEnding
				};
			});
	});
}
