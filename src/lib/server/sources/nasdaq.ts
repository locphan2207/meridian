/**
 * Nasdaq — everything about a company, the option chain included.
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

import { INSIDER_ROWS } from '$lib/domain/checks';
import { isCommonEquity } from '$lib/domain/equity';
import {
	DEFAULT_LAG,
	daysBetween,
	monthsApart,
	nextQuarterEnd,
	SEARCH_FROM,
	SEARCH_TO,
	searchDays
} from '$lib/domain/reportDay';
import { extendedMove, tableTradeTime } from '$lib/domain/extendedBasis';
import { stampInstant, type MinutePoint } from '$lib/domain/extendedPrint';
import { closeMinuteOf } from '$lib/domain/intraday';
import { closeDateOf, nightTrade, type MarketCalendar } from '$lib/domain/lastSession';
import { feedDateFor, feedStamp } from '$lib/domain/macro';
import { chainAnswer, type NasdaqChain } from '$lib/domain/nasdaqChain';
import { envelopeVerdict, type EnvelopeStatus } from '$lib/domain/nasdaqEnvelope';
import { calendarWall, isExtended, sessionOf, type TapeSession } from '$lib/domain/session';
import { splitRows, type Restated, type Split, type SplitRow } from '$lib/domain/splits';
import { cached, held } from '../cache';
import { isoDate, money, positive, TooLarge, upstream, UpstreamError } from '../http';

const BASE = 'https://api.nasdaq.com/api';

const QUOTE_TTL_MS = 30_000;
/** How long a quote page's read is held: what the night print's refresh states. */
export const QUOTE_HOLD_MS = QUOTE_TTL_MS;
const QUOTE_SWR_MS = 90_000;
/** Fundamentals, targets and short interest move on a filing cadence, not a tick. */
const STATIC_TTL_MS = 6 * 60 * 60_000;
const BARS_TTL_MS = 30 * 60_000;
const NEWS_TTL_MS = 10 * 60_000;
const UNIVERSE_TTL_MS = 10 * 60_000;
const UNIVERSE_SWR_MS = 60 * 60_000;
/** Twenty-five requests price the map, so these are held twice as long as one quote. */
const BATCH_TTL_MS = 60_000;
const BATCH_SWR_MS = 5 * 60_000;
const SEARCH_TTL_MS = 60 * 60_000;
/**
 * A price read while the feed itself says the market is closed — overnight,
 * weekends, holidays — cannot move until the next session opens, so it is held
 * this long instead of a minute. Decided from the answer's own status, never
 * the clock, for the reason `domain/session.ts` gives: a clock is wrong on
 * every holiday. Five minutes rather than longer so the first pre-market
 * prints at 04:00 are not held back.
 */
const CLOSED_TTL_MS = 5 * 60_000;

interface Envelope<T> {
	data: T | null;
	status?: EnvelopeStatus;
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

/**
 * A vendor fault Nasdaq answered as a 200 — see `domain/nasdaqEnvelope.ts`.
 * A 502 like any other feed failure; its own class only so `assetClass` can
 * read it as "listed under this class, but the page failed".
 */
export class VendorFault extends UpstreamError {}

async function get<T>(path: string, source: string): Promise<T | null> {
	const body = await upstream<Envelope<T>>(`${BASE}${path}`, { source: `nasdaq/${source}` });
	const verdict = envelopeVerdict(body);
	if (verdict.kind === 'fault') throw new VendorFault(`nasdaq/${source}`, 502, verdict.message);
	return body?.data ?? null;
}

/**
 * Throws the first failure when every one of a composition's reads failed.
 *
 * The compositions below settle their reads independently and build what came
 * back, which is right while any of them answered. When none did, building
 * returns the shape of "nothing here" — no coverage, no figures — and `cached`
 * would hold that for hours. Thrown instead, the failure keeps its status, and
 * `cached` serves the last good value if it has one.
 */
function allFailed(results: PromiseSettledResult<unknown>[]): void {
	if (results.length && results.every((r) => r.status === 'rejected')) {
		throw (results[0] as PromiseRejectedResult).reason;
	}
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
		let failure: unknown;
		for (const klass of ['stocks', 'etf'] as const) {
			try {
				const data = await get<{ symbol?: string }>(
					`/quote/${encodeURIComponent(symbol)}/info?assetclass=${klass}`,
					'info'
				);
				// The wrong class is a 200 with `data: null` — try the next.
				if (data?.symbol) return klass;
			} catch (e) {
				// The vendor failed behind the page, but the class check before
				// it passed: the wrong class answers "Symbol not exists." instead
				// (`domain/nasdaqEnvelope.ts`). So the listing is this class, and
				// the failure belongs to the reads that come next, not to here.
				if (e instanceof VendorFault) return klass;
				failure ??= e;
			}
		}
		// A class neither read answered is not a symbol with no record. Thrown,
		// so a refusal or an outage is not cached as "no such listing" for a day
		// — which is what one blocked minute at a cold start used to do to every
		// symbol it touched.
		if (failure) throw failure;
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
	/**
	 * The last completed regular session, as Nasdaq's quote page states it
	 * outside the session — see `closeBlock` for the two forms it takes. Absent during
	 * the session, when there is no such block.
	 */
	lastClose?: SessionClose;
	/**
	 * `primaryData`'s own stamp, as sent: `"Dec 10, 2026 9:40 PM ET"` for a
	 * trade, a bare date once closed. Read only for the night print
	 * (`domain/extendedPrint` `pickNightPrint`), which judges it.
	 */
	stamp?: string;
}

/** A completed regular session's close and move, for one name. */
export interface SessionClose {
	/** `YYYY-MM-DD`. */
	date: string;
	px: number;
	change: number;
	pct: number;
}

interface InfoPrice {
	lastSalePrice?: string;
	netChange?: string;
	percentageChange?: string;
	volume?: string;
	deltaIndicator?: string;
	lastTradeTimestamp?: string;
}

interface InfoBody {
	symbol?: string;
	companyName?: string;
	exchange?: string;
	assetClass?: string;
	marketStatus?: string;
	primaryData?: InfoPrice | null;
	/** Outside the session, the block that says how the last one closed. */
	secondaryData?: InfoPrice | null;
	keyStats?: { fiftyTwoWeekHighLow?: Cell };
}

const MONTH_NUMBER: Record<string, string> = {
	Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
	Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'
};

/**
 * The first `"Oct 20, 2026"` in a display string, as `"2026-10-20"`. Nasdaq
 * writes a date this way in "Closed at Oct 20, 2026 4:00 PM ET" and in
 * "Last price as of Oct 19, 2026". Parsed by hand rather than by `Date.parse`,
 * which reads it in the server's zone.
 */
export function nasdaqDate(text: string | undefined): string | undefined {
	const m = /\b([A-Z][a-z]{2}) (\d{1,2}), (\d{4})\b/.exec(text ?? '');
	const month = m && MONTH_NUMBER[m[1]];
	return m && month ? `${m[3]}-${month}-${m[2].padStart(2, '0')}` : undefined;
}

/**
 * The last completed session as a quote page states it, in either of the two
 * forms Nasdaq uses outside the session:
 *
 * - **After hours** the extended print is `primaryData` and the session sits
 *   under it, `secondaryData`, stamped "Closed at Oct 20, 2026 4:00 PM ET".
 * - **Once the market is closed** (from 20:00 ET) there is one block,
 *   `primaryData`, stamped with the bare date "Oct 20, 2026" — and its figures
 *   can differ from the 4:00 PM block's: BRK.B's close read $540.46 at 17:57
 *   and $539.82 at 20:59, the official close replacing the last print.
 *
 * A bare date is only read as a close when the page says the market is
 * closed. Before the open the batch quote stamps an untraded name with
 * *today's* bare date over yesterday's price, and a date read off that would
 * be a day wrong. During the session neither form appears.
 */
export function closeBlock(
	d: Pick<InfoBody, 'primaryData' | 'secondaryData' | 'marketStatus'>
): SessionClose | undefined {
	const closed = sessionOf(d.marketStatus) === 'closed';
	for (const block of [d.primaryData, d.secondaryData]) {
		const stamp = block?.lastTradeTimestamp ?? '';
		const bareDate = /^\s*[A-Z][a-z]{2} \d{1,2}, \d{4}\s*$/.test(stamp);
		if (!/^\s*closed at/i.test(stamp) && !(closed && bareDate)) continue;
		const date = nasdaqDate(stamp);
		const px = positive(block?.lastSalePrice);
		const unchanged = /^unch$/i.test(block?.netChange?.trim() ?? '');
		const change = money(block?.netChange) ?? (unchanged ? 0 : undefined);
		const pct = money(block?.percentageChange) ?? (unchanged ? 0 : undefined);
		if (date && px !== undefined && change !== undefined && pct !== undefined) {
			return { date, px, change, pct };
		}
	}
	return undefined;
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
		{
			ttl: (q) => (q && sessionOf(q.marketStatus) === 'closed' ? CLOSED_TTL_MS : QUOTE_TTL_MS),
			staleWhileRevalidate: QUOTE_SWR_MS
		},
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
				assetClass: klass,
				lastClose: closeBlock(d),
				...(d.primaryData?.lastTradeTimestamp ? { stamp: d.primaryData.lastTradeTimestamp } : {})
			} satisfies NasdaqQuote;
		}
	);
}

/**
 * Nasdaq's market calendar — the latest session's hours and the trade date
 * before it — for `lastSessionDate`. One small request, held five minutes
 * for every caller: the store's join and the terminal's headline read it.
 */
export async function marketCalendar(): Promise<MarketCalendar | null> {
	return cached('nasdaq:market-info', { ttl: CLOSED_TTL_MS }, async () => {
		const d = await get<{
			closeRaw?: string;
			previousTradeDate?: string;
			isBusinessDay?: boolean;
			marketIndicator?: string;
			preMarketOpeningTime?: string;
			openRaw?: string;
			ahCloseRaw?: string;
			pmOpenRaw?: string;
		}>(
			'/market-info',
			'market-info'
		);
		if (!d?.closeRaw && !d?.previousTradeDate) return null;
		return {
			closeRaw: d.closeRaw ?? undefined,
			previousTradeDate: d.previousTradeDate ?? undefined,
			isBusinessDay: typeof d.isBusinessDay === 'boolean' ? d.isBusinessDay : undefined,
			indicator: d.marketIndicator || undefined,
			preOpen: calendarWall(d.preMarketOpeningTime),
			open: calendarWall(d.openRaw),
			afterClose: calendarWall(d.ahCloseRaw),
			// The Night Session's open, 21:00 the evening before the stated day.
			nightOpen: calendarWall(d.pmOpenRaw)
		};
	});
}

/* ---- Split calendar ----------------------------------------------------- */

/**
 * Nasdaq's split calendar: the splits announced, from the day before today
 * onward (`domain/splits.ts` has the shape, the window and what each other read
 * does across a split). One request for every name; held an hour, because a
 * split is announced days ahead and the window moves once a day.
 */
const SPLITS_TTL_MS = 60 * 60_000;

export async function splits(): Promise<Split[]> {
	return cached('nasdaq:splits', { ttl: SPLITS_TTL_MS }, async () => {
		const d = await get<{ rows?: SplitRow[] | null }>('/calendar/splits', 'splits');
		return splitRows(d?.rows);
	});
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

		// Every read failing is an outage, not a name with no figures — and must
		// not be cached as one for six hours. See `allFailed`.
		allFailed([epsRes, forecastRes, divRes]);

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
		allFailed([targetRes, ratingRes]);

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

/* ---- The option chain --------------------------------------------------- */

const CHAIN_TTL_MS = 5 * 60_000;
const CHAIN_SWR_MS = 10 * 60_000;
/** SPY's whole chain decodes to 2.5 MB; four times that is room, not a target. */
const CHAIN_MAX_BYTES = 8 * 1024 * 1024;
/** Measured 1.6–4.8 s for a whole chain; the default 12 s left too little room for SPY. */
const CHAIN_TIMEOUT_MS = 20_000;

/** A name's whole chain, and when we read it — the answer carries no time of its own. */
export interface OptionChainRead extends NasdaqChain {
	at: number;
}

/**
 * Every listed expiry of a name in one read (`design/chain-from-nasdaq.md`,
 * decision 1): the tab's every expiry and the company record's put/call both
 * come from this one cache entry, so changing expiry reads nothing.
 *
 * `null` is "no listed options" or "no such listing under this class" —
 * Nasdaq's own two words for none. Anything else that is not a chain — `1000`,
 * a `400` for a parameter, rows that do not read — throws as a 502 in
 * Nasdaq's words (`domain/nasdaqChain.ts` `chainAnswer`), and `cached` holds
 * nothing for it, so a flaky vendor is asked again rather than remembered as
 * a name with no options.
 */
export async function optionChain(symbol: string): Promise<OptionChainRead | null> {
	const sym = symbol.toUpperCase();
	return cached(
		`nasdaq:chain:${sym}`,
		{ ttl: CHAIN_TTL_MS, staleWhileRevalidate: CHAIN_SWR_MS },
		async () => {
			const klass = await assetClass(sym);
			if (!klass || klass === 'index') return null;
			const source = 'nasdaq/option-chain';
			let body: unknown;
			try {
				body = await upstream<unknown>(
					`${BASE}/quote/${encodeURIComponent(sym)}/option-chain?assetclass=${klass}&fromdate=all&limit=10000`,
					{ source, timeoutMs: CHAIN_TIMEOUT_MS, maxBytes: CHAIN_MAX_BYTES }
				);
			} catch (e) {
				// Too large is the host answering more than we will read: a feed
				// failure to the route, with its own words, never a 500.
				if (e instanceof TooLarge) throw new UpstreamError(source, 502, e.message);
				throw e;
			}
			const answer = chainAnswer(body);
			if (answer.kind === 'fault') throw new VendorFault(source, 502, answer.message);
			if (answer.kind === 'none') return null;
			return { ...answer.chain, at: Date.now() };
		}
	);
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
	/** `YYYY-MM-DD` for a daily bar, an ISO instant for an intraday one. */
	date: string;
	open: number;
	high: number;
	low: number;
	close: number;
	/**
	 * Absent on intraday bars, and on a daily bar the endpoint reported no
	 * volume for. Not zero: an untraded session and an unreported one are
	 * different facts, and only one of them is a number.
	 */
	volume?: number;
	/**
	 * Set on an intraday bar outside the regular session: `pre` for 04:00–09:30
	 * ET, `post` for 16:00–20:00, `night` for the Night Session, 21:00–04:00.
	 * Absent on every regular and every daily bar — so a night bar is always
	 * marked, and `intradaySession`, which keeps the unmarked bars, never
	 * stores one.
	 */
	session?: 'pre' | 'post' | 'night';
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

export interface BarsOptions {
	/**
	 * Hold the fetched array in `cache.ts`. Defaults to `true` for interactive
	 * callers; background sweeps like the screener column warmer pass `false`
	 * so ~2,000 × 400-bar OHLCV arrays do not fill the shared cache only to be
	 * reduced to three scalars and discarded.
	 */
	cache?: boolean;
}

/**
 * Daily OHLCV, oldest first.
 *
 * `days` is calendar days back, not bars — the endpoint takes a date window and
 * weekends and holidays simply aren't in it, so asking for a year of bars means
 * asking for 365 days and receiving ~252.
 */
export async function bars(symbol: string, days: number, options?: BarsOptions): Promise<Bar[]> {
	const klass = await assetClass(symbol);
	if (!klass) return [];

	const load = async (): Promise<Bar[]> => {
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
				volume: money(r.volume)
			});
		}

		// Nasdaq returns newest first; every indicator here reads forwards.
		return out.sort((a, b) => (a.date < b.date ? -1 : 1));
	};

	if (options?.cache === false) return load();
	return cached(`nasdaq:bars:${symbol}:${days}`, { ttl: BARS_TTL_MS }, load);
}

/**
 * The day's intraday line, 04:00–20:00 ET, as five-minute bars.
 *
 * The `1D` range is the one no daily endpoint can answer, and Nasdaq's chart
 * feed is the only free source for it. Four things about that payload shape the
 * code below:
 *
 * - It is a **price line, not a chain of bars** — one point a minute, each just
 *   a timestamp and a last price. So the OHLC here is aggregated rather than
 *   reported: open is the first print in the bucket, close the last, high and
 *   low the extremes between. That is a real reduction of real prints, but it
 *   is not the exchange's own bar, and the difference matters if anyone ever
 *   reconciles it against one.
 * - It carries **no volume**, which is why `Bar.volume` is optional.
 * - **`x` is Eastern wall-clock time written as if it were UTC.** The point
 *   Nasdaq labels `"4:00 AM ET"` arrives as `04:00Z`. Read naively, every bar
 *   was stamped four hours early (five in winter) — invisible while nothing
 *   drew intraday times, and obvious the moment Meridian's own chart did.
 *   `fromEasternWall` turns it into a real instant.
 * - It runs **04:00–20:00**, pre-market through after-hours. Every point is
 *   kept and bucketed, and each extended-hours bar is marked with its session
 *   (`pre` 04:00–09:30, `post` 16:00–20:00); a regular bar carries no mark.
 *   `intraday` answers the regular session alone — the `1D` series the
 *   toolbar's readout and the public chart read, as every daily bar is — and
 *   `intradayExtended` the marked rest, which is drawn as the chart's grey
 *   line (`domain/chart.ts`, `intradayDay`). One upstream
 *   read and one cache entry behind both, so the two halves are always the
 *   same day's. The extended-hours *print* the header shows is a different
 *   table, `extendedHours` below.
 *
 * Five-minute bars: 78 of them is a session, which is the resolution both the
 * chart and the toolbar's readout need. Session edges fall on five-minute
 * boundaries, so no bucket straddles two sessions.
 *
 * The read is `charttype=rs`, which carries the same minute points as the
 * plain chart read, 04:00–20:00, plus the session's own hours
 * (`chartOpenTime`, `chartCloseTime`, wall-clock like `x`). The close is what
 * makes an early close right: on a half-day the session ends at 13:00, and the
 * prints between then and 20:00 are after-hours trading, marked `post` like
 * any other. A close the read does not state, or states outside 09:30–16:00,
 * is taken as 16:00 (`closeMinuteOf`).
 *
 * The same read, through the same cache entry, is what the scheduled intraday
 * collection stores once the session has closed (`server/intraday.ts`), so the
 * session `1D` drew is the session `5D` keeps. The collection stores the
 * regular session alone: `intradaySession` filters the marked bars out before
 * anything else sees them. The read serves one day only and ignores every
 * date parameter, which is why `5D` has to be collected rather than asked for.
 */
const INTRADAY_BUCKET_MS = 5 * 60_000;
const INTRADAY_TTL_MS = 60_000;

const PRE_OPEN_MIN = 4 * 60;
const SESSION_OPEN_MIN = 9 * 60 + 30;
const SESSION_CLOSE_MIN = 16 * 60;
const POST_CLOSE_MIN = 20 * 60;

/** The Night Session opens at 21:00 ET; it runs to the pre-market's 04:00. */
const NIGHT_OPEN_MIN = 21 * 60;

/**
 * Which session a minute of the Eastern day is in: `night` from 21:00 to
 * 04:00 (from 6 December 2026, the chart read's day opens at 21:00 the
 * evening before; `design/overnight-session.md`, B4), none in the 20:00–21:00
 * pause. `closeMinute` is the regular session's close: 16:00, or 13:00 on a
 * half-day.
 */
function sessionAt(minute: number, closeMinute: number): 'night' | 'pre' | 'regular' | 'post' | undefined {
	if (minute >= NIGHT_OPEN_MIN || minute < PRE_OPEN_MIN) return 'night';
	if (minute >= POST_CLOSE_MIN) return undefined;
	if (minute < SESSION_OPEN_MIN) return 'pre';
	if (minute < closeMinute) return 'regular';
	return 'post';
}

const EASTERN_WALL = new Intl.DateTimeFormat('en-US', {
	timeZone: 'America/New_York',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hourCycle: 'h23'
});

/** An instant's Eastern wall-clock reading, written as if it were UTC. */
function easternWall(instant: number): number {
	const p: Record<string, number> = {};
	for (const part of EASTERN_WALL.formatToParts(new Date(instant))) {
		if (part.type !== 'literal') p[part.type] = Number(part.value);
	}
	return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/**
 * The real instant behind one of Nasdaq's wall-clock `x` values.
 *
 * Eastern is UTC−4 in summer and UTC−5 in winter; whichever offset reads back
 * as the same wall time is the one in force on that date.
 */
export function fromEasternWall(x: number): number {
	for (const hours of [4, 5]) {
		const instant = x + hours * 3_600_000;
		if (easternWall(instant) === x) return instant;
	}
	return x + 5 * 3_600_000;
}

interface ChartBody {
	chart?: { x?: number; y?: number }[];
	/** The close of the session before the chart's day, in that day's shares. */
	chartPrevClose?: number;
	/** The regular session's open, wall-clock written as UTC like `x`: the chart's day. */
	chartOpenTime?: number;
	/** The regular session's close, wall-clock written as UTC like `x`. */
	chartCloseTime?: number;
}

/** One session's five-minute bars, and the minute of the day it closed. */
export interface IntradaySession {
	bars: Bar[];
	/** 960, or 780 on an early close. */
	closeMinute: number;
}

/** The chart read's newest point outside the regular session. */
export interface ExtendedPoint {
	/** The point's minute, epoch ms. Nasdaq's points are minutes; the trade is inside it. */
	at: number;
	px: number;
	session: 'pre' | 'post';
}

/**
 * The newest pre- or post-market point in Nasdaq's chart read — the price the
 * grey line ends on, at its own minute rather than its five-minute bucket's
 * start, so it can be compared with the extended-trading table's trade time
 * (`domain/extendedPrint`). Exported for the test.
 */
export function lastExtendedPoint(
	chart: ChartBody['chart'],
	closeMinute: number = SESSION_CLOSE_MIN
): ExtendedPoint | undefined {
	let last: { x: number; y: number; session: 'pre' | 'post' } | undefined;
	for (const p of chart ?? []) {
		if (typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !(p.y > 0)) continue;
		const session = sessionAt(Math.floor(p.x / 60_000) % 1440, closeMinute);
		if (session !== 'pre' && session !== 'post') continue;
		if (!last || p.x >= last.x) last = { x: p.x, y: p.y, session };
	}
	return last && { at: fromEasternWall(last.x), px: last.y, session: last.session };
}

/**
 * The chart read's newest Night Session minutes, oldest first, each at its own
 * minute — what the quote page's night print is checked against and, where
 * it has none, what the print is (`domain/extendedPrint` `pickNightPrint`).
 * The last `NIGHT_MINUTES_KEPT` only: the check looks a minute either side of
 * a stamp, and the stamp is never older than the read by much more.
 */
const NIGHT_MINUTES_KEPT = 30;

export function nightMinutes(chart: ChartBody['chart']): MinutePoint[] {
	const out: MinutePoint[] = [];
	for (const p of chart ?? []) {
		if (typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !(p.y > 0)) continue;
		if (sessionAt(Math.floor(p.x / 60_000) % 1440, SESSION_CLOSE_MIN) !== 'night') continue;
		out.push({ at: fromEasternWall(p.x), px: p.y });
	}
	return out.sort((a, b) => a.at - b.at).slice(-NIGHT_MINUTES_KEPT);
}

/**
 * Nasdaq's chart points as five-minute bars, every session, oldest first.
 * A bar outside the regular session is marked `pre`, `post` or `night`.
 *
 * Exported for the test: the reduction is the part with a reason, and the
 * fetch around it is not.
 */
export function intradayBars(
	chart: ChartBody['chart'],
	closeMinute: number = SESSION_CLOSE_MIN
): Bar[] {
	const points = (chart ?? [])
		.map((p) => ({ at: p.x, px: p.y }))
		.filter(
			(p): p is { at: number; px: number } =>
				typeof p.at === 'number' &&
				typeof p.px === 'number' &&
				Number.isFinite(p.at) &&
				Number.isFinite(p.px) &&
				p.px > 0
		)
		.sort((a, b) => a.at - b.at);

	const out: Bar[] = [];
	let bucketStart = -1;

	for (const p of points) {
		// `p.at` is still wall-clock here, so the session test and the
		// buckets are plain arithmetic on it; only the label converts.
		// The point labelled 4:00 PM is the first after-hours print, not the
		// closing auction — on 16 Oct 2026 NVDA's read 214.02 against an
		// official close of 214.13, which the 3:59 point (214.125) matched.
		const minute = Math.floor(p.at / 60_000) % 1440;
		const session = sessionAt(minute, closeMinute);
		if (!session) continue;
		const start = Math.floor(p.at / INTRADAY_BUCKET_MS) * INTRADAY_BUCKET_MS;

		if (start !== bucketStart) {
			const bar: Bar = {
				date: new Date(fromEasternWall(start)).toISOString(),
				open: p.px,
				high: p.px,
				low: p.px,
				close: p.px
			};
			if (session !== 'regular') bar.session = session;
			out.push(bar);
			bucketStart = start;
			continue;
		}

		const bar = out[out.length - 1];
		bar.high = Math.max(bar.high, p.px);
		bar.low = Math.min(bar.low, p.px);
		bar.close = p.px;
	}

	return out;
}

/**
 * Every session's bars from the one cached read, and the regular close.
 * `known` skips the asset-class lookup — see `intradaySession`.
 */
async function intradayDay(
	symbol: string,
	known?: AssetClass
): Promise<IntradaySession & { lastExtended?: ExtendedPoint; night?: MinutePoint[]; restated?: Restated }> {
	const klass = known ?? (await assetClass(symbol));
	if (!klass) return { bars: [], closeMinute: SESSION_CLOSE_MIN };

	return cached(`nasdaq:intraday:${symbol}`, { ttl: INTRADAY_TTL_MS }, async () => {
		const d = await get<ChartBody>(
			`/quote/${encodeURIComponent(symbol)}/chart?assetclass=${klass}&charttype=rs`,
			'chart'
		);

		const stated = typeof d?.chartCloseTime === 'number' ? Math.floor(d.chartCloseTime / 60_000) % 1440 : undefined;
		const closeMinute = closeMinuteOf(stated);

		return {
			bars: intradayBars(d?.chart, closeMinute),
			closeMinute,
			lastExtended: lastExtendedPoint(d?.chart, closeMinute),
			night: nightMinutes(d?.chart),
			restated: restatedClose(d)
		};
	});
}

/**
 * The grey line's newest point and the session's close, from the same cached
 * read as the bars — what `server/market.ts` weighs against the
 * extended-trading table's print. `refreshMs` is how long that read is held.
 */
export async function extendedLast(
	symbol: string
): Promise<{ closeMinute: number; last?: ExtendedPoint; night: MinutePoint[]; refreshMs: number }> {
	const day = await intradayDay(symbol);
	return { closeMinute: day.closeMinute, last: day.lastExtended, night: day.night ?? [], refreshMs: INTRADAY_TTL_MS };
}

/**
 * The chart read's previous close and its day: Nasdaq restating the last close
 * in the shares the chart's day trades in. Read only to tell whether the daily
 * history carries a split (`domain/splits.ts` `splitAdjusted`) — on SNDK's
 * split day it read 94.395 beside the history's 755.16. Absent when either
 * field is.
 */
function restatedClose(d: ChartBody | null): Restated | undefined {
	const px = d?.chartPrevClose;
	const open = d?.chartOpenTime;
	if (typeof px !== 'number' || !(px > 0) || typeof open !== 'number' || !Number.isFinite(open)) return undefined;
	return { day: new Date(open).toISOString().slice(0, 10), px };
}

/** The `rs` chart's restated previous close, from the same cached read as `1D`. */
export async function restatedPrevClose(symbol: string): Promise<Restated | undefined> {
	return (await intradayDay(symbol)).restated;
}

/** The regular session. What `/api/bars?range=1D` answers. */
export async function intraday(symbol: string): Promise<Bar[]> {
	return (await intradaySession(symbol)).bars;
}

/**
 * The regular session behind `intraday`, with its close. `known` skips the
 * asset-class lookup when the caller already knows it — the scheduled
 * collection reads five hundred names it knows are stocks, and a lookup apiece
 * would double its requests. The extended bars are filtered out here, so the
 * collection stores the session alone.
 */
export async function intradaySession(symbol: string, known?: AssetClass): Promise<IntradaySession> {
	const day = await intradayDay(symbol, known);
	return { bars: day.bars.filter((b) => b.session === undefined), closeMinute: day.closeMinute };
}

/**
 * The same day's pre-market and after-hours bars, each marked with its session.
 * Empty, not an error, for a name nothing traded outside hours.
 */
export async function intradayExtended(symbol: string): Promise<Bar[]> {
	return (await intradayDay(symbol)).bars.filter((b) => b.session !== undefined);
}

/* ---- Extended hours ----------------------------------------------------- */

/**
 * The pre- or post-market print.
 *
 * `extended-trading?markettype=pre|post` is the feed behind Nasdaq's own
 * after-hours panel. It is the only free source found for a figure the quote
 * header was previously *inventing* — the old code rendered 12% of the day's
 * move and labelled it "after hours", which is a number with no referent.
 *
 * The awkward part is that the payload is written for a table rather than a
 * caller: the price, change and percent arrive as one display string,
 * `"$313.25 +0.84 (+0.27%)"`, so it has to be parsed back apart. There is no
 * structured form of it anywhere in the response.
 *
 * **Only the price is taken from that string.** Its change and percent are
 * measured from the close *before* the session that just ended (RIVN read
 * +3.41% beside "Market Close: $11.43" when the print was +0.17% from that
 * day's own close). `change` and `pct` are recomputed from the last regular
 * close on the quote page (`SessionClose`, the fact's authoritative reader) by
 * `domain/extendedBasis`, and are absent when that close is missing or is not
 * dated for this print's session. The quote read that supplies it is cached on
 * its own; if it throws, the price still answers, without a move, and is held
 * seconds rather than a minute.
 *
 * **The print is about fifteen minutes behind, and its time says so.** With
 * `time=0` the same request also answers the session's last hundred trades,
 * and the first is the consolidated last trade — stamped 16:30 when read at
 * 16:45 ET on 5 November 2026, for ten names of ten. `tradedAt` is that
 * trade's time (`domain/extendedBasis` `tableTradeTime`), shown on the
 * reader's clock beside the print. The same delay is why the row answers
 * `consolidated: null` for roughly the first quarter-hour after 16:00 even as
 * its volume climbs: the delayed table holds no post-market trade yet — or,
 * as RIVN's did at 16:02 on 9 November 2026, answers the regular session's
 * last trade (14:53) as its print. This read does not judge either:
 * `server/market.ts` weighs it against the chart read's newest extended point
 * (`extendedLast`), about a minute behind, keeps whichever is newer inside the
 * session, and drops one timed outside it (`domain/extendedPrint`; owner,
 * 9 November 2026). The quote page's `primaryData` is *not* a
 * substitute, though it reads "After-Hours": checked against the table the
 * same minute, it held each name's regular close or a print within cents of
 * it (TSLA $344.125, the close, beside after-hours trades at $342.12) under a
 * `lastTradeTimestamp` that is simply the current minute.
 *
 * Which session to ask for is decided from the Eastern clock rather than by
 * asking for both, because both is two requests to have one of them come back
 * empty by definition.
 */

/**
 * `night` is the Night Session, 21:00–04:00 ET. This read answers it from the
 * evening's `post` table, which is the print until the night's first trade;
 * `server/market.ts` `extendedHours` replaces it with the night's own print
 * (`design/overnight-session.md`, Part B) or answers it as `post`.
 */
export type Session = 'pre' | 'post' | 'night' | 'closed';

export interface Extended {
	symbol: string;
	session: Session;
	px?: number;
	change?: number;
	pct?: number;
	volume?: number;
	/**
	 * When the print traded, epoch ms, from the trades table. Absent when it
	 * cannot be dated. Not checked against the session's hours here: a trade
	 * from before the close can still be the table's first row right after it,
	 * and `server/market.ts` drops it (`domain/extendedPrint`).
	 */
	tradedAt?: number;
	/** The regular close the move is measured from. Server-side: not on the wire. */
	close?: { date: string; px: number };
	at: number;
	/** How long a read is held, ms: `EXTENDED_TTL_MS`, or the retry's seconds. */
	refreshMs?: number;
}

const EXTENDED_TTL_MS = 60_000;
const EXTENDED_RETRY_MS = 5_000;

interface ExtendedBody {
	infoTable?: {
		rows?: { consolidated?: string; volume?: string }[] | null;
	} | null;
	/** With `time=0`: the session's last hundred trades, newest first, ET wall clock. */
	tradeDetailTable?: {
		rows?: { time?: string; price?: string; shareVolume?: string }[] | null;
	} | null;
}

/** Minutes past midnight, Eastern. The only clock a US session is defined in. */
function easternMinutes(now = new Date()): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/New_York',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).formatToParts(now);

	const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
	const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
	// `en-US` renders midnight as 24 in some runtimes.
	return (hour % 24) * 60 + minute;
}

/**
 * Which extended session is currently meaningful.
 *
 * Pre-market runs 04:00–09:30 ET and post-market 16:00–20:00. Between 09:30 and
 * 16:00 the regular session is the price and there is no extended print worth
 * showing. In the 20:00–21:00 pause the evening's post-market print is still
 * the last thing that traded, so it stays on screen rather than blanking. From
 * 21:00 to 04:00 it is the Night Session (`night`). Nasdaq has no night table,
 * so this read answers that evening's `post` table under the night's name;
 * `server/market.ts` `extendedHours` then looks for the night's own print on
 * the quote page and the chart read, and keeps this one until there is one
 * (`design/overnight-session.md`, B1–B2). By the clock, with no weekday rule:
 * whether a night trades is the market calendar's to say, and that caller
 * asks it.
 */
export function currentSession(now = new Date()): Session {
	const m = easternMinutes(now);
	if (m >= 4 * 60 && m < 9 * 60 + 30) return 'pre';
	if (m >= 21 * 60 || m < 4 * 60) return 'night';
	if (m >= 16 * 60) return 'post';
	return 'closed';
}

/**
 * The extended-trading page's print: the consolidated cell's price, else the
 * trades table's first row's.
 *
 * From 20:00 Nasdaq empties the cell while the trades table still starts with
 * the session's last trade (10 December 2026, 20:30 and 21:40 ET: AAPL's row
 * empty, its first trade 19:59:56 at $341.20; NVDA, TSLA, RIVN, SPY and QQQ
 * the same). That row *is* the consolidated last trade — ten of ten names,
 * price for price, on 5 November 2026 — and carries its own time, so the
 * after-hours print stays on screen through the pause and the night.
 */
export function tablePrint(consolidated: string | null | undefined, firstTrade: string | null | undefined): number | undefined {
	const fromCell = consolidated ? positive(parseConsolidated(consolidated).px) : undefined;
	return fromCell ?? positive(money(firstTrade ?? undefined));
}

/** `"$313.25 +0.84 (+0.27%)"` -> the three numbers in it. */
function parseConsolidated(text: string): { px?: number; change?: number; pct?: number } {
	const full = /\$?\s*([\d,]+\.?\d*)\s*([+\-−][\d,]*\.?\d+)\s*\(\s*([+\-−][\d.]+)\s*%\s*\)/.exec(text);
	const minus = (s: string) => Number(s.replace(/−/g, '-').replace(/,/g, ''));

	if (full) {
		return { px: minus(full[1]), change: minus(full[2]), pct: minus(full[3]) };
	}

	// Some names report a price with no comparison — a first print of the
	// session. Worth returning on its own rather than discarding the whole row.
	const priceOnly = /\$?\s*([\d,]+\.?\d*)/.exec(text);
	return priceOnly ? { px: minus(priceOnly[1]) } : {};
}

/**
 * `basis` is the regular close the print is measured from, when the caller
 * has a better one than the quote page's (`server/market.ts` passes the
 * headline's own, so the two cannot disagree). Absent, the quote page's.
 */
export async function extendedHours(
	symbol: string,
	basis?: () => Promise<{ date: string; px: number } | undefined>
): Promise<Extended | null> {
	const klass = await assetClass(symbol);
	if (!klass) return null;

	const session = currentSession();
	if (session === 'closed') {
		return { symbol, session, at: Date.now() };
	}
	// The table read: the Night Session's is the evening's `post` table, read
	// and measured as after hours (`currentSession`). Nasdaq has no night table.
	const table = session === 'night' ? 'post' : session;

	// `retry` marks a print whose basis read *failed*, so it is held for seconds
	// rather than a minute: a failure is not cached as an absence.
	const held = await cached(
		`nasdaq:extended:${symbol}:${session}`,
		{ ttl: (h) => (h.retry ? EXTENDED_RETRY_MS : EXTENDED_TTL_MS) },
		async () => {
			const d = await get<ExtendedBody>(
				`/quote/${encodeURIComponent(symbol)}/extended-trading` +
					`?assetclass=${klass}&markettype=${table}&time=0`,
				'extended-trading'
			);

			// The close is read even when the table has no print: the caller may
			// still show the chart read's newer point, measured from this close.
			let close: { date: string; px: number } | undefined;
			let retry = false;
			try {
				close = basis ? await basis() : (await quote(symbol))?.lastClose;
			} catch {
				retry = true;
			}
			const now = new Date();
			const refreshMs = retry ? EXTENDED_RETRY_MS : EXTENDED_TTL_MS;

			const row = d?.infoTable?.rows?.[0];
			const last = d?.tradeDetailTable?.rows?.[0];
			// Only the price is taken from the consolidated string. Its change and
			// percent run from the close *before* the one that just ended — see
			// `domain/extendedBasis`. From 20:00 the cell is empty while the trades
			// table still starts with the session's last trade, which is the print
			// (`tablePrint`); the trade's own time then dates it as before.
			const px = tablePrint(row?.consolidated, last?.price);
			// No row is the normal state for a name that hasn't traded outside hours,
			// and a null price the first quarter-hour of the delayed table. Both are
			// an absence, not a failure: a session with no price.
			if (px === undefined) {
				return { print: { symbol, session, close, at: now.getTime(), refreshMs } satisfies Extended, retry };
			}

			return {
				print: {
					symbol,
					session,
					px,
					...extendedMove(table, px, close, now),
					volume: money(row?.volume),
					tradedAt: tableTradeTime(
						table,
						last && { time: last.time, price: money(last.price) },
						px,
						close?.date,
						now
					),
					close,
					at: now.getTime(),
					refreshMs
				} satisfies Extended,
				retry
			};
		}
	);
	return held.print;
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
	/** As the roster writes it; absent where it is blank, which it is for many SPACs. */
	country?: string;
	volume?: number;
	/** The session `px` and `pct` were measured in — see `parseWatchlist`. */
	session?: TapeSession;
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
		country?: string;
		volume?: string;
	}[];
}

/**
 * One row of the screener feed as it arrives, before anything is dropped.
 *
 * `close` and `pct` are the close and move of the session the feed was
 * published for — see `screenerSession()` for which one that is. `sector`,
 * `industry` and `marketCap` are absent where the feed left them blank, which
 * it does for Berkshire's sector and Brown-Forman's cap.
 */
export interface ScreenerRow {
	/** As the feed writes it: `BRK/B`. */
	symbol: string;
	name: string;
	close: number;
	pct?: number;
	marketCap?: number;
	sector?: string;
	industry?: string;
	country?: string;
	volume?: number;
}

/**
 * Every US listing in one request, ~7,000 rows — the feed under the screener,
 * and the industry labels and company caps on the map.
 *
 * **Its prices are a session behind the quote page's, and nothing should draw
 * them as current.** The feed is an end-of-day batch Nasdaq publishes some
 * hours after the close, and says so: read at 23:28 ET on Monday 19 October it
 * answered `asof: "Last price as of Oct 16, 2026"` — Friday's close and move. A
 * day-old cap sizes a tile correctly; a day-old move colours it wrongly. So
 * the screener reprices its rows from `quotes()` (see `priced` in
 * `../tape.ts`), and the price store uses `close` only as the far end of a
 * session it has dated — see `domain/lastSession.ts` and `dating` in
 * `../prices.ts`. The map reads its industries and company caps here, and its
 * moves from the store.
 *
 * `download=true` is what adds `sector`, `industry` and `volume`, and what
 * drops the `asof` line; `screenerSession()` reads that separately.
 */
export async function screenerRows(): Promise<ScreenerRow[]> {
	return cached(
		'nasdaq:screener',
		{ ttl: UNIVERSE_TTL_MS, staleWhileRevalidate: UNIVERSE_SWR_MS },
		async () => {
			const d = await upstream<Envelope<ScreenerBody>>(
				`${BASE}/screener/stocks?tableonly=false&limit=25000&offset=0&download=true`,
				{ source: 'nasdaq/screener', timeoutMs: 30_000 }
			);

			const out: ScreenerRow[] = [];
			for (const r of d?.data?.rows ?? []) {
				const symbol = (r.symbol ?? '').trim().toUpperCase();
				const close = positive(r.lastsale);
				if (!symbol || close === undefined) continue;

				out.push({
					symbol,
					name: (r.name ?? '').replace(/\s+Common Stock\s*$/i, '').trim(),
					close,
					pct: money(r.pctchange),
					marketCap: positive(r.marketCap),
					sector: r.sector?.trim() || undefined,
					industry: r.industry?.trim() || undefined,
					country: r.country?.trim() || undefined,
					volume: positive(r.volume)
				});
			}
			return out;
		}
	);
}

const screenerIndexes = new WeakMap<ScreenerRow[], Map<string, ScreenerRow>>();

/**
 * One listing's row of the screener feed, by the feed's spelling (`BRK/B`).
 *
 * The terminal header's industry tag reads it, so the header and the map —
 * which labels its tiles from this same feed — name a company with one
 * string. The quote page's summary carries an industry too, but it is a
 * separate table and the two disagree in punctuation: 500 of the largest
 * listings read on 5 November 2026 differed on ten, all "Computer Software:
 * Programming, Data Processing" here written without its comma. The index is
 * built once per cached copy of the feed.
 */
export async function screenerRow(symbol: string): Promise<ScreenerRow | undefined> {
	return indexOf(await screenerRows()).get(symbol);
}

function indexOf(rows: ScreenerRow[]): Map<string, ScreenerRow> {
	let index = screenerIndexes.get(rows);
	if (!index) {
		index = new Map(rows.map((r) => [r.symbol, r]));
		screenerIndexes.set(rows, index);
	}
	return index;
}

/**
 * A listing's company name, by the app's spelling (`BRK.B`), from the copy of
 * the screener feed this process already holds — or `undefined`. Never reads
 * the feed and never waits: the page shell's unfurl tags (`hooks.server.ts`,
 * `domain/pageHead.ts`) take the name where it is held and the symbol alone
 * where it is not. The price store reads the roster from this feed at start
 * and on its schedule, so in production it is held. A fund is not in it.
 */
export function heldName(symbol: string): string | undefined {
	const rows = held<ScreenerRow[]>('nasdaq:screener');
	return (rows && indexOf(rows).get(symbol.replace('.', '/'))?.name) || undefined;
}

/** Which session the screener feed was published for, and one row to check it by. */
export interface ScreenerSession {
	/** `YYYY-MM-DD`, from `asof: "Last price as of Oct 19, 2026"`. */
	date: string;
	/** The feed's largest row, as this read saw it. */
	symbol: string;
	close: number;
}

interface ScreenerTableBody {
	asof?: string;
	table?: { rows?: { symbol?: string; lastsale?: string }[] | null } | null;
}

/**
 * The screener feed's `asof` date, read from a one-row page of the same feed.
 *
 * `download=true` — the only form that carries sectors and industries — omits
 * the date, and the form that carries it omits those. Rather than read both
 * megabytes, this asks for one row of the dated form. That row comes back with
 * it, and it is what ties the date to the download: if the two reads disagree
 * on the row's close, they came from different publications and the date
 * describes neither with certainty (`domain/lastSession.ts` checks).
 */
export async function screenerSession(): Promise<ScreenerSession | null> {
	return cached('nasdaq:screener:asof', { ttl: UNIVERSE_TTL_MS }, async () => {
		const d = await get<ScreenerTableBody>('/screener/stocks?tableonly=true&limit=1&offset=0', 'screener');
		const row = d?.table?.rows?.[0];
		const date = nasdaqDate(d?.asof);
		const symbol = row?.symbol?.trim().toUpperCase();
		const close = positive(row?.lastsale);
		return date && symbol && close !== undefined ? { date, symbol, close } : null;
	});
}

/**
 * The screener's population: every common-equity listing with a sector and a
 * market cap, largest first.
 *
 * "Common equity" is decided from the name — see `domain/equity.ts` for why,
 * and for the thirty rows of the largest five hundred that were preferreds,
 * notes and ZONES with a parent company's cap. A row with no sector or no cap
 * is dropped too, because the screener can neither place nor rank it.
 */
export async function universe(): Promise<UniverseRow[]> {
	return (await screenerRows())
		.flatMap((r) =>
			r.sector && r.marketCap !== undefined && isCommonEquity(r.name)
				? [
						{
							symbol: r.symbol,
							name: r.name,
							px: r.close,
							pct: r.pct ?? 0,
							marketCap: r.marketCap,
							sector: r.sector,
							industry: r.industry ?? '',
							...(r.country ? { country: r.country } : {}),
							volume: r.volume
						}
					]
				: []
		)
		.sort((a, b) => b.marketCap - a.marketCap);
}

export type Exchange = 'NYSE' | 'Nasdaq' | 'NYSE American';

const EXCHANGES: [string, Exchange][] = [
	['nyse', 'NYSE'],
	['nasdaq', 'Nasdaq'],
	['amex', 'NYSE American']
];

/** Listings change exchange rarely; three reads of ~1.3 MB together, held six hours. */
const EXCHANGE_TTL_MS = 6 * 60 * 60_000;

/**
 * Which exchange each listing trades on, from the screener feed's own
 * per-exchange lists, since its download carries no exchange column.
 *
 * Three reads (measured 5 November 2026: NYSE 2,672 rows, Nasdaq 3,961, NYSE
 * American 291), settled apart: a list that fails leaves its names without an
 * exchange — absent, never guessed — and only all three failing throws.
 */
export async function exchanges(): Promise<Map<string, Exchange>> {
	return cached('nasdaq:screener:exchanges', { ttl: EXCHANGE_TTL_MS }, async () => {
		const settled = await Promise.allSettled(
			EXCHANGES.map(([param]) =>
				get<ScreenerTableBody>(
					`/screener/stocks?tableonly=true&limit=25000&offset=0&exchange=${param}`,
					'screener'
				)
			)
		);
		if (settled.every((r) => r.status === 'rejected')) {
			throw (settled[0] as PromiseRejectedResult).reason;
		}
		const out = new Map<string, Exchange>();
		settled.forEach((r, i) => {
			if (r.status !== 'fulfilled') return;
			for (const row of r.value?.table?.rows ?? []) {
				const symbol = row.symbol?.trim().toUpperCase();
				if (symbol) out.set(symbol, EXCHANGES[i][1]);
			}
		});
		return out;
	});
}

/* ---- Batch quotes ------------------------------------------------------- */

/**
 * The most symbols `/quote/watchlist` answers in one request. Past this it
 * does not refuse — it answers the first twenty and drops the rest without a
 * word — so the limit has to be ours.
 */
const BATCH_SIZE = 20;

export interface BatchQuote {
	/** As the caller spelled it, which for a share class is `BRK/B`. */
	symbol: string;
	px: number;
	/**
	 * The move in percent: over the day during the session and once it has
	 * closed, since the last close before the open and after it.
	 */
	pct: number;
	/**
	 * The net change in dollars as Nasdaq states it (`UNCH` is zero). Like
	 * `pct`, from the last close outside the session for a name traded since.
	 */
	change?: number;
	/** Absent outside the session, where Nasdaq's figure mixes two days. */
	volume?: number;
	session?: TapeSession;
	/**
	 * Outside the session, the close of the last completed regular session:
	 * the price itself for a name nothing has traded in since, and the price
	 * less its change for one that has. Absent during the session.
	 */
	lastClose?: number;
	/**
	 * Outside the session, for a name nothing has traded in since the close
	 * only: that session's move, as Nasdaq states it. Where something has
	 * traded since, the row no longer carries it.
	 */
	closeMove?: number;
	/** `YYYY-MM-DD` of the session `lastClose` closed, where the row's stamp says (`closeDateOf`). */
	closeDate?: string;
	/**
	 * The close of the session before `closeDate`, as the row states it
	 * (`previousClosePrice`). Only on a row whose close is dated; checked
	 * against one quote page before any move is drawn from it
	 * (`domain/priceStore.ts` `previousClosesConfirmed`).
	 */
	prevClose?: number;
	/**
	 * Epoch ms of the row's last trade time (`stampInstant(lastTradeTimestamp)`).
	 * Populated for dated extended-session (`pre`, `post`, `night`) rows and
	 * omitted for date-only closes and regular-session rows.
	 */
	tradedAt?: number;
}

export interface WatchlistRow {
	symbol?: string;
	lastSalePrice?: string;
	netChange?: string;
	/** "Pre Market", "Market Closed", "PRE_MID_GT" — this endpoint's words. */
	marketStatus?: string;
	/** `"Oct 20, 2026 6:09 AM ET"` once it has traded this session, `"Oct 20, 2026"` before. */
	lastTradeTimestamp?: string;
	percentageChange?: string;
	volume?: string;
	/** `344.17`: the regular close the row's own session is measured from. */
	previousClosePrice?: number | string;
}

/**
 * Current prices for many stocks, twenty to a request.
 *
 * The feed behind nasdaq.com's own watchlist, and the reason `universe()` can
 * be drawn at all: it answers the session the quote page answers, where the
 * screener feed answers the one before it. Five hundred names is twenty-five
 * requests, sent together; measured, they land in about three seconds.
 *
 * Stocks only, because every caller is pricing screener rows and the screener
 * is `/screener/stocks`. Batches are cached separately and keyed by their
 * members, so two callers asking for a prefix of the same ranking read the
 * same batches for all but the shorter one's last, partial one. The map no
 * longer calls this: it reads the price store (`../prices.ts`).
 *
 * A symbol Nasdaq does not recognise is dropped from its batch rather than
 * failing it, and a batch that fails costs only its own twenty — including one
 * that answers but prices none of them, which is a fault reported as a success
 * (`watchlistAnswer`). Only when every
 * batch fails does this throw, because that is the feed being down rather than
 * a few names without a quote.
 */
export async function quotes(symbols: string[]): Promise<Map<string, BatchQuote>> {
	const batches: string[][] = [];
	for (let i = 0; i < symbols.length; i += BATCH_SIZE) {
		batches.push(symbols.slice(i, i + BATCH_SIZE));
	}

	const settled = await Promise.allSettled(batches.map(batchQuotes));
	const out = new Map<string, BatchQuote>();
	for (const result of settled) {
		if (result.status === 'fulfilled') for (const q of result.value) out.set(q.symbol, q);
	}

	const failure = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
	if (failure && !out.size) throw failure.reason;
	return out;
}

function batchQuotes(symbols: string[]): Promise<BatchQuote[]> {
	return cached(
		`nasdaq:batch:${symbols.join(',')}`,
		{
			ttl: (rows) =>
				rows.length && rows.every((r) => r.session === 'closed') ? CLOSED_TTL_MS : BATCH_TTL_MS,
			staleWhileRevalidate: BATCH_SWR_MS
		},
		() => quoteBatch(symbols.map((symbol) => ({ symbol, klass: 'stocks' as const })))
	);
}

/**
 * One batch of up to twenty, read now: no cache, through the gate like every
 * Nasdaq read. Each symbol carries its asset class, because the endpoint
 * answers `spy|stocks` with "Symbol not exists" and takes `spy|etf` beside
 * `aapl|stocks` in one request.
 *
 * `quotes()` caches what this answers; the price store (`server/prices.ts`)
 * calls it directly, since its sweep *is* the cadence and a minute-old cached
 * batch would make a twenty-second tier a sixty-second one.
 */
export async function quoteBatch(asked: readonly { symbol: string; klass: AssetClass }[]): Promise<BatchQuote[]> {
	if (asked.length > BATCH_SIZE) throw new RangeError(`at most ${BATCH_SIZE} symbols a batch`);
	const symbols = asked.map((a) => a.symbol);
	const query = asked
		.map((a) => `symbol=${encodeURIComponent(`${a.symbol.toLowerCase()}|${a.klass}`)}`)
		.join('&');
	const url = `${BASE}/quote/watchlist?${query}`;

	// One more try on an empty answer — see `watchlistAnswer`. `upstream`
	// already retries a 5xx, but this failure arrives as a 200.
	try {
		return watchlistAnswer(symbols, await upstream<Envelope<WatchlistRow[]>>(url, WATCHLIST));
	} catch (e) {
		if (!(e instanceof UpstreamError) || e.status !== EMPTY_BATCH) throw e;
		return watchlistAnswer(symbols, await upstream<Envelope<WatchlistRow[]>>(url, WATCHLIST));
	}
}

const WATCHLIST = { source: 'nasdaq/watchlist' };

/** The status an empty batch fails with: the feed's fault, not a missing name. */
const EMPTY_BATCH = 502;

/**
 * A watchlist answer as quotes — or a failure, if it priced none of them.
 *
 * Nasdaq reports a vendor fault on this endpoint as a *success*: HTTP 200,
 * `data: null`, and `bCodeMessage: "Error while calling vendor"`. Measured on
 * 20 October, about one batch in a hundred. Read as an empty list, that answer
 * was cached as the batch's prices — a minute fresh, then five more served
 * stale — and its twenty names fell out of the screener and the map with
 * nothing on screen to say so.
 *
 * So an answer that prices none of what was asked is thrown, in Nasdaq's own
 * words. Thrown, the cache keeps the batch's last good prices and serves those
 * instead, and a batch with no last good answer costs its own twenty rather
 * than being remembered as having none. A batch pricing *some* of its names is
 * an ordinary answer: one listing without a quote is a fact about that listing.
 */
export function watchlistAnswer(asked: string[], body: Envelope<WatchlistRow[]> | null): BatchQuote[] {
	const quotes = parseWatchlist(asked, body?.data ?? []);
	if (quotes.length || !asked.length) return quotes;

	const said = body?.status?.bCodeMessage?.map((m) => m.errorMessage).find(Boolean);
	throw new UpstreamError(
		'nasdaq/watchlist',
		EMPTY_BATCH,
		said ? `Nasdaq: ${said}` : `Nasdaq priced none of ${asked.length} names`
	);
}

/**
 * Joins a `/quote/watchlist` answer back to the symbols that were asked for.
 *
 * Not a lookup on the answer's own `symbol`: the endpoint takes the
 * screener's `BRK/B` and answers `BRK.B` — but takes `BF/B` and answers
 * `BF/B` — so both sides are read with the dot before they are compared.
 * Keyed as it answered, Brown-Forman was never priced at all. A row with no
 * price or no move is skipped rather than given a zero, which would paint a
 * flat tile for a name we simply did not hear about.
 *
 * The one zero it does read is the one Nasdaq states: a name trading exactly at
 * the previous close arrives as `netChange: "UNCH"` with the percentage left
 * blank. Two of the largest five hundred did on 19 October.
 *
 * ## Outside the session, one answer holds two kinds of move
 *
 * Before the open and after the close this endpoint follows the extended
 * session, and what a row's move means depends on whether the name has traded
 * in it. Checked against another feed's closes at 06:09 ET on 20 October, twenty names
 * of twenty:
 *
 * - **Traded since the close** (a time in `lastTradeTimestamp`): the move is
 *   from the last close. GEV at $894.92 read −1.49%, from Monday's $908.44.
 * - **Not yet** (a date alone): the price *is* the last close, and the move is
 *   that whole session's. AEE at $104.01, Monday's close, read −1.95%, which is
 *   Monday against Friday.
 *
 * About one name in ten was the second kind, so a map drawn from the answer as
 * it stands put Monday's moves beside Tuesday's pre-market ones, unlabelled.
 * Since the close, a name nothing has traded in has moved nothing, so that is
 * what it reads here: flat, which is the truth of a price that is still the
 * close. And volume is dropped outside the session altogether — Nasdaq answered
 * NVDA's 668,175 pre-market shares and AAPL's 34.5 million from Monday in the
 * same reply, and a column mixing two days is worse than an empty one.

 *
 * The same two kinds say where the last close was, which the market map needs
 * and the screener does not: `lastClose` is the price for the first kind and
 * the price less its change for the second. Checked at 17:57 ET on 20 October
 * against the quote page's own "Closed at" block, ten names of ten: AAPL at
 * $338.75, −$0.75, closed at $339.50. A row whose close its stamp dates also
 * keeps `previousClosePrice` as `prevClose`, the close before it: AAPL's
 * $344.17 at 16:38 ET on 6 November, the official close of the 5th.
 */
export function parseWatchlist(asked: string[], rows: WatchlistRow[]): BatchQuote[] {
	const key = (s: string) => s.trim().toUpperCase().replace('/', '.');
	const spelled = new Map(asked.map((s) => [key(s), s]));
	const out: BatchQuote[] = [];

	for (const r of rows) {
		const symbol = spelled.get(key(r.symbol ?? ''));
		const px = positive(r.lastSalePrice);
		const session = sessionOf(r.marketStatus);
		const extended = isExtended(session);
		const tradedSince = /\d:\d\d\s*[AP]M/i.test(r.lastTradeTimestamp ?? '');
		const unchanged = /^unch$/i.test(r.netChange?.trim() ?? '');
		const change = money(r.netChange) ?? (unchanged ? 0 : undefined);
		// A move of a few cents on a large price arrives with the percentage
		// left blank (CPAY, +0.02 at $408.36). The change is stated, so the
		// percentage is that change over the price it was measured from.
		const fromChange =
			change !== undefined && px !== undefined && px - change > 0
				? (change / (px - change)) * 100
				: undefined;
		const stated = money(r.percentageChange) ?? (unchanged ? 0 : fromChange);
		const pct = extended && !tradedSince ? 0 : stated;
		if (!symbol || px === undefined || pct === undefined) continue;

		const outside = session !== undefined && session !== 'regular';
		// A night row holds the last close only where its last trade is a
		// night trade; otherwise its change runs from the close before (`nightTrade`).
		const lastClose = !outside
			? undefined
			: session === 'night'
				? nightTrade(r.lastTradeTimestamp) && change !== undefined
					? px - change
					: undefined
				: tradedSince
					? change === undefined
						? undefined
						: px - change
					: px;
		const closeDate = outside ? closeDateOf(r.lastTradeTimestamp, session) : undefined;
		const prevClose = closeDate ? positive(r.previousClosePrice) : undefined;
		const tradedAt = extended ? stampInstant(r.lastTradeTimestamp) : undefined;
		out.push({
			symbol,
			px,
			pct,
			change,
			volume: extended ? undefined : positive(r.volume),
			session,
			lastClose: lastClose !== undefined && lastClose > 0 ? lastClose : undefined,
			closeMove: outside && session !== 'night' && !tradedSince ? stated : undefined,
			...(closeDate ? { closeDate } : {}),
			...(prevClose !== undefined ? { prevClose } : {}),
			...(tradedAt !== undefined ? { tradedAt } : {})
		});
	}

	return out;
}

/* ---- News --------------------------------------------------------------- */

export interface NewsArticle {
	id: string;
	title: string;
	/** Absent when the item names no publisher. */
	source?: string;
	/** Absent when the item carries no parseable date. */
	at?: number;
	url: string;
	summary: string;
	related: string[];
	category: string;
}

const RSS = 'https://www.nasdaq.com/feed/rssoutbound';

/**
 * The named entities these feeds actually carry.
 *
 * Publishers push curly quotes and dashes through the wire as named entities
 * constantly, so this is deliberately wider than the five XML defines — an
 * undecoded `&rsquo;` in a headline is just as visible as an undecoded `&quot;`.
 */
const ENTITIES: Record<string, string> = {
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	amp: '&',
	nbsp: ' ',
	lsquo: '‘',
	rsquo: '’',
	ldquo: '“',
	rdquo: '”',
	ndash: '–',
	mdash: '—',
	hellip: '…',
	trade: '™',
	reg: '®',
	copy: '©'
};

/** One decode pass: every named and numeric entity, resolved together. */
function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, body: string) => {
		if (body[0] === '#') {
			const code =
				body[1] === 'x' || body[1] === 'X'
					? Number.parseInt(body.slice(2), 16)
					: Number.parseInt(body.slice(1), 10);
			// Anything out of range is left as written rather than turned into a
			// replacement character — the literal text is the better guess.
			return Number.isInteger(code) && code > 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: whole;
		}
		return ENTITIES[body.toLowerCase()] ?? whole;
	});
}

/**
 * Strips CDATA and HTML, and decodes entities — including doubly-encoded ones.
 *
 * ## Why this decodes twice
 *
 * Nasdaq escapes these titles **twice**: the feed literally carries
 * `They are &amp;quot;Playing With Fire.&amp;quot;`. The previous version
 * decoded in one pass with `&amp;` resolved last, which is the one order that
 * cannot fix that — `&amp;quot;` does not contain the substring `&quot;`, so the
 * quote rule missed it, and the `&amp;` rule then *produced* a `&quot;` that
 * nothing ran over again. Readers saw `&quot;` in the headline.
 *
 * So entities are resolved by one map-based pass that handles named and numeric
 * forms together, run until the text stops changing. Two passes is the real
 * ceiling; the third is what proves it settled.
 *
 * The tradeoff is deliberate: text that genuinely means to display the
 * characters `&quot;` comes out as `"`. In a news headline that is not a thing
 * that happens, and the double-encoding demonstrably is.
 *
 * Tags are stripped *after* decoding, so the escaped markup that shows up in
 * `<description>` — `&lt;p&gt;` and friends — is removed rather than printed.
 */
function xmlText(raw: string): string {
	let text = raw.replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '');

	for (let pass = 0; pass < 3; pass++) {
		const decoded = decodeEntities(text);
		if (decoded === text) break;
		text = decoded;
	}

	return text
		.replace(/<[^>]+>/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function tag(item: string, name: string): string {
	const m = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
	return m ? xmlText(m[1]) : '';
}

/**
 * An item's description as a summary.
 *
 * The Motley Fool's items open with their article's "Key Points" heading, and
 * the feed has already flattened the markup, so it arrives fused to the first
 * sentence: "Key PointsApple continues to…". The heading is the page's, not the
 * summary's, so it goes.
 */
export function summaryOf(description: string): string {
	return description.replace(/^Key Points\s*/, '');
}

/** Newest first, with an undated item after every dated one. */
function newestFirst(a: NewsArticle, b: NewsArticle): number {
	if (a.at === undefined || b.at === undefined) {
		return (a.at === undefined ? 1 : 0) - (b.at === undefined ? 1 : 0);
	}
	return b.at - a.at;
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
				// `dc:creator` is the publisher — "The Motley Fool", "Zacks". An
				// item without one has no publisher we know of: it is not Nasdaq's
				// own reporting, and an undated item was not published "now".
				// Both stay absent rather than take a plausible stand-in.
				source: tag(item, 'dc:creator') || undefined,
				at: Number.isFinite(published) ? published : undefined,
				url: link,
				summary: summaryOf(tag(item, 'description')),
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

		return out.sort(newestFirst).slice(0, limit);
	});
}

/* ---- Next earnings date ------------------------------------------------ */

interface EarningsDateBody {
	reportText?: string | null;
	announcement?: string | null;
}

/** The next scheduled report, as Zacks words it through Nasdaq. */
export interface NextEarnings {
	/** `YYYY-MM-DD`. */
	date: string;
	/** `bmo` before open, `amc` after close, or empty when none is given. */
	hour: string;
	epsEstimate?: number;
	/** The fiscal quarter being reported, e.g. `Sep 2026`. */
	period?: string;
	/** Projected by Zacks from past report dates; absent when the date is confirmed. */
	estimated?: true;
}

/** The status a silent or unreadable answer fails with: the feed's fault, not the company's. */
const UNREADABLE_DATE = 502;

/**
 * One symbol's next report, or `null` when it has none announced.
 *
 * `/analyst/{sym}/earnings-date` is the page Nasdaq publishes the date on, and
 * it answers for one name in one read. It replaced a scan of the day-by-day
 * calendar (`/calendar/earnings?date=`) — the same Zacks record, field for
 * field, but ~67 reads to learn one name's date, a window that runs out about
 * seven weeks ahead, and no way to tell "not on any day we read" from "a day's
 * read failed". This endpoint says which it is: see `earningsDateAnswer`.
 *
 * Funds report nothing and are not asked — the endpoint answers them "Symbol
 * not exists.", which for a stock is a failure rather than an absence.
 */
export async function earningsDate(symbol: string): Promise<NextEarnings | null> {
	const klass = await assetClass(symbol);
	if (klass !== 'stocks') return null;

	return cached(`nasdaq:earnings-date:${symbol}`, { ttl: STATIC_TTL_MS }, async () =>
		earningsDateAnswer(
			// The envelope rather than `get`: when the page is silent, its status
			// message is the only account of why.
			await upstream<Envelope<EarningsDateBody>>(
				`${BASE}/analyst/${encodeURIComponent(symbol)}/earnings-date`,
				{ source: 'nasdaq/earnings-date' }
			)
		)
	);
}

/**
 * The parse behind `earningsDate`, pure so it can be tested against recorded
 * answers.
 *
 * The page is prose, not fields — `"…is expected* to report earnings on
 * 11/02/2026 after market close. The report will be for the fiscal Quarter
 * ending Sep 2026. … the consensus EPS forecast for the quarter is $2."` — with
 * the date repeated in `announcement` as `"…for AAPL: Nov 02, 2026"`. A date
 * Zacks has only projected from past reports reads "is estimated to report"
 * where a confirmed one reads "is expected* to report". The projection carries
 * no hour and no quarter, so those are absent rather than guessed, and it is
 * marked `estimated` so it is never drawn as though the company had set it.
 *
 * Three answers, kept apart:
 * - a date: the next report.
 * - `"…hasn't provided us with the upcoming earnings report date."`: `null`,
 *   the real "no date announced" of a company that has just reported.
 * - anything else — `data: null`, a status message, prose with no date in it —
 *   is thrown as a 502 in Nasdaq's words. An answer we cannot read is not an
 *   answer that there is no date.
 */
export function earningsDateAnswer(body: Envelope<EarningsDateBody> | null): NextEarnings | null {
	const text = body?.data?.reportText?.replace(/\s+/g, ' ').trim() ?? '';
	const announced = body?.data?.announcement?.match(/:\s*([A-Z][a-z]{2} \d{1,2}, \d{4})\s*$/)?.[1];
	const date =
		isoDate(announced) ?? isoDate(text.match(/report earnings on (\d{1,2}\/\d{1,2}\/\d{4})/)?.[1]);

	if (date) {
		return {
			date,
			hour: /after market close/i.test(text) ? 'amc' : /before market open/i.test(text) ? 'bmo' : '',
			epsEstimate: money(text.match(/EPS forecast for the quarter is (\S+?)\.?(?:\s|$)/)?.[1]),
			period: text.match(/fiscal Quarter ending ([A-Z][a-z]{2} \d{4})/)?.[1],
			estimated: /is estimated to report/i.test(text) || undefined
		};
	}

	if (/hasn't provided us with the upcoming earnings report date/i.test(text)) return null;

	const said = body?.status?.bCodeMessage?.map((m) => m.errorMessage).find(Boolean);
	throw new UpstreamError(
		'nasdaq/earnings-date',
		UNREADABLE_DATE,
		said ? `Nasdaq: ${said}` : text ? `Nasdaq: ${text}` : 'Nasdaq sent no earnings date'
	);
}

/* ---- Reported earnings history ------------------------------------------ */

interface SurpriseBody {
	earningsSurpriseTable?: {
		rows?: {
			fiscalQtrEnd?: string;
			dateReported?: string;
			eps?: number | string;
			consensusForecast?: number | string;
		}[];
	};
}

interface FinancialsBody {
	incomeStatementTable?: {
		headers?: Record<string, string>;
		rows?: ({ value1?: string } & Record<string, string | undefined>)[];
	};
}

/** One quarter that has already been reported. */
export interface ReportedQuarter {
	/** Fiscal quarter end, worded as Nasdaq words it — e.g. `Jul 2026`. */
	fiscalQuarterEnd: string;
	/** The session the print landed on, `YYYY-MM-DD`. */
	reported: string;
	epsEstimate?: number;
	epsActual?: number;
	/** Total revenue for the quarter, in whole units of the listing's currency. */
	revenueActual?: number;
}

const MONTH_KEYS = [
	'jan',
	'feb',
	'mar',
	'apr',
	'may',
	'jun',
	'jul',
	'aug',
	'sep',
	'oct',
	'nov',
	'dec'
];

/**
 * `Jul 2026`, `Jul/2026`, `7/31/2026` and `2026-07-31` all become `2026-07`.
 *
 * The two endpoints below word the same fiscal quarter differently — the
 * surprise table names the month, the income statement gives the closing date —
 * so the join between them has to be on the month itself. The day is dropped
 * deliberately: a quarter closing `6/27/2026` and one labelled `Jun 2026` are
 * the same quarter, and Apple's fiscal calendar never lands on a month end.
 */
function fiscalKey(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const text = value.trim();

	const named = text.match(/^([A-Za-z]{3})[a-z]*[\s/-]+(\d{4})$/);
	if (named) {
		const month = MONTH_KEYS.indexOf(named[1].toLowerCase());
		return month < 0 ? undefined : `${named[2]}-${String(month + 1).padStart(2, '0')}`;
	}

	const slashed = text.match(/^(\d{1,2})\/\d{1,2}\/(\d{4})$/);
	if (slashed) return `${slashed[2]}-${slashed[1].padStart(2, '0')}`;

	const dashed = text.match(/^(\d{4})-(\d{2})-\d{2}$/);
	if (dashed) return `${dashed[1]}-${dashed[2]}`;

	return undefined;
}

/** Nasdaq denominates the income statement in thousands. */
const THOUSANDS = 1000;

/** The status a silent surprise table fails with: the feed's fault, not the company's. */
const MISSING_SURPRISE = 502;

/** Which read a history's report dates came from. */
export type HistoryOrigin = 'surprise' | 'calendar';

/** The reported quarters, and what the read could not account for. */
export interface EarningsHistoryRead {
	/** Newest first. */
	quarters: ReportedQuarter[];
	origin: HistoryOrigin;
	/**
	 * Quarters the income statement shows as reported whose print the calendar
	 * search did not find — on no day it read, or on a day whose read failed.
	 * Worded like `fiscalQuarterEnd`. Empty when the history is whole.
	 */
	missing: string[];
}

/**
 * The quarters already reported, newest first.
 *
 * Two reads joined on the fiscal quarter. `earnings-surprise` carries the EPS
 * consensus, what was actually printed, and — the field nothing else here has —
 * the *date it was reported on*, which is what lets the client line a print up
 * against the daily bars and measure how the tape took it. `financials` carries
 * the revenue that was printed.
 *
 * **When the surprise table is silent, the day-by-day calendar stands in.**
 * Since 21 October 2026 the table answers "No record found." for every stock.
 * The earnings calendar still answers for past days with the same Zacks
 * record — consensus, actual, fiscal quarter — so the history is rebuilt from
 * it: see `calendarHistory`. The table wins whenever it answers, because it
 * names the report day outright where the calendar has to be searched for it;
 * both carry Zacks's figures through Nasdaq, so the fallback reports the same
 * fact from the same publisher, and `origin` on the result says which read the
 * dates came from.
 *
 * **Four quarters is the ceiling, and it is not a parameter.** Nasdaq answers
 * with four rows for every symbol tried, and `limit`, `range` and `assetclass`
 * change nothing. A year of history is what this upstream has, so a year is
 * what the panel may claim — see `ApiEarningsHistory` on why it says so on
 * screen rather than drawing eight slots and dashing half of them. The
 * calendar path keeps the same four.
 *
 * Three fields the design asks for are absent here because no keyless upstream
 * publishes them, and absent is what they stay:
 *
 * - **The revenue consensus.** Nasdaq's analyst endpoints forecast EPS only, so
 *   revenue has an actual and no estimate to beat. `/company/{sym}/revenue`
 *   looks like the missing half and is not: it answers with fiscal years 2003
 *   to 2005 regardless of symbol.
 * - **Guidance.** Nothing free carries it in any form.
 * - **The hour.** The calendar knows `bmo`/`amc` for *scheduled* reports, but
 *   answers `time-not-supplied` for every past date, so a reported quarter has
 *   no session half to report. Reusing the next report's hour would be
 *   inventing the field, so historical rows simply have none.
 *
 * Not cached as a whole: each read under it is, and the join is arithmetic.
 * That is what lets a calendar day read for one symbol serve every other, and
 * what keeps a history with a quarter missing behind a failed read from being
 * held for six hours as though it were the answer.
 */
export async function earningsHistory(symbol: string): Promise<EarningsHistoryRead> {
	// Asked alongside, not after: the calendar search seeds from it, and the
	// company record has usually read it already. Settled, so a failure only
	// costs the seed.
	const next = earningsDate(symbol).catch(() => null);

	const [surpriseRes, financialsRes] = await Promise.allSettled([
		// The envelope rather than `get`, because when this table is silent its
		// status message is the only account of why — see `reportedQuarters`.
		cached(`nasdaq:surprise:${symbol}`, { ttl: STATIC_TTL_MS }, () =>
			upstream<Envelope<SurpriseBody>>(
				`${BASE}/company/${encodeURIComponent(symbol)}/earnings-surprise`,
				{ source: 'nasdaq/surprise' }
			)
		),
		cached(`nasdaq:financials:${symbol}`, { ttl: STATIC_TTL_MS }, () =>
			get<FinancialsBody>(
				`/company/${encodeURIComponent(symbol)}/financials?frequency=2`,
				'financials'
			)
		)
	]);

	const statement =
		financialsRes.status === 'fulfilled'
			? (financialsRes.value?.incomeStatementTable ?? undefined)
			: undefined;

	const plan = historyPlan(
		surpriseRes.status === 'fulfilled' ? surpriseRes.value : surpriseRes.reason,
		statement
	);
	if ('quarters' in plan) {
		// A silent table and a failed statement leave nothing to tell a
		// company that has reported from one that never has, so that is the
		// statement's failure rather than an empty history.
		if (!plan.quarters.length && financialsRes.status === 'rejected') throw financialsRes.reason;
		return { quarters: plan.quarters, origin: 'surprise', missing: [] };
	}

	return calendarHistory(symbol, plan.statement, plan.cause, await next);
}

/** One quarter as the income statement records it. */
export interface StatementQuarter {
	/** The quarter-end date, `YYYY-MM-DD`. */
	end: string;
	/** Whole units of the listing's currency. */
	revenue?: number;
}

/**
 * The quarters on the income statement, newest first.
 *
 * The statement is a spreadsheet rather than a record: the headers carry the
 * quarter-end dates under `value2`…`value5` and every row carries its figures
 * under those same keys. So the two are zipped by key, not by position — a
 * statement that dropped a column would otherwise shift every revenue figure
 * onto the wrong quarter.
 */
export function statementQuarters(
	statement: FinancialsBody['incomeStatementTable'] | undefined
): StatementQuarter[] {
	const revenueRow = (statement?.rows ?? []).find((r) =>
		/^total revenue$/i.test(r.value1?.trim() ?? '')
	);

	const out: StatementQuarter[] = [];
	for (const [column, header] of Object.entries(statement?.headers ?? {})) {
		if (column === 'value1') continue;
		const end = isoDate(header);
		const amount = money(revenueRow?.[column]);
		if (end && amount !== undefined) out.push({ end, revenue: amount * THOUSANDS });
	}
	return out.sort((a, b) => b.end.localeCompare(a.end));
}

/**
 * The fallback decision, pure so it can be tested against recorded answers.
 *
 * - The surprise table has rows: they are the history (`reportedQuarters`).
 * - It is silent, or its read failed, about a company whose income statement
 *   shows reported quarters: the calendar is searched for them, and `cause` is
 *   what the tab is told if that search comes back with nothing.
 * - It is silent and there is no statement either: a fund, or a listing that
 *   has never reported — the ordinary empty answer.
 * - Its read failed and there is no statement to search from: the failure,
 *   with its status.
 */
export function historyPlan(
	/** The table's answer, or the error its read failed with. */
	surprise: unknown,
	statement: FinancialsBody['incomeStatementTable'] | undefined
):
	| { quarters: ReportedQuarter[] }
	| { statement: StatementQuarter[]; cause: UpstreamError } {
	const quarters = statementQuarters(statement);

	if (surprise instanceof Error) {
		if (!quarters.length) throw surprise;
		const cause =
			surprise instanceof UpstreamError
				? surprise
				: new UpstreamError('nasdaq/surprise', MISSING_SURPRISE, surprise.message);
		return { statement: quarters, cause };
	}

	try {
		return { quarters: reportedQuarters(surprise as Envelope<SurpriseBody> | null, statement) };
	} catch (e) {
		if (e instanceof UpstreamError && quarters.length) return { statement: quarters, cause: e };
		throw e;
	}
}

/**
 * The join behind `earningsHistory`, pure so it can be tested against recorded
 * answers — or a failure, when the surprise table is silent about a company
 * that has plainly reported.
 *
 * Nasdaq answers a missing table as a *success*: HTTP 200, `data: null` and
 * `bCodeMessage: "No record found."` — which is also its honest answer for a
 * fund that never reports. On 21 October 2026 it sent that answer for every
 * stock tried — Walmart, Apple, Microsoft, Nvidia, JPMorgan, Coca-Cola — and
 * its own earnings page renders the same call as an error. Read as an empty list, it told the tab
 * that Walmart had never reported a quarter.
 *
 * So the two are told apart by the other read. An income statement with
 * quarterly revenue in it is a company that has reported, and a surprise table
 * with nothing to say about it is the feed's fault — thrown, in Nasdaq's own
 * words. `historyPlan` turns that throw into a calendar search; if the search
 * finds nothing either, it is the error the tab draws. A fund has no quarterly
 * statement either (`"Our data provider is not providing us with Quarterly
 * data for SPY"`), and stays the ordinary empty answer.
 */
export function reportedQuarters(
	surprise: Envelope<SurpriseBody> | null,
	statement: FinancialsBody['incomeStatementTable'] | undefined
): ReportedQuarter[] {
	const revenue = new Map<string, number>();
	for (const q of statementQuarters(statement)) {
		const key = fiscalKey(q.end);
		if (key && q.revenue !== undefined) revenue.set(key, q.revenue);
	}

	const rows = surprise?.data?.earningsSurpriseTable?.rows ?? [];

	if (!rows.length && revenue.size) {
		const said = surprise?.status?.bCodeMessage?.map((m) => m.errorMessage).find(Boolean);
		throw new UpstreamError(
			'nasdaq/surprise',
			MISSING_SURPRISE,
			said
				? `Nasdaq: ${said}`
				: `Nasdaq has no surprise table for ${revenue.size} reported quarters`
		);
	}

	return rows
		.map((r): ReportedQuarter | undefined => {
			// The reported date is the whole point of this read, so a row
			// without one is dropped rather than carried with a gap where the
			// anchor should be.
			const reported = isoDate(r.dateReported);
			if (!reported) return undefined;

			const key = fiscalKey(r.fiscalQtrEnd);
			return {
				fiscalQuarterEnd: (r.fiscalQtrEnd ?? '').trim(),
				reported,
				epsEstimate: money(r.consensusForecast),
				epsActual: money(r.eps),
				revenueActual: key ? revenue.get(key) : undefined
			};
		})
		.filter((r): r is ReportedQuarter => r !== undefined)
		.sort((a, b) => b.reported.localeCompare(a.reported));
}

/* ---- Reported earnings, from the calendar -------------------------------- */

interface CalendarBody {
	rows?:
		| {
				symbol?: string;
				eps?: string;
				epsForecast?: string;
				fiscalQuarterEnding?: string;
		  }[]
		| null;
}

/** One company's line on one day of the earnings calendar. */
export interface CalendarPrint {
	symbol: string;
	/** The fiscal quarter, worded as the surprise table words it — `Jun 2026`. */
	period: string;
	epsEstimate?: number;
	epsActual?: number;
}

/** How many quarters the history holds — the surprise table's four. */
const HISTORY_QUARTERS = 4;

/**
 * Days read per wave of one quarter's search.
 *
 * The first quarter is searched from a seed — the next report's lag, or a
 * month — that can be a week out, so its wave is four days: a round trip is
 * two to three seconds and the whole search waits on it, and two quarters'
 * first waves fit the concurrency below at once. Once a quarter is
 * found its lag is known and the print is almost always within a session of
 * it — on the same weekday, within a week — so the rest read three days: that
 * weekday at the lag and a week either side (see `searchDays`).
 */
const SEED_WAVE = 4;
const SEARCH_WAVE = 3;

/**
 * The most calendar days one history may consider, cached or not.
 *
 * A name the calendar never lists would otherwise cost a full window per
 * quarter — five quarters of ~45 weekdays. Eighty is one full miss plus room
 * for every other quarter to be found near its lag; a quarter the budget does
 * not reach is reported missing, not searched for at any cost.
 */
const DAY_BUDGET = 80;

/**
 * Calendar reads in flight at once, across every history being built.
 *
 * A day takes Nasdaq two to three seconds to answer, so the search is paced
 * by round trips, not by bytes. Nine is the widest wave one history asks for —
 * three quarters of three days once the lag is known, or two first waves of
 * four — so a history is never queued behind itself, and several drawers
 * opening together still put no more than nine requests on a free endpoint.
 */
const CALENDAR_CONCURRENCY = 9;

/**
 * A past day's calendar is immutable — the prints on it have happened — so it
 * is held for a week and serves every symbol that reported that day. Today's
 * is still filling and is held for half an hour.
 */
const PAST_DAY_TTL_MS = 7 * 24 * 60 * 60_000;
const TODAY_TTL_MS = 30 * 60_000;

let calendarSlots = CALENDAR_CONCURRENCY;
const calendarQueue: (() => void)[] = [];

async function calendarSlot<T>(work: () => Promise<T>): Promise<T> {
	if (calendarSlots > 0) calendarSlots--;
	else await new Promise<void>((resolve) => calendarQueue.push(resolve));
	try {
		return await work();
	} finally {
		const next = calendarQueue.shift();
		if (next) next();
		else calendarSlots++;
	}
}

/** Today, Eastern — the calendar's own day. */
function easternToday(): string {
	return new Date(easternWall(Date.now())).toISOString().slice(0, 10);
}

/** Every company on one day of the earnings calendar. */
async function calendarDay(date: string, today: string): Promise<CalendarPrint[]> {
	return cached(
		`nasdaq:earnings-calendar:${date}`,
		{ ttl: date < today ? PAST_DAY_TTL_MS : TODAY_TTL_MS },
		() =>
			calendarSlot(async () =>
				calendarPrints(await get<CalendarBody>(`/calendar/earnings?date=${date}`, 'calendar'))
			)
	);
}

/**
 * Every company on one day of the earnings calendar, through the same cache
 * entry the histories read (`calendarDay`): a past day held a week, today's
 * half an hour. `GET /api/reports/[date]` answers it, for the X poster
 * (`scripts/post/`) to learn which large companies have reported lately.
 */
export function earningsCalendar(date: string): Promise<CalendarPrint[]> {
	return calendarDay(date, easternToday());
}

/**
 * One calendar day's rows, reduced to what the history reads.
 *
 * A day lists up to a few hundred companies; the market cap, name, surprise
 * and estimate count are dropped, so the cache holds only what the search and
 * the history read — and with past days held a week, a busy server can hold a
 * year's worth of them. `Jun/2026` is reworded `Jun 2026` so a history read from here
 * labels its quarters exactly as one read from the surprise table does.
 */
export function calendarPrints(body: CalendarBody | null): CalendarPrint[] {
	return (body?.rows ?? []).flatMap((r) => {
		const symbol = r.symbol?.trim().toUpperCase();
		const period = r.fiscalQuarterEnding?.trim().replace(/[/-]+/, ' ');
		if (!symbol || !period || !fiscalKey(period)) return [];
		return [{ symbol, period, epsEstimate: money(r.epsForecast), epsActual: money(r.eps) }];
	});
}

/**
 * The line on one day that is this company reporting this quarter, if any.
 *
 * Matched on the fiscal month with a month's tolerance (see `monthsApart`), so
 * a company that happens to be listed in the window for some other quarter is
 * not taken for this one.
 */
export function printFor(
	prints: CalendarPrint[],
	symbol: string,
	quarterEnd: string
): CalendarPrint | undefined {
	const key = fiscalKey(quarterEnd);
	return prints.find((p) => {
		if (p.symbol !== symbol) return false;
		const apart = monthsApart(fiscalKey(p.period), key);
		return apart !== undefined && apart <= 1;
	});
}

/** What one quarter's search came back with. */
type Search =
	| { found: { day: string; print: CalendarPrint }; failure?: undefined }
	| { found?: undefined; failure?: UpstreamError };

/**
 * Where to look next, shared by every quarter of one history's search.
 *
 * Starts at the seed; the first quarter found replaces it with its own lag and
 * weekday and shrinks the wave, and every sibling still searching picks that
 * up on its next wave rather than fanning out from a seed now known wrong.
 */
interface Hint {
	lag: number;
	weekday?: number;
	size: number;
	/** Called once, when the first quarter is found. */
	learned?: () => void;
}

/**
 * One quarter's report day: the calendar read in waves, most likely day first
 * by the shared hint, stopping at the first wave with a day that lists the
 * symbol for that quarter.
 *
 * Every read is awaited to its own end — there is no timer racing it. A day
 * whose read failed is not a day that listed nothing, so a quarter not found
 * past a failed day carries the failure, and the history reports the quarter
 * missing rather than short.
 */
async function searchQuarter(
	symbol: string,
	quarterEnd: string,
	today: string,
	hint: Hint,
	budget: { left: number }
): Promise<Search> {
	const tried = new Set<string>();
	let failure: UpstreamError | undefined;

	while (budget.left > 0) {
		const wave = searchDays(quarterEnd, today, hint.lag, hint.weekday)
			.filter((d) => !tried.has(d))
			.slice(0, Math.min(hint.size, budget.left));
		if (!wave.length) break;
		budget.left -= wave.length;
		for (const d of wave) tried.add(d);

		const reads = await Promise.allSettled(wave.map((d) => calendarDay(d, today)));
		for (let j = 0; j < wave.length; j++) {
			const read = reads[j];
			if (read.status === 'rejected') {
				failure ??=
					read.reason instanceof UpstreamError
						? read.reason
						: new UpstreamError('nasdaq/calendar', 502, 'nasdaq/calendar failed');
				continue;
			}
			const print = printFor(read.value, symbol, quarterEnd);
			// Today's calendar lists the day's reporters before they print; a
			// line with no actual yet is a scheduled report, not a reported one.
			if (print && (wave[j] < today || print.epsActual !== undefined)) {
				if (hint.weekday === undefined) {
					hint.lag = daysBetween(quarterEnd, wave[j]) ?? hint.lag;
					hint.weekday = new Date(`${wave[j]}T00:00:00Z`).getUTCDay();
					hint.size = SEARCH_WAVE;
					hint.learned?.();
				}
				return { found: { day: wave[j], print } };
			}
		}
	}

	return { failure };
}

/**
 * Which quarters to search, and the lag to start from — pure, so the use of
 * the next scheduled report can be tested.
 *
 * The statement's newest quarter may already have a successor that has
 * reported but not yet filed (see `nextQuarterEnd`), so that quarter is
 * searched too — unless the company's next scheduled report *is* that quarter,
 * in which case it has not reported it and there is nothing to find. The same
 * scheduled report seeds the lag, whichever quarter it is for: Apple reporting
 * September's quarter on 2 November says it reports about five weeks out, and
 * JPMorgan reporting December's on 14 January says two, which is where each
 * one's newest print is looked for first.
 */
export function searchPlan(
	statement: StatementQuarter[],
	next: NextEarnings | null | undefined,
	today: string
): { projected?: string; quarters: string[]; lag: number } {
	const quarters = statement.map((q) => q.end);
	const successor = quarters[0] ? nextQuarterEnd(quarters[0]) : undefined;
	if (!successor) return { quarters, lag: DEFAULT_LAG };

	// The quarter the next scheduled report is for: the successor if it has
	// not reported yet, otherwise the one after it.
	const lagTo = (end: string | undefined) => (end && next ? daysBetween(end, next.date) : undefined);
	const plausible = (days: number | undefined) =>
		days !== undefined && days >= SEARCH_FROM && days <= SEARCH_TO;
	const after = nextQuarterEnd(successor);
	const reportsFor = [successor, after].find((end) =>
		!next || !end
			? false
			: next.period
				? (monthsApart(fiscalKey(next.period), fiscalKey(end)) ?? 99) <= 1
				: plausible(lagTo(end)) && (end !== successor || next.date >= today)
	);

	const pending = reportsFor === successor;
	const seeded = lagTo(reportsFor);
	const lag = plausible(seeded) ? seeded! : DEFAULT_LAG;

	const started = (daysBetween(successor, today) ?? -1) >= SEARCH_FROM;
	return { projected: pending || !started ? undefined : successor, quarters, lag };
}

/**
 * The history rebuilt from the day-by-day calendar, for when the surprise
 * table is silent.
 *
 * Quarters are taken newest first. The newest is searched first (with the
 * unfiled successor, when there is one), from the lag `searchPlan` seeds; the
 * moment either is found, its lag and weekday predict the rest, which start
 * then and search from them — as does any sibling still searching. Cold, that is one or two waves for the
 * first quarter and one for the others; warm, every day is already cached
 * from whichever symbol read it first.
 *
 * Revenue joins on the fiscal quarter as it does for the surprise table. A
 * print the statement has no column for yet — the newest, between the release
 * and the 10-Q — has no revenue, and absent is what it carries.
 *
 * Nothing found at all, with no read failing, is the calendar agreeing with
 * the table's silence: the table's own failure is thrown. A failed read is
 * thrown in its own words. Some found and some not is a partial history and
 * says so in `missing`.
 */
async function calendarHistory(
	symbol: string,
	statement: StatementQuarter[],
	cause: UpstreamError,
	next: NextEarnings | null
): Promise<EarningsHistoryRead> {
	const today = easternToday();
	const plan = searchPlan(statement, next, today);
	const budget = { left: DAY_BUDGET };

	const revenue = new Map<string, number>();
	for (const q of statement) {
		const key = fiscalKey(q.end);
		if (key && q.revenue !== undefined) revenue.set(key, q.revenue);
	}

	const hint: Hint = { lag: plan.lag, size: SEED_WAVE };
	const learned = new Promise<void>((resolve) => (hint.learned = resolve));
	const search = (end: string) => searchQuarter(symbol, end, today, hint, budget);

	// The newest filed quarter, and the unfiled successor beside it, are
	// searched from the seed straight away…
	let successorFound = false;
	const successor = plan.projected
		? search(plan.projected).then((r) => ((successorFound = !!r.found), r))
		: undefined;
	const first = search(plan.quarters[0]);

	// …and the older ones the moment either has found the lag and weekday, or
	// once both have given up. Three of them while the successor is unfound,
	// which with the newest makes four; if the successor turns up later, the
	// oldest was read for nothing and is dropped below.
	await Promise.race([learned, Promise.all([successor, first])]);
	const filedEnds = plan.quarters.slice(0, successorFound ? HISTORY_QUARTERS - 1 : HISTORY_QUARTERS);
	const filed = await Promise.all([first, ...filedEnds.slice(1).map(search)]);
	const projected = await successor;

	const quarter = (end: string, { day, print }: { day: string; print: CalendarPrint }) => {
		// The statement's month, not the calendar's: the two may word a
		// 52/53-week quarter a month apart, and revenue is keyed on the first.
		const key = fiscalKey(end);
		return {
			fiscalQuarterEnd: print.period,
			reported: day,
			epsEstimate: print.epsEstimate,
			epsActual: print.epsActual,
			revenueActual: key ? revenue.get(key) : undefined
		} satisfies ReportedQuarter;
	};

	// The four newest slots. The successor is a guess that it has reported,
	// so it takes a slot only when found — not finding it is the ordinary
	// answer between quarters, not a gap in the history.
	const slots = [
		...(projected?.found ? [{ end: plan.projected!, result: projected }] : []),
		...filedEnds.map((end, i) => ({ end, result: filed[i] }))
	].slice(0, HISTORY_QUARTERS);

	const found = slots.flatMap((s) => (s.result.found ? [quarter(s.end, s.result.found)] : []));
	if (!found.length) {
		const failure = [projected, ...filed].find((r) => r?.failure)?.failure;
		throw failure ?? cause;
	}

	return {
		quarters: found.sort((a, b) => b.reported.localeCompare(a.reported)),
		origin: 'calendar',
		missing: slots.filter((s) => !s.result.found).map((s) => statementPeriod(s.end))
	};
}

/** `2026-03-28` → `Mar 2026`, the wording a quarter carries everywhere else. */
function statementPeriod(end: string): string {
	const key = fiscalKey(end) ?? '';
	const [year, month] = key.split('-');
	const name = MONTH_KEYS[Number(month) - 1];
	return name ? `${name[0].toUpperCase()}${name.slice(1)} ${year}` : end;
}

/* ---- The economic calendar ----------------------------------------------- */

/**
 * One scheduled release, in the feed's own words.
 *
 * `actual`, `consensus` and `previous` are strings and stay strings, which is
 * the one place this module deliberately does not coerce to a number. They are
 * published in mixed units — `0.2%`, `7.359M`, `-73.30B`, `203K`, `55.3` — and
 * the only lossless thing to do with a set like that is carry what was printed
 * and let it render. There is no arithmetic downstream that would need a float.
 */
export interface EconomicEvent {
	/** `YYYY-MM-DD`, the day it is released in New York — not the `date=` asked for. */
	date: string;
	/** `HH:MM` on New York's clock; the feed's own words when it gives no `HH:MM`, empty when nothing. */
	time: string;
	eventName: string;
	/** The reported figure, absent until the release lands. */
	actual?: string;
	/** The survey, absent for the many series nobody surveys. */
	consensus?: string;
	/** The prior reading. */
	previous?: string;
}

interface EconomicRow {
	gmt?: string;
	country?: string;
	eventName?: string;
	actual?: string;
	consensus?: string;
	previous?: string;
}

interface EconomicBody {
	rows?: EconomicRow[];
}

/**
 * A cell that means nothing, as opposed to one that means zero.
 *
 * These rows are rendered into a page by Nasdaq's own front end, so they arrive
 * HTML-escaped and the decoder above — written for the RSS feed — is what
 * unescapes them. The feed then writes an absent figure three ways depending on
 * the row: `&nbsp;`, a single space, and the empty string. Every one of them has
 * to arrive as `undefined`, because a consensus that came back as `''` and
 * rendered as a blank column would be indistinguishable from a survey that
 * printed zero.
 */
function cellOrNone(value: string | undefined): string | undefined {
	if (typeof value !== 'string') return undefined;
	const text = decodeEntities(value).trim();
	return text && !/^(n\/?a|--|—)$/i.test(text) ? text : undefined;
}

/**
 * The US releases scheduled for one day, New York's.
 *
 * **The feed answers `date=D` with the day before D**, on a clock fixed at
 * UTC−5 whatever the season: CPI released Tuesday 10 November 2026 at 08:30
 * comes back for `date=2026-11-11` at `08:30`, and the decision of Wednesday
 * 28 October at 14:00 EDT for `date=2026-10-29` at `13:00`. So `day` is asked
 * for as the day after (`feedDateFor`), and each row is moved onto New York's
 * date and clock here (`feedStamp`), once — nothing downstream sees the feed's
 * reading. The evidence is the table in `domain/macro.ts`.
 *
 * Filtered to the United States here rather than downstream, because the feed
 * answers for every country it covers and a day is fifty-odd rows of which
 * half are foreign. Nothing in this product reads a Korean industrial
 * production print, and carrying them would triple the payload of a route
 * whose whole job is a two-week window.
 *
 * **The feed answers for roughly six weeks either side of today**, and a date
 * outside that window returns no rows rather than an error. That is a normal
 * answer and the composition treats it as one — a meeting past the horizon
 * keeps its date from the Fed's own calendar and simply has no figures.
 *
 * Twelve hours, matching the earnings calendar beside it: a scheduled release
 * moves when the agency reschedules it, which is rare and never sudden. The
 * *figures* on a release day are a different matter, which is why the
 * composition holds the near days on a shorter TTL of its own.
 */
export async function economicEventsOn(day: string): Promise<EconomicEvent[]> {
	const asked = feedDateFor(day);
	return cached(`nasdaq:economic:${asked}`, { ttl: 12 * 60 * 60_000 }, async () => {
		const d = await get<EconomicBody>(`/calendar/economicevents?date=${asked}`, 'economic');

		return (d?.rows ?? [])
			.filter((r) => r.country === 'United States' && (r.eventName ?? '').trim())
			.map((r): EconomicEvent => ({
				...feedStamp(asked, cellOrNone(r.gmt) ?? ''),
				eventName: decodeEntities(r.eventName ?? '').trim(),
				actual: cellOrNone(r.actual),
				consensus: cellOrNone(r.consensus),
				previous: cellOrNone(r.previous)
			}));
	});
}

/* ---- Insider transactions ------------------------------------------------ */

interface CounterTable {
	rows?: { insiderTrade?: string; months3?: string; months12?: string }[];
}

interface InsiderBody {
	numberOfTrades?: CounterTable;
	numberOfSharesTraded?: CounterTable;
	transactionTable?: {
		table?: {
			rows?: {
				insider?: string;
				relation?: string;
				lastDate?: string;
				transactionType?: string;
				ownType?: string;
				sharesTraded?: string;
				lastPrice?: string;
				sharesHeld?: string;
			}[];
		};
	};
}

/** One Form 4 line. */
export interface InsiderRow {
	insider: string;
	relation: string;
	/** `YYYY-MM-DD`. */
	date: string;
	/** The upstream's own word for the transaction. */
	type: string;
	shares: number;
	/** Absent where there was no market price — see `insiderTrades` below. */
	price?: number;
	heldAfter?: number;
	/** Held directly, as opposed to through a trust or partnership. */
	direct: boolean;
}

/** One holder's line on the 13F register. */
export interface HolderRow {
	name: string;
	/** The quarter this holder filed to, `YYYY-MM-DD`. */
	filed: string;
	sharesHeld: number;
	sharesChange?: number;
	changePct?: number;
	/** Whole currency units, converted from the thousands the upstream reports. */
	value?: number;
}

/** The Form 4 rows, and the counters that come with them. */
export interface InsiderActivity {
	summary: {
		buys3m?: number;
		sells3m?: number;
		trades12m?: number;
		sharesBought3m?: number;
		sharesSold3m?: number;
		sharesBought12m?: number;
		sharesSold12m?: number;
		sharesTraded12m?: number;
	};
	trades: InsiderRow[];
}

/** Reads one labelled row out of Nasdaq's little counter tables. */
function counter(table: CounterTable | undefined, label: RegExp, span: '3m' | '12m'): number | undefined {
	const row = table?.rows?.find((r) => label.test(r.insiderTrade ?? ''));
	return money(span === '3m' ? row?.months3 : row?.months12);
}

/**
 * Who has been filing Form 4s on this name.
 *
 * Fifty rows, which is enough to cover a year for all but the most heavily
 * traded names and is where the upstream stops being fast.
 *
 * **The price is read with `positive`, and that is the important line here.**
 * A grant of restricted stock has no market price and Nasdaq reports `$0.00`
 * for it — as it does for a plan sale that filed without one. `money` would
 * turn that into a real zero and the panel would print `$0.00`, which is a
 * price, under a column that means the price it traded at. `positive` returns
 * `undefined` instead, so it renders as an em dash and says what is true: there
 * was no market price, because it was not a market transaction.
 *
 * Six hours. Form 4s are filed within two business days of a trade and land in
 * batches; nothing here changes between one minute and the next.
 */
export async function insiderTrades(symbol: string): Promise<InsiderActivity | null> {
	return cached(`nasdaq:insider:${symbol}`, { ttl: STATIC_TTL_MS }, async () => {
		const d = await get<InsiderBody>(
			// The insider check reads the cap to know when the rows ran out before
			// its 90 days did — one number, so the two cannot drift.
			`/company/${encodeURIComponent(symbol)}/insider-trades?limit=${INSIDER_ROWS}&type=ALL`,
			'insider'
		);
		if (!d) return null;

		const trades = (d.transactionTable?.table?.rows ?? [])
			.map((r): InsiderRow | undefined => {
				const date = isoDate(r.lastDate);
				const shares = money(r.sharesTraded);
				if (!date || shares === undefined) return undefined;
				return {
					insider: (r.insider ?? '').trim(),
					relation: (r.relation ?? '').trim(),
					date,
					type: (r.transactionType ?? '').trim(),
					shares,
					price: positive(r.lastPrice),
					heldAfter: money(r.sharesHeld),
					direct: /direct/i.test(r.ownType ?? '')
				};
			})
			.filter((r): r is InsiderRow => r !== undefined);

		return {
			summary: {
				buys3m: counter(d.numberOfTrades, /open market buys/i, '3m'),
				sells3m: counter(d.numberOfTrades, /number of sells/i, '3m'),
				trades12m: counter(d.numberOfTrades, /total insider trades/i, '12m'),
				sharesBought3m: counter(d.numberOfSharesTraded, /shares bought/i, '3m'),
				sharesSold3m: counter(d.numberOfSharesTraded, /shares sold/i, '3m'),
				sharesBought12m: counter(d.numberOfSharesTraded, /shares bought/i, '12m'),
				sharesSold12m: counter(d.numberOfSharesTraded, /shares sold/i, '12m'),
				sharesTraded12m: counter(d.numberOfSharesTraded, /total shares traded/i, '12m')
			},
			trades
		};
	});
}

/* ---- Institutional holdings ---------------------------------------------- */

interface PositionTable {
	rows?: { positions?: string; holders?: string; shares?: string }[];
}

interface HoldingsBody {
	ownershipSummary?: {
		SharesOutstandingPCT?: { value?: string };
		ShareoutstandingTotal?: { value?: string };
		TotalHoldingsValue?: { value?: string };
	};
	activePositions?: PositionTable;
	newSoldOutPositions?: PositionTable;
	holdingsTransactions?: {
		table?: {
			rows?: {
				ownerName?: string;
				date?: string;
				sharesHeld?: string;
				sharesChange?: string;
				sharesChangePCT?: string;
				marketValue?: string;
			}[];
		};
	};
}

export interface InstitutionalHoldings {
	summary: {
		institutionalPct?: number;
		sharesOutstanding?: number;
		value?: number;
		holders?: number;
		sharesHeld?: number;
		increasedHolders?: number;
		increasedShares?: number;
		decreasedHolders?: number;
		decreasedShares?: number;
		newHolders?: number;
		newShares?: number;
		soldOutHolders?: number;
		soldOutShares?: number;
	};
	holders: HolderRow[];
}

function position(table: PositionTable | undefined, label: RegExp) {
	const row = table?.rows?.find((r) => label.test(r.positions ?? ''));
	return { holders: money(row?.holders), shares: money(row?.shares) };
}

/**
 * The 13F register.
 *
 * **Two unit conversions, both of which are wrong by a factor of a thousand if
 * missed.** `TotalHoldingsValue` and the per-holder `marketValue` are reported
 * in thousands, and `ShareoutstandingTotal` in millions. They are multiplied up
 * here rather than at the call site, because "numbers, not strings" in
 * `data/api.ts` means the wire carries whole units and a value that is a
 * thousand times small looks entirely plausible on screen.
 *
 * **Each holder keeps its own filing date.** 13Fs are filed per institution and
 * they are not synchronised — a name's largest holder can be reporting to
 * December while the rest of the register has filed to June. `domain/ownership.ts`
 * is what makes that visible; this just refuses to throw the dates away.
 *
 * Twelve holders: enough that the register is representative, few enough that
 * it is one screen. Six hours, for the reason Form 4s are — a 13F is a
 * quarterly document.
 */
export async function institutionalHoldings(symbol: string): Promise<InstitutionalHoldings | null> {
	return cached(`nasdaq:holdings:${symbol}`, { ttl: STATIC_TTL_MS }, async () => {
		const d = await get<HoldingsBody>(
			`/company/${encodeURIComponent(symbol)}/institutional-holdings?limit=12&type=TOTAL`,
			'holdings'
		);
		if (!d) return null;

		const increased = position(d.activePositions, /increased/i);
		const decreased = position(d.activePositions, /decreased/i);
		const total = position(d.activePositions, /total institutional/i);
		const fresh = position(d.newSoldOutPositions, /new positions/i);
		const soldOut = position(d.newSoldOutPositions, /sold out/i);

		/*
		 * Two different multipliers, and they are not interchangeable.
		 *
		 * Nasdaq labels both summary figures itself: `Total Shares Outstanding
		 * (millions)` and `Total Value of Holdings (millions)`. The *per-holder*
		 * `marketValue` beside them is headed `Value (In 1,000s)`. Treating the
		 * summary as thousands renders NVDA's register as $4.2B rather than
		 * $4.2T — a number that is wrong by a factor of a thousand and looks
		 * entirely plausible on screen, which is why the conversion happens here
		 * against the upstream's own label rather than at a call site.
		 */
		const sharesMillions = money(d.ownershipSummary?.ShareoutstandingTotal?.value);
		const valueMillions = money(d.ownershipSummary?.TotalHoldingsValue?.value);

		const holders = (d.holdingsTransactions?.table?.rows ?? [])
			.map((r): HolderRow | undefined => {
				const filed = isoDate(r.date);
				const sharesHeld = money(r.sharesHeld);
				if (!filed || sharesHeld === undefined) return undefined;
				const valueThousands = money(r.marketValue);
				return {
					name: (r.ownerName ?? '').trim(),
					filed,
					sharesHeld,
					sharesChange: money(r.sharesChange),
					changePct: money(r.sharesChangePCT),
					value: valueThousands === undefined ? undefined : valueThousands * 1_000
				};
			})
			.filter((r): r is HolderRow => r !== undefined);

		return {
			summary: {
				institutionalPct: money(d.ownershipSummary?.SharesOutstandingPCT?.value),
				sharesOutstanding: sharesMillions === undefined ? undefined : sharesMillions * 1_000_000,
				value: valueMillions === undefined ? undefined : valueMillions * 1_000_000,
				holders: total.holders,
				sharesHeld: total.shares,
				increasedHolders: increased.holders,
				increasedShares: increased.shares,
				decreasedHolders: decreased.holders,
				decreasedShares: decreased.shares,
				newHolders: fresh.holders,
				newShares: fresh.shares,
				soldOutHolders: soldOut.holders,
				soldOutShares: soldOut.shares
			},
			holders
		};
	});
}

/* ---- Company profile ---------------------------------------------------- */

export interface CompanyProfile {
	/** The company's name as Nasdaq lists it. */
	name?: string;
	/** The website it gives. */
	url?: string;
}

interface ProfileBody {
	CompanyName?: Cell;
	CompanyUrl?: Cell;
}

/**
 * The company's listed name and website — `/company/{sym}/company-profile`.
 *
 * The same answer carries the company's description of itself, which is not
 * read: the profile's summary is Wikipedia's (`server/profile.ts`).
 *
 * Not asset-class scoped, unlike the quote paths: it answers for a company
 * and refuses a fund, SPY's answer being `rCode: 400`, "Unsupported Asset
 * Class", with `data: null`. That is an answer — funds have no company
 * profile — so it is `null`, not a failure. The `Address` cell is null for
 * every name measured, which is why the headquarters is the SEC's.
 *
 * A day: a company changes its name or its website a few times a decade.
 */
export async function companyProfile(symbol: string): Promise<CompanyProfile | null> {
	return cached(`nasdaq:profile:${symbol}`, { ttl: 24 * 60 * 60_000 }, async () => {
		const d = await get<ProfileBody>(`/company/${encodeURIComponent(symbol)}/company-profile`, 'profile');
		if (!d) return null;
		const text = (c: Cell | undefined) => cellOrNone(c?.value ?? undefined);
		const url = text(d.CompanyUrl);
		const profile: CompanyProfile = {
			...(text(d.CompanyName) ? { name: text(d.CompanyName) } : {}),
			...(url && /^https?:\/\//i.test(url) ? { url } : {})
		};
		return Object.keys(profile).length ? profile : null;
	});
}
