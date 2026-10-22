/**
 * The screener's per-symbol columns.
 *
 * `tape.screenerUniverse()` answers price, day move, market cap, sector and
 * volume for hundreds of names in a handful of bulk reads. Everything else the
 * screener shows — P/E, yield, beta, RSI, implied-vol rank, analyst consensus —
 * is a *per-symbol* read, and that difference is the whole design of this
 * module.
 *
 * The version this replaces derived those columns from a hash of the ticker
 * string, which is why they could be shown for sixty names at once: they cost
 * nothing because they meant nothing. Real ones cost requests, so only the rows
 * actually on screen are hydrated, and the caller batches.
 *
 * ## Why not just call `market.company()`
 *
 * It would be one line and it would be far too expensive. That composition
 * fetches the full Cboe option chain — 1.6 MB for a liquid name — to derive
 * positioning. Twenty screener rows would pull thirty megabytes upstream to
 * fill one column.
 *
 * So this reads the cheap half deliberately: Cboe's *quote* endpoint rather
 * than its chain (520 bytes, and it still carries the 30-day implied
 * volatility), plus the three small Nasdaq documents. Five short reads per
 * symbol instead of eight long ones, and the benchmark series is fetched once
 * for the whole batch rather than per row.
 *
 * ## Why the RSI is computed here rather than taken from anywhere
 *
 * It uses the same `rsi` from `$lib/domain/indicators` that the Signals tab
 * uses, over the same daily closes. That is the point: previously the screener's
 * RSI column and the drawer's RSI check were unrelated numbers for the same
 * symbol — one hashed, one computed off a random walk — and could be read side
 * by side without ever agreeing.
 */

import { rsi } from '$lib/domain/indicators';
import {
	alignClosings,
	beta as computeBeta,
	percentileRank,
	returns,
	rollingVol,
	trailingReturn
} from '$lib/domain/stats';
import { cached } from './cache';
import * as cboe from './sources/cboe';
import * as nasdaq from './sources/nasdaq';
import { BENCHMARK } from './tape';

export interface ScreenRow {
	symbol: string;
	peTTM?: number;
	dividendYield?: number;
	beta?: number;
	rsi14?: number;
	ivRank?: number;
	consensus?: string;
	analystCount?: number;
	relative5d?: number;
}

/** Enough history for a beta and a year of rolling volatility to rank against. */
const HISTORY_DAYS = 400;

/**
 * How many symbols are hydrated at once.
 *
 * Five short reads each, so a batch of forty is two hundred requests if nothing
 * is cached. Bounded rather than unbounded because these upstreams publish no
 * rate limit — which is a reason to be more careful, not less.
 */
const CONCURRENCY = 5;

/** Held an hour: none of these columns is a ticking quantity. */
const TTL_MS = 60 * 60_000;
/** A row with a read that failed, asked again after this. */
const PARTIAL_TTL_MS = 2 * 60_000;

export async function screenRows(symbols: string[]): Promise<ScreenRow[]> {
	if (!symbols.length) return [];

	// Fetched once for the batch rather than inside each row. Every relative
	// figure is measured against it, and it is the same series for all of them.
	const bench = await nasdaq.bars(BENCHMARK, HISTORY_DAYS).catch(() => []);

	const out: ScreenRow[] = [];

	for (let i = 0; i < symbols.length; i += CONCURRENCY) {
		const slice = symbols.slice(i, i + CONCURRENCY);
		const settled = await Promise.allSettled(slice.map((s) => screenRow(s, bench)));

		for (const result of settled) {
			// A symbol nothing answered for is dropped rather than returned empty:
			// the caller already has its identity from the universe row, and an
			// all-undefined record would be indistinguishable from a real one for
			// a name that genuinely has no coverage.
			if (result.status === 'fulfilled' && result.value) out.push(result.value);
		}
	}

	return out;
}

async function screenRow(symbol: string, bench: nasdaq.Bar[]): Promise<ScreenRow | null> {
	const sym = symbol.toUpperCase();

	// Whether any read behind this row failed, so the row is held for minutes
	// rather than the hour — its columns would otherwise read as absent until
	// then. Set by the loader before the cache reads it.
	let failed = false;

	const ttl = () => (failed ? PARTIAL_TTL_MS : TTL_MS);
	return cached(`screen:row:${sym}`, { ttl, staleWhileRevalidate: TTL_MS }, async () => {
		const settled = await Promise.allSettled([
			nasdaq.valuation(sym),
			nasdaq.summary(sym),
			nasdaq.targets(sym),
			nasdaq.bars(sym, HISTORY_DAYS),
			cboe.quote(sym)
		]);

		// Nasdaq refused every read: an outage, not a name with no columns. Thrown,
		// so it is not cached as one; `screenRows` drops the row as it would have.
		const fromNasdaq = settled.slice(0, 4);
		if (fromNasdaq.every((r) => r.status === 'rejected')) {
			throw (fromNasdaq[0] as PromiseRejectedResult).reason;
		}
		failed = settled.some((r) => r.status === 'rejected');

		const ok = <T>(r: PromiseSettledResult<T>): T | undefined =>
			r.status === 'fulfilled' ? (r.value ?? undefined) : undefined;

		const valuation = ok(settled[0] as PromiseSettledResult<nasdaq.NasdaqValuation | null>);
		const summary = ok(settled[1] as PromiseSettledResult<nasdaq.NasdaqSummary | null>);
		const targets = ok(settled[2] as PromiseSettledResult<nasdaq.NasdaqTargets | null>);
		const history = ok(settled[3] as PromiseSettledResult<nasdaq.Bar[]>) ?? [];
		const quote = ok(settled[4] as PromiseSettledResult<cboe.CboeQuote | null>);

		// Nothing at all came back for this ticker.
		if (!valuation && !summary && !targets && !history.length) return null;

		const closes = history.map((b) => b.close);

		/*
		 * The same price `market.company()` prices its multiples off, derived the
		 * same way — the live quote where there is one, the last daily close
		 * otherwise. It is here only to feed the P/E fallback below.
		 */
		const px = quote?.px ?? closes.at(-1);

		/* RSI, over the same closes and the same function the drawer uses. */
		const rsiSeries = closes.length ? rsi(closes, 14) : [];
		const rsi14 = rsiSeries.length ? rsiSeries[rsiSeries.length - 1] : undefined;

		/* Implied vol placed inside a year of realised vol. */
		const iv30 = quote?.iv30;
		const volHistory = rollingVol(closes, 30);
		const ivRank =
			iv30 !== undefined && volHistory.length >= 30
				? percentileRank(iv30, volHistory)
				: undefined;

		/* Beta and relative strength, on the sessions the two series share. */
		const aligned = alignClosings(history, bench);
		const own5 = trailingReturn(aligned.a, 5);
		const bench5 = trailingReturn(aligned.b, 5);

		return {
			symbol: sym,
			/*
			 * Nasdaq's own ratio where it publishes one, otherwise price over
			 * trailing EPS — the identical expression `market.company()` uses.
			 *
			 * The fallback was missing here, and the result was the drift this
			 * module's docblock exists to prevent: Nasdaq's dividends page
			 * carries no ratio for a large fraction of names, so AMZN, TSLA, JPM
			 * and AMD had a P/E in the drawer (35.9, 376.7, 16.2, 104.8) and an
			 * em dash in the screener's P/E column at the same instant. Worse
			 * than a wrong number, because "absent means absent" is a promise
			 * this app makes — the dash asserted we had asked and there was none.
			 */
			peTTM: valuation?.peTTM ?? (px && valuation?.epsTTM ? px / valuation.epsTTM : undefined),
			dividendYield: summary?.dividendYield,
			beta: computeBeta(returns(aligned.a), returns(aligned.b)),
			rsi14,
			ivRank,
			consensus: targets?.consensus,
			analystCount: targets?.analystCount,
			relative5d: own5 !== undefined && bench5 !== undefined ? own5 - bench5 : undefined
		} satisfies ScreenRow;
	});
}
