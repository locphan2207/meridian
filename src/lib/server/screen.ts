/**
 * The screener's per-company columns, and the warmer that keeps them.
 *
 * The screener searches every common-stock listing on the server
 * (`server/screener.ts`). Price, move, cap, sector, industry, exchange and
 * country arrive for all of them in a handful of bulk reads. Everything else
 * it shows — P/E, yield, beta, RSI, implied-vol rank, analyst consensus — is a
 * *per-company* read, seven Nasdaq requests and one Cboe request a name, and
 * that difference is the whole design of this module.
 *
 * ## The warmer
 *
 * The browser used to ask for these columns for the forty rows it had on
 * screen, so a sort by RSI was a sort of forty names. A search over the market
 * cannot work that way — to know which names have an RSI under 30 you need
 * the RSI first — so the columns are read ahead, on a schedule, for every
 * listing over **$10B** (`COLUMN_FLOOR`, the owner's choice of 5 November
 * 2026; ~920 names), and held in memory. Below the floor the columns are
 * absent, and the screen says how many names a filter on them could not
 * check. There are no on-demand reads for small names: that is the one path
 * where load would grow with readers.
 *
 * A pass reads the names largest first, one starting every `NAME_MS` and at
 * most `WORKERS` in flight. Each request goes through Nasdaq's one gate
 * (`http.ts`) like every other read; the warmer's own pace is what keeps it
 * from taking the gate's spare capacity from readers — unpaced it took all of
 * it. A full pass of ~920 names is therefore about half an hour.
 * The reads underneath are cached by the source — fundamentals six hours,
 * daily bars thirty minutes — so the first pass after a start is the
 * expensive one (~8 requests a name) and the hourly passes after it are
 * mostly the daily bars and Cboe's quote. During a gate cool-down the pass
 * waits for it to end rather than spending its names on refusals. A name
 * whose reads fail keeps its last row; it is asked again next pass.
 *
 * ## Why not just call `market.company()`
 *
 * That composition fetches the full Cboe option chain — 1.6 MB for a liquid
 * name — to derive positioning. So this reads the cheap half deliberately:
 * Cboe's *quote* endpoint (520 bytes, which still carries the 30-day implied
 * volatility; IV stays on Cboe), plus the small Nasdaq documents. Cboe's
 * price is not used for anything shown: the screener's prices are the store's.
 *
 * ## Why the RSI is computed here rather than taken from anywhere
 *
 * It uses the same `rsi` from `$lib/domain/indicators` that the Signals tab
 * uses, over the same daily closes, so the screener's RSI column and the
 * drawer's RSI check cannot disagree.
 *
 * Under Vitest nothing starts: `start()` does nothing.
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
import { GateClosed } from './gate';
import { UpstreamError } from './http';
import { price, ready } from './prices';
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

/** Listings over this market cap have their per-company columns read. */
export const COLUMN_FLOOR = 10e9;

/** Enough history for a beta and a year of rolling volatility to rank against. */
const HISTORY_DAYS = 400;
/** Names in flight at once. */
const WORKERS = 2;
/**
 * One name starts at most this often. Measured unpaced (5 November 2026), two
 * names in flight took ~6.8 Nasdaq requests a second on a first pass, which
 * with the store's sweeps held the gate at its ten and left readers nothing;
 * at one name every two seconds a first pass is ~3.5 a second.
 */
const NAME_MS = 2_000;
/** A pass starts this long after the last one started, or at once if it ran longer. */
const PASS_MS = 60 * 60_000;
/** After a refusal that is not a cool-down the gate can name, wait this long. */
const REFUSED_WAIT_MS = 30_000;

export interface PassReport {
	startedAt: number;
	ms: number;
	eligible: number;
	read: number;
	failed: number;
}

export interface WarmerStatus {
	floor: number;
	eligible: number;
	warmed: number;
	running: boolean;
	/** The name the running pass has reached, of `eligible`. */
	progress?: number;
	last?: PassReport;
}

class Warmer {
	#rows = new Map<string, ScreenRow>();
	#eligible = 0;
	#progress: number | undefined;
	#running: Promise<PassReport> | undefined;
	#last: PassReport | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#started = false;

	/** The held columns for one listing, keyed as the roster spells it (`BRK/B`). */
	row(symbol: string): ScreenRow | undefined {
		return this.#rows.get(symbol.toUpperCase());
	}

	status(): WarmerStatus {
		return {
			floor: COLUMN_FLOOR,
			eligible: this.#eligible,
			warmed: this.#rows.size,
			running: !!this.#running,
			...(this.#progress !== undefined ? { progress: this.#progress } : {}),
			...(this.#last ? { last: this.#last } : {})
		};
	}

	start(): void {
		if (this.#started) return;
		this.#started = true;
		// After the store's first fast sweep, so boot's two scheduled loads do
		// not meet at the gate.
		void ready().then(() => this.#loop());
	}

	#loop(): void {
		const began = Date.now();
		void this.pass().finally(() => {
			const wait = Math.max(0, PASS_MS - (Date.now() - began));
			this.#timer = setTimeout(() => this.#loop(), wait);
			this.#timer.unref?.();
		});
	}

	/** One pass over every listing over the floor. Single-flight. */
	pass(): Promise<PassReport> {
		this.#running ??= this.#pass().finally(() => {
			this.#running = undefined;
			this.#progress = undefined;
		});
		return this.#running;
	}

	async #pass(): Promise<PassReport> {
		const startedAt = Date.now();
		let symbols: string[];
		try {
			symbols = (await nasdaq.universe())
				.filter((r) => r.marketCap >= COLUMN_FLOOR)
				.map((r) => r.symbol);
		} catch (e) {
			console.warn(`[screener] column warmer: roster unreadable, ${e instanceof Error ? e.message : e}`);
			return (this.#last = { startedAt, ms: Date.now() - startedAt, eligible: this.#eligible, read: 0, failed: 0 });
		}
		this.#eligible = symbols.length;
		// A name that fell under the floor stops being shown as checked.
		const keep = new Set(symbols);
		for (const s of this.#rows.keys()) if (!keep.has(s)) this.#rows.delete(s);

		// Fetched once for the pass. Every relative figure is measured against it.
		const bench = await nasdaq.bars(BENCHMARK, HISTORY_DAYS).catch(() => [] as nasdaq.Bar[]);

		let next = 0;
		let read = 0;
		let failed = 0;
		let due = Date.now();
		const worker = async () => {
			while (next < symbols.length) {
				const sym = symbols[next++];
				const wait = due - Date.now();
				due = Math.max(Date.now(), due) + NAME_MS;
				if (wait > 0) await new Promise((r) => setTimeout(r, wait).unref?.());
				this.#progress = next;
				for (;;) {
					try {
						const row = await loadRow(sym, bench);
						if (row) this.#rows.set(sym, row);
						read++;
						break;
					} catch (e) {
						const wait = refusalWait(e);
						if (wait === undefined) {
							failed++;
							break;
						}
						await new Promise((r) => setTimeout(r, wait).unref?.());
					}
				}
			}
		};
		await Promise.all(Array.from({ length: WORKERS }, worker));

		const report = { startedAt, ms: Date.now() - startedAt, eligible: symbols.length, read, failed };
		console.log(
			`[screener] column pass: ${read} read, ${failed} failed of ${symbols.length} over $10B in ${(report.ms / 1000).toFixed(0)}s; ${this.#rows.size} held`
		);
		return (this.#last = report);
	}

	stop(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#started = false;
	}
}

/** How long to wait before asking again, when `e` is Nasdaq refusing; otherwise undefined. */
function refusalWait(e: unknown): number | undefined {
	if (e instanceof GateClosed) return Math.max(1_000, e.refusal.until - Date.now());
	if (e instanceof UpstreamError && (e.status === 403 || e.status === 429)) return REFUSED_WAIT_MS;
	return undefined;
}

const warmer = new Warmer();
const testing = typeof process !== 'undefined' && !!process.env.VITEST;

/** Starts the hourly passes. Idempotent; `hooks.server.ts` calls it at boot. */
export function start(): void {
	if (!testing) warmer.start();
}

export function columns(symbol: string): ScreenRow | undefined {
	return warmer.row(symbol);
}

export function status(): WarmerStatus {
	return warmer.status();
}

/** One listing's columns, read now and not held: `scripts/api-check.mjs`'s probe. */
export async function readColumns(symbol: string): Promise<ScreenRow | null> {
	const bench = await nasdaq.bars(BENCHMARK, HISTORY_DAYS).catch(() => [] as nasdaq.Bar[]);
	return loadRow(symbol, bench);
}

/**
 * One listing's columns, read now. Throws when Nasdaq refused every read — an
 * outage, not a name with no columns — so the warmer keeps the last row.
 */
async function loadRow(symbol: string, bench: nasdaq.Bar[]): Promise<ScreenRow | null> {
	const sym = symbol.toUpperCase();

	{
		const settled = await Promise.allSettled([
			nasdaq.valuation(sym),
			nasdaq.summary(sym),
			nasdaq.targets(sym),
			nasdaq.bars(sym, HISTORY_DAYS),
			cboe.quote(sym)
		]);

		// Nasdaq refused every read: an outage, not a name with no columns.
		const fromNasdaq = settled.slice(0, 4);
		if (fromNasdaq.every((r) => r.status === 'rejected')) {
			throw (fromNasdaq[0] as PromiseRejectedResult).reason;
		}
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
		 * The store's price — the regular session's, the one the screener shows —
		 * or the last daily close. It is here only to feed the P/E fallback
		 * below; Cboe's quote is read for its implied vol alone.
		 */
		const px = price(sym)?.px ?? closes.at(-1);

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
	}
}
