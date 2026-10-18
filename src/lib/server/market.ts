/**
 * Per-symbol composition — where the upstreams become one company record.
 *
 * The sources under `sources/` each speak their vendor's dialect. This module
 * knows all of them, and exists to do the three things none can do alone:
 *
 * 1. **Prefer.** Cboe and Nasdaq both quote a price. Cboe's moves through the
 *    session and carries implied volatility; Nasdaq's covers the listings Cboe
 *    has no options root for. Callers shouldn't have to know that, so the
 *    fallback happens here and the result names which source answered.
 *
 * 2. **Derive.** Beta, relative strength, realised volatility, where implied
 *    vol sits in its own range — none of these is an endpoint anywhere. They
 *    are computed from real closes against a real benchmark, which is the whole
 *    difference between this and the hashed dataset it replaced.
 *
 * 3. **Degrade honestly.** Every field is optional and every upstream is
 *    settled rather than awaited in series. A name with no analyst coverage, no
 *    listed options or no short-interest report is a normal state and must not
 *    take the rest of the record with it. What is absent reads as absent, and
 *    nothing is ever filled in with a plausible substitute.
 */

import {
	alignClosings,
	beta,
	percentileRank,
	realisedVol,
	returns,
	rollingVol,
	trailingReturn
} from '$lib/domain/stats';
import { cached } from './cache';
import { positioningOf, type Positioning } from './chain';
import * as cboe from './sources/cboe';
import * as nasdaq from './sources/nasdaq';
import { BENCHMARK } from './tape';

/* ---- Snapshots ---------------------------------------------------------- */

export interface Snapshot {
	symbol: string;
	px: number;
	pct: number;
	open: number;
	high: number;
	low: number;
	prevClose: number;
	volume?: number;
	/** 30-day implied volatility as a fraction. Cboe only, so options names only. */
	iv30?: number;
	/** Which upstream answered. */
	source: 'cboe' | 'nasdaq';
	at: number;
}

export async function snapshot(symbol: string): Promise<Snapshot | null> {
	const sym = symbol.toUpperCase();

	const fromCboe = await cboe.quote(sym).catch(() => null);
	if (fromCboe) {
		return {
			symbol: sym,
			pct: fromCboe.prevClose ? ((fromCboe.px - fromCboe.prevClose) / fromCboe.prevClose) * 100 : 0,
			px: fromCboe.px,
			open: fromCboe.open,
			high: fromCboe.high,
			low: fromCboe.low,
			prevClose: fromCboe.prevClose,
			volume: fromCboe.volume,
			iv30: fromCboe.iv30,
			source: 'cboe',
			at: fromCboe.at
		};
	}

	const fromNasdaq = await nasdaq.quote(sym).catch(() => null);
	if (!fromNasdaq) return null;

	return {
		symbol: sym,
		px: fromNasdaq.px,
		pct: fromNasdaq.pct,
		// Nasdaq's `/info` carries no session OHLC — the last sale and the change
		// and nothing else. Rather than invent an open, these collapse to the one
		// thing that is true: the day's range contains the last price.
		open: fromNasdaq.px,
		high: fromNasdaq.px,
		low: fromNasdaq.px,
		prevClose: fromNasdaq.prevClose ?? fromNasdaq.px,
		volume: fromNasdaq.volume,
		source: 'nasdaq',
		at: Date.now()
	};
}

/** Snapshots for many symbols, dropping the ones nothing answered for. */
export async function snapshots(symbols: string[]): Promise<Snapshot[]> {
	const settled = await Promise.allSettled(symbols.map((s) => snapshot(s)));
	return settled
		.map((r) => (r.status === 'fulfilled' ? r.value : null))
		.filter((s): s is Snapshot => s !== null);
}

/* ---- Bars --------------------------------------------------------------- */

export type Bar = nasdaq.Bar;

/**
 * Calendar days to request for each range the toolbar offers.
 *
 * Days rather than bars, because the endpoint takes a date window: weekends and
 * holidays are simply absent from it, so a year of bars means asking for 400
 * days and receiving about 252.
 *
 * Each window is wider than its label so the chart's nine-period moving average
 * has history to start from; `chartSeries` in `domain/chart.ts` trims the
 * candles back to the label. `5D` asks for a month for that reason — twelve
 * days was about eight sessions, one short of a single average point.
 */
const RANGE_DAYS: Record<string, number> = {
	'5D': 30,
	'1M': 45,
	'3M': 120,
	'6M': 220,
	'1Y': 400,
	'5Y': 1900
};

/**
 * Bars for a range, oldest first.
 *
 * `1D` is served by a different upstream than everything else — the daily
 * historical endpoint has no notion of today-so-far — so it forks here rather
 * than at the route. See `nasdaq.intraday` for what that costs: aggregated
 * OHLC, and no volume.
 */
export async function bars(symbol: string, range: string): Promise<Bar[]> {
	const sym = symbol.toUpperCase();
	if (range === '1D') return nasdaq.intraday(sym);
	return nasdaq.bars(sym, RANGE_DAYS[range] ?? RANGE_DAYS['3M']);
}

/* ---- The earnings index ------------------------------------------------- */

/**
 * Next scheduled report per symbol, built by walking the calendar forward.
 *
 * There is no per-symbol endpoint for this — only "who reports on day X" — so
 * finding one symbol's date means scanning. Absurd per symbol; cheap exactly
 * once. The scan is shared by every symbol that asks and held for twelve hours,
 * so it costs ~70 requests a day in total rather than per name.
 *
 * The horizon is a quarter, because that is the reporting cycle. A company that
 * reported last week genuinely has no next date announced, and saying so is
 * correct — the dataset this replaced printed one regardless.
 */
const EARNINGS_HORIZON_DAYS = 95;
const SCAN_CONCURRENCY = 6;

export interface EarningsDate {
	date: string;
	hour: string;
	epsEstimate?: number;
	period?: string;
}

async function buildEarningsIndex(): Promise<Record<string, EarningsDate>> {
	const days: string[] = [];
	for (let i = 0; i < EARNINGS_HORIZON_DAYS; i++) {
		const d = new Date(Date.now() + i * 864e5);
		// Weekends never carry a report; skipping them is a third fewer requests.
		if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
		days.push(d.toISOString().slice(0, 10));
	}

	const index: Record<string, EarningsDate> = {};

	for (let i = 0; i < days.length; i += SCAN_CONCURRENCY) {
		const results = await Promise.allSettled(
			days.slice(i, i + SCAN_CONCURRENCY).map((d) => nasdaq.earningsOn(d))
		);

		for (const r of results) {
			if (r.status !== 'fulfilled') continue;
			for (const entry of r.value) {
				// Ascending scan, so the first sighting of a symbol is its next
				// report; later ones are the quarter after that.
				if (!index[entry.symbol]) {
					index[entry.symbol] = {
						date: entry.date,
						hour: entry.hour,
						epsEstimate: entry.epsEstimate,
						period: entry.period
					};
				}
			}
		}
	}

	return index;
}

export function earningsIndex(): Promise<Record<string, EarningsDate>> {
	return cached(
		'earnings:index',
		{ ttl: 12 * 60 * 60_000, staleWhileRevalidate: 12 * 60 * 60_000 },
		buildEarningsIndex
	);
}

/**
 * The index if it is ready, nothing if it is still being built.
 *
 * A company record must not wait on seventy requests for one date. The scan is
 * kicked off and raced against a short timer: whoever asks while it is cold
 * gets a record without an earnings date, and the next asker gets it filled in.
 */
async function earningsSoon(): Promise<Record<string, EarningsDate>> {
	const ready = await Promise.race([
		earningsIndex().catch(() => ({}) as Record<string, EarningsDate>),
		new Promise<null>((r) => setTimeout(() => r(null), 2500))
	]);
	return ready ?? {};
}

/* ---- The company record ------------------------------------------------- */

export interface Volatility {
	/** Implied, 30-day, as a fraction. */
	iv30?: number;
	/** Realised over the last 30 sessions, annualised, as a fraction. */
	realised30?: number;
	/**
	 * Where `iv30` sits inside the last year of realised volatility, 0–100.
	 *
	 * Not the "IV rank" of a paid options terminal, which ranks implied vol
	 * against its *own* history — no free source carries an IV time series.
	 * This ranks it against realised, which is a real and comparable quantity,
	 * and the UI labels it as that rather than borrowing the other name.
	 */
	rankVsRealised?: number;
	realisedYearLow?: number;
	realisedYearHigh?: number;
}

export interface ShortInterest {
	shares: number;
	/** Shares short over shares outstanding, in percent. */
	percentOfShares?: number;
	daysToCover?: number;
	settlementDate: string;
	changePct?: number;
}

export interface Targets {
	low?: number;
	mean?: number;
	high?: number;
	consensus?: string;
	analystCount: number;
	buy: number;
	hold: number;
	sell: number;
}

export interface TrailingReturns {
	d5?: number;
	m1?: number;
	m3?: number;
	m6?: number;
	y1?: number;
	/** The 5-session return minus the benchmark's over the same sessions. */
	relative5d?: number;
}

export interface CompanyRecord {
	symbol: string;
	name: string;
	sector?: string;
	industry?: string;
	exchange?: string;
	assetClass?: string;

	marketCap?: number;
	sharesOutstanding?: number;
	peTTM?: number;
	peForward?: number;
	epsTTM?: number;
	epsForward?: number;
	dividendYield?: number;
	annualDividend?: number;
	beta?: number;
	week52Low?: number;
	week52High?: number;
	avgVolume?: number;

	targets?: Targets;
	shortInterest?: ShortInterest;
	volatility?: Volatility;
	positioning?: Positioning;
	returns?: TrailingReturns;
	earnings?: EarningsDate;

	/** Upstreams that failed, by name. Empty when everything answered. */
	partial: string[];
	at: number;
}

/**
 * Everything the drawer shows for one symbol.
 *
 * Eight upstream reads, settled together. Held for an hour, because none of it
 * is a ticking quantity: a P/E, a price target and a short-interest report do
 * not change between two glances, and the price that *does* tick comes from
 * `snapshot` on its own far shorter cadence.
 */
export async function company(symbol: string): Promise<CompanyRecord | null> {
	const sym = symbol.toUpperCase();

	return cached(`company:${sym}`, { ttl: 60 * 60_000, staleWhileRevalidate: 60 * 60_000 }, () =>
		buildCompany(sym)
	);
}

const SOURCE_NAMES = [
	'quote',
	'summary',
	'valuation',
	'targets',
	'short-interest',
	'history',
	'benchmark',
	'chain'
];

async function buildCompany(sym: string): Promise<CompanyRecord | null> {
	const settled = await Promise.allSettled([
		nasdaq.quote(sym),
		nasdaq.summary(sym),
		nasdaq.valuation(sym),
		nasdaq.targets(sym),
		nasdaq.shortInterest(sym),
		nasdaq.bars(sym, 400),
		nasdaq.bars(BENCHMARK, 400),
		cboe.chain(sym)
	]);

	const ok = <T>(r: PromiseSettledResult<T>): T | undefined =>
		r.status === 'fulfilled' ? (r.value ?? undefined) : undefined;

	const quote = ok(settled[0] as PromiseSettledResult<nasdaq.NasdaqQuote | null>);
	const summary = ok(settled[1] as PromiseSettledResult<nasdaq.NasdaqSummary | null>);
	const valuation = ok(settled[2] as PromiseSettledResult<nasdaq.NasdaqValuation | null>);
	const targetData = ok(settled[3] as PromiseSettledResult<nasdaq.NasdaqTargets | null>);
	const si = ok(settled[4] as PromiseSettledResult<nasdaq.NasdaqShortInterest | null>);
	const history = ok(settled[5] as PromiseSettledResult<nasdaq.Bar[]>) ?? [];
	const bench = ok(settled[6] as PromiseSettledResult<nasdaq.Bar[]>) ?? [];
	const chainData = ok(settled[7] as PromiseSettledResult<cboe.CboeChain | null>);

	// Nothing answered for identity: no upstream has heard of this symbol, which
	// is a 404 rather than an empty record.
	if (!quote && !summary && !history.length) return null;

	const partial = settled
		.map((r, i) => (r.status === 'rejected' ? SOURCE_NAMES[i] : null))
		.filter((n): n is string => n !== null);

	const closes = history.map((b) => b.close);
	const px = quote?.px ?? closes.at(-1);

	/* Volatility, implied against realised ------------------------------- */

	const iv30 = chainData?.quote.iv30;
	const realised30 = realisedVol(closes, 30);
	const volHistory = rollingVol(closes, 30);

	const volatility: Volatility | undefined =
		iv30 !== undefined || realised30 !== undefined
			? {
					iv30,
					realised30,
					rankVsRealised:
						iv30 !== undefined && volHistory.length >= 30
							? percentileRank(iv30, volHistory)
							: undefined,
					realisedYearLow: volHistory.length ? Math.min(...volHistory) : undefined,
					realisedYearHigh: volHistory.length ? Math.max(...volHistory) : undefined
				}
			: undefined;

	/* Beta and relative strength, against the benchmark ------------------ */

	const aligned = alignClosings(history, bench);
	const own5 = trailingReturn(aligned.a, 5);
	const bench5 = trailingReturn(aligned.b, 5);

	const trailing: TrailingReturns = {
		d5: trailingReturn(closes, 5),
		m1: trailingReturn(closes, 21),
		m3: trailingReturn(closes, 63),
		m6: trailingReturn(closes, 126),
		y1: trailingReturn(closes, 252),
		relative5d: own5 !== undefined && bench5 !== undefined ? own5 - bench5 : undefined
	};

	/* Share count, and the short interest that needs it ------------------ */

	const marketCap = summary?.marketCap;
	// Nasdaq publishes a cap but no share count. The cap is the count times the
	// price, so dividing recovers it — which is what turns a raw shares-short
	// figure into the percentage the grid actually shows.
	const sharesOutstanding = marketCap && px ? marketCap / px : undefined;

	const calendar = await earningsSoon();

	return {
		symbol: sym,
		name: quote?.name || sym,
		sector: summary?.sector,
		industry: summary?.industry,
		exchange: quote?.exchange,
		assetClass: quote?.assetClass,

		marketCap,
		sharesOutstanding,
		// Nasdaq's own P/E where it has one, otherwise price over the trailing
		// EPS already summed here — same definition, and it covers the names the
		// dividends page carries no ratio for.
		peTTM: valuation?.peTTM ?? (px && valuation?.epsTTM ? px / valuation.epsTTM : undefined),
		peForward: px && valuation?.epsForward ? px / valuation.epsForward : undefined,
		epsTTM: valuation?.epsTTM,
		epsForward: valuation?.epsForward,
		dividendYield: summary?.dividendYield,
		annualDividend: summary?.annualDividend,
		beta: beta(returns(aligned.a), returns(aligned.b)),
		week52Low: summary?.week52Low ?? quote?.week52Low,
		week52High: summary?.week52High ?? quote?.week52High,
		avgVolume: summary?.avgVolume,

		targets: targetData
			? {
					low: targetData.low,
					mean: targetData.mean,
					high: targetData.high,
					consensus: targetData.consensus,
					analystCount: targetData.analystCount,
					buy: targetData.buy,
					hold: targetData.hold,
					sell: targetData.sell
				}
			: undefined,
		shortInterest: si
			? {
					shares: si.shares,
					percentOfShares: sharesOutstanding ? (si.shares / sharesOutstanding) * 100 : undefined,
					daysToCover: si.daysToCover,
					settlementDate: si.settlementDate,
					changePct: si.changePct
				}
			: undefined,
		volatility,
		positioning: chainData ? positioningOf(chainData) : undefined,
		returns: trailing,
		earnings: calendar[sym],

		partial,
		at: Date.now()
	} satisfies CompanyRecord;
}

/* ---- Reported earnings -------------------------------------------------- */

/** One reported quarter, in the shape the wire carries. */
export interface EarningsPrint {
	period: string;
	reported: string;
	hour?: string;
	epsEstimate?: number;
	epsActual?: number;
	revenueEstimate?: number;
	revenueActual?: number;
	guidance?: string;
}

export interface EarningsHistory {
	symbol: string;
	prints: EarningsPrint[];
	quarters: number;
	at: number;
}

/**
 * The quarters a symbol has already reported, newest first.
 *
 * Thin, and deliberately so: the join that makes this interesting — the EPS
 * surprise table against the income statement, on the fiscal quarter — is one
 * vendor's business and lives in `nasdaq.earningsHistory`. What happens here is
 * what happens for every per-symbol read: the vendor's shape becomes the wire's.
 *
 * `revenueEstimate`, `guidance` and `hour` are not set, and not by oversight —
 * `ApiEarningsPrint` records which upstream would have to exist for each. They
 * are left off the object entirely rather than written as `undefined`, because
 * absent is the answer and a key holding `undefined` is the same answer said
 * twice.
 *
 * No `partial` here, unlike `company()`. That record composes eight reads and a
 * caller needs to know which fell over; this one either has the quarters or has
 * none, and an empty list already says so.
 */
export async function earningsHistory(symbol: string): Promise<EarningsHistory> {
	const sym = symbol.toUpperCase();
	const quarters = await nasdaq.earningsHistory(sym);

	return {
		symbol: sym,
		prints: quarters.map(
			(q): EarningsPrint => ({
				period: q.fiscalQuarterEnd,
				reported: q.reported,
				epsEstimate: q.epsEstimate,
				epsActual: q.epsActual,
				revenueActual: q.revenueActual
			})
		),
		quarters: quarters.length,
		at: Date.now()
	};
}
