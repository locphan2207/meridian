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
 * listing over **$2B** (`COLUMN_FLOOR`, the owner's decision of 5 November
 * 2026, down from $10B; 2,013 names on that day), and held in memory.
 * Below the floor the columns are absent — never zero — and the screen says
 * how many names a filter on them could not check. There are no on-demand
 * reads for small names: that is the one path where load would grow with
 * readers.
 *
 * A pass reads the names largest first, one starting every `NAME_MS` and at
 * most `WORKERS` in flight. Each request goes through Nasdaq's one gate
 * (`http.ts`) like every other read; the warmer's own pace is what keeps it
 * from taking the gate's spare capacity from readers — unpaced it took all of
 * it. The floor moved and the pace did not, so a pass is longer: measured on
 * 5 November 2026, 2,013 names in 4,026 seconds, 67 minutes. Passes start every `PASS_MS`, ninety minutes,
 * which leaves the gate a stretch of every cycle with no warmer in it. During
 * a gate cool-down the pass waits for it to end rather than spending its
 * names on refusals. A name whose reads fail keeps its last row — this
 * process's or the saved table's — and is asked again next pass.
 *
 * ## What a pass costs
 *
 * A name is eight requests the first time — Nasdaq's asset-class, summary,
 * three valuation and two analyst reads, and its daily bars — and Cboe's
 * quote. The fundamentals among them are six-hour figures, and the warmer
 * keeps them for six hours itself (`fundamentalsFresh`) rather than leaving
 * that to `cache.ts`: the shared cache holds 2,000 entries, and the warmer
 * alone needs five a name, so the cache had always evicted them before the
 * next pass asked. A pass inside those six hours is a name's daily bars, the
 * asset-class read beneath them, and Cboe's quote.
 *
 * Measured on 5 November 2026, during the session: a cold pass was 8 Nasdaq
 * requests a name, 16,030 in 67 minutes, ~4.0 a second, and Cboe's ~0.5; a
 * pass inside six hours was 2 Nasdaq requests a name, ~1.0 a second. The
 * fundamentals come due every fourth or fifth pass, so a day of sixteen
 * passes is ~103,000–113,000 Nasdaq requests — computed from those rates.
 * (The old hourly passes over ~920 names, whose fundamentals the cache had
 * always evicted, came to ~177,000.) The price store's sweeps, beside it,
 * were ~3.3 a second in the session.
 *
 * ## The backup
 *
 * Memory is the working copy, and it used to be the only one, so every
 * release, reboot or crash meant an hour of dashes. After each pass the whole
 * table is written to the market-data store (`history/ports.ts`
 * `ScreenColumnsHistory`, on the same driver as the other stored datasets) as
 * one packed document, `screenColumns/latest`; on start the warmer loads it
 * before its first pass, so the columns are back within seconds and the pass
 * that follows keeps the fundamentals it finds there. Each row keeps its own
 * read time, and one older than seven days is dropped on load. A failed or
 * empty load is a cold start, logged and never fatal; a failed save is
 * logged and the next pass saves again. The shape and its measured size are
 * in `domain/screenColumns.ts`. On the memory driver the backup lives as long
 * as the process does, which is to say a restart starts cold — allowed in
 * production, as for the other datasets, since nothing here is anyone's.
 *
 * ## Why not just call `market.company()`
 *
 * That composition fetches the full Cboe option chain — 1.6 MB for a liquid
 * name — to derive positioning. So this reads the cheap half deliberately:
 * Cboe's quote endpoint for its 30-day implied volatility alone (`cboe.iv30`,
 * 520 bytes; IV stays on Cboe, no Cboe price), plus the small Nasdaq documents.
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
import { fundamentalsFresh, type ColumnRow, type ColumnTable } from '$lib/domain/screenColumns';
import {
	alignClosings,
	beta as computeBeta,
	percentileRank,
	returns,
	rollingVol,
	trailingReturn
} from '$lib/domain/stats';
import { GateClosed } from './gate';
import { screenColumnsHistory } from './history/drivers';
import { UpstreamError } from './http';
import { price, ready } from './prices';
import * as cboe from './sources/cboe';
import * as nasdaq from './sources/nasdaq';
import { dailyBars } from './splits';
import { BENCHMARK } from './tape';

/** One listing's columns, with when they were read (`domain/screenColumns.ts`). */
export type ScreenRow = ColumnRow;

/** Listings over this market cap have their per-company columns read. */
export const COLUMN_FLOOR = 2e9;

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
/**
 * A pass starts this long after the last one started, or at once if it ran
 * longer. A pass over the ~2,000 names over `COLUMN_FLOOR` at `NAME_MS` is
 * a little over an hour; ninety minutes leaves the gate a stretch of every
 * cycle with no warmer in it.
 */
const PASS_MS = 90 * 60_000;
/** After a refusal that is not a cool-down the gate can name, wait this long. */
const REFUSED_WAIT_MS = 30_000;

export interface PassReport {
	startedAt: number;
	ms: number;
	eligible: number;
	read: number;
	failed: number;
}

/** What the warmer put back from the saved table when it started. */
export interface RestoreReport {
	/** When the table was saved: the end of the pass that wrote it. */
	savedAt: number;
	rows: number;
	/** How long the load took. */
	ms: number;
}

export interface WarmerStatus {
	floor: number;
	eligible: number;
	warmed: number;
	running: boolean;
	/** The name the running pass has reached, of `eligible`. */
	progress?: number;
	last?: PassReport;
	restored?: RestoreReport;
}

class Warmer {
	/** One name starts at most this often; a test passes 0. */
	constructor(readonly nameMs = NAME_MS) {}

	#rows = new Map<string, ScreenRow>();
	#eligible = 0;
	#progress: number | undefined;
	#running: Promise<PassReport> | undefined;
	#last: PassReport | undefined;
	#restored: RestoreReport | undefined;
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
			...(this.#last ? { last: this.#last } : {}),
			...(this.#restored ? { restored: this.#restored } : {})
		};
	}

	start(): void {
		if (this.#started) return;
		this.#started = true;
		// The saved table first, which costs Nasdaq nothing; then the first
		// pass, after the store's first fast sweep, so boot's two scheduled
		// loads do not meet at the gate.
		void this.restore()
			.then(() => ready())
			.then(() => this.#loop());
	}

	/**
	 * Puts the saved table back, before any pass has run. Never throws: a
	 * failed or empty load is a cold start, logged, as it was before there was
	 * a backup. A row a pass has already read is not overwritten.
	 */
	async restore(): Promise<RestoreReport | undefined> {
		const began = Date.now();
		let table: ColumnTable | null;
		try {
			table = await screenColumnsHistory().load(began);
		} catch (e) {
			console.warn(`[screener] saved columns unreadable, starting cold: ${e instanceof Error ? e.message : e}`);
			return undefined;
		}
		if (!table) {
			console.log('[screener] no saved columns to restore, starting cold');
			return undefined;
		}
		// Saved under a lower floor, the table holds names this floor does not
		// read; the first pass's roster drops them. Under a higher one it holds
		// fewer than are eligible, and the pass reads the rest.
		for (const row of table.rows) if (!this.#rows.has(row.symbol)) this.#rows.set(row.symbol, row);
		if (!this.#eligible) this.#eligible = table.eligible;
		const report = { savedAt: table.savedAt, rows: table.rows.length, ms: Date.now() - began };
		console.log(
			`[screener] restored ${report.rows} column rows saved ${((began - report.savedAt) / 60_000).toFixed(0)} min ago, in ${report.ms}ms`
		);
		return (this.#restored = report);
	}

	/** Writes the table to the store. Never throws: a failed save is logged, and the next pass saves again. */
	async #save(eligible: number): Promise<void> {
		if (!this.#rows.size) return;
		const began = Date.now();
		try {
			const { parts, bytes } = await screenColumnsHistory().save({
				savedAt: began,
				floor: COLUMN_FLOOR,
				eligible,
				rows: [...this.#rows.values()]
			});
			console.log(
				`[screener] saved ${this.#rows.size} column rows, ${bytes} bytes in ${parts} document${parts === 1 ? '' : 's'}, in ${Date.now() - began}ms`
			);
		} catch (e) {
			console.warn(`[screener] column save failed: ${e instanceof Error ? e.message : e}`);
		}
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
		const bench = await dailyBars(BENCHMARK, HISTORY_DAYS).catch(() => [] as nasdaq.Bar[]);

		let next = 0;
		let read = 0;
		let failed = 0;
		let due = Date.now();
		const worker = async () => {
			while (next < symbols.length) {
				const sym = symbols[next++];
				const wait = due - Date.now();
				due = Math.max(Date.now(), due) + this.nameMs;
				if (wait > 0) await new Promise((r) => setTimeout(r, wait).unref?.());
				this.#progress = next;
				for (;;) {
					try {
						const row = await loadRow(sym, bench, this.#rows.get(sym));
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
			`[screener] column pass: ${read} read, ${failed} failed of ${symbols.length} over $${COLUMN_FLOOR / 1e9}B in ${(report.ms / 1000).toFixed(0)}s; ${this.#rows.size} held`
		);
		this.#last = report;
		await this.#save(symbols.length);
		return report;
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

export { Warmer };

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
	const bench = await dailyBars(BENCHMARK, HISTORY_DAYS).catch(() => [] as nasdaq.Bar[]);
	return loadRow(symbol, bench);
}

/**
 * One listing's columns, read now. Throws when Nasdaq refused every read — an
 * outage, not a name with no columns — so the warmer keeps the last row.
 */
async function loadRow(
	symbol: string,
	bench: nasdaq.Bar[],
	prior?: ScreenRow
): Promise<ScreenRow | null> {
	const sym = symbol.toUpperCase();
	const now = Date.now();
	/*
	 * Fundamentals read in full in the last six hours — this process's, or the
	 * saved table's — are kept rather than read again: they are the same
	 * figures Nasdaq would answer (`domain/screenColumns.ts`). A pass after the
	 * first then costs a name its daily bars (two Nasdaq requests, with the
	 * asset-class read) and Cboe's quote.
	 */
	const keep = fundamentalsFresh(prior, now) ? prior : undefined;

	{
		const settled = await Promise.allSettled([
			keep ? Promise.resolve(null) : nasdaq.valuation(sym),
			keep ? Promise.resolve(null) : nasdaq.summary(sym),
			keep ? Promise.resolve(null) : nasdaq.targets(sym),
			dailyBars(sym, HISTORY_DAYS),
			cboe.iv30(sym)
		]);

		// Nasdaq refused every read it was asked for: an outage, not a name
		// with no columns.
		const fromNasdaq = keep ? settled.slice(3, 4) : settled.slice(0, 4);
		if (fromNasdaq.every((r) => r.status === 'rejected')) {
			throw (fromNasdaq[0] as PromiseRejectedResult).reason;
		}
		const ok = <T>(r: PromiseSettledResult<T>): T | undefined =>
			r.status === 'fulfilled' ? (r.value ?? undefined) : undefined;

		const valuation = ok(settled[0] as PromiseSettledResult<nasdaq.NasdaqValuation | null>);
		const summary = ok(settled[1] as PromiseSettledResult<nasdaq.NasdaqSummary | null>);
		const targets = ok(settled[2] as PromiseSettledResult<nasdaq.NasdaqTargets | null>);
		const history = ok(settled[3] as PromiseSettledResult<nasdaq.Bar[]>) ?? [];
		const iv30 = ok(settled[4] as PromiseSettledResult<number | undefined>);
		// All three answered — a `null` is "nobody has this", an answer too.
		const fundamentalsRead = !keep && settled.slice(0, 3).every((r) => r.status === 'fulfilled');

		// Nothing at all came back for this ticker.
		if (!keep && !valuation && !summary && !targets && !history.length) return null;
		if (keep && !history.length) return null;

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
		const volHistory = rollingVol(closes, 30);
		const ivRank =
			iv30 !== undefined && volHistory.length >= 30
				? percentileRank(iv30, volHistory)
				: undefined;

		/* Beta and relative strength, on the sessions the two series share. */
		const aligned = alignClosings(history, bench);
		const own5 = trailingReturn(aligned.a, 5);
		const bench5 = trailingReturn(aligned.b, 5);

		const fundamentals: Partial<ScreenRow> = keep
			? {
					fundamentalsAt: keep.fundamentalsAt,
					peTTM: keep.peTTM,
					dividendYield: keep.dividendYield,
					consensus: keep.consensus,
					analystCount: keep.analystCount
				}
			: {
					...(fundamentalsRead ? { fundamentalsAt: now } : {}),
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
					consensus: targets?.consensus,
					analystCount: targets?.analystCount
				};

		return defined({
			symbol: sym,
			at: now,
			...fundamentals,
			beta: computeBeta(returns(aligned.a), returns(aligned.b)),
			rsi14,
			ivRank,
			relative5d: own5 !== undefined && bench5 !== undefined ? own5 - bench5 : undefined
		} satisfies ScreenRow);
	}
}

/** The row without its `undefined` keys: absent is a missing key, as the wire has it. */
function defined(row: ScreenRow): ScreenRow {
	return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as ScreenRow;
}
