/**
 * The daily finviz scrape, read back: each listing's Short Float and float,
 * keyed by the app's own spelling of its symbol.
 *
 * Short interest is Nasdaq's (FINRA's twice-monthly report) and the share
 * count under `percentOfShares` is the filer's, but a percent of *float* —
 * the figure other sites quote — needs a float, and no keyless source
 * publishes one. finviz prints both on its quote page, and the daily scrape
 * (`domain/scrape.ts`, target `finviz-short`) keeps this morning's copy. So
 * the float and its percentage are finviz's, labelled as finviz's with the
 * date they were read (owner, 6 November 2026); the shares short stay
 * Nasdaq's.
 *
 * `server/shortFloat.ts` holds the index in memory, loaded on start and after
 * each run, never on a request. Everything here is pure: which parts make a
 * complete run, how a printed figure becomes a number, which key a row is
 * filed under, and whether a row is still young enough to show.
 *
 * Absent means absent: a page that failed, a field finviz printed as `-`, a
 * figure that does not parse, and a run more than `MAX_AGE_DAYS` old are all
 * no figure — never a zero.
 */

import { easternDate } from './extendedBasis';
import { spellSymbol, type FieldValue, type ScrapeHeader, type ScrapePart, type ScrapeResult } from './scrape';

/** The target in `scrape/targets.json` this reads. */
export const FINVIZ_SHORT_TARGET = 'finviz-short';

/** A run older than this is not shown: the float has moved on. */
export const MAX_AGE_DAYS = 7;

/** One listing's figures, as finviz printed them on the morning they were read. */
export interface FinvizShort {
	/** Short Float, in percent: `17.26` for `"17.26%"`. */
	shortFloatPct?: number;
	/** Shs Float, a share count. */
	floatShares?: number;
	/** When this page was read, ISO. */
	fetchedAt: string;
}

export interface FinvizShortIndex {
	runDate: string;
	finishedAt: string;
	rows: Map<string, FinvizShort>;
}

/**
 * The results of the run a header names, or `null` when that run is not
 * whole: no header, a part missing, or a part another run wrote (a run that
 * died part-way overwrote some of the previous run's parts and wrote no
 * header of its own). Exactly parts `0 … header.parts − 1`, in order.
 */
export function completeRun(
	header: ScrapeHeader | null | undefined,
	parts: readonly (ScrapePart | null | undefined)[]
): ScrapeResult[] | null {
	if (!header) return null;
	const byNumber = new Map<number, ScrapePart>();
	for (const p of parts) if (p) byNumber.set(p.part, p);
	const results: ScrapeResult[] = [];
	for (let n = 0; n < header.parts; n++) {
		const p = byNumber.get(n);
		if (!p || p.targetId !== header.targetId || p.runDate !== header.runDate || p.startedAt !== header.startedAt) {
			return null;
		}
		results.push(...p.results);
	}
	return results;
}

const SCALE: Record<string, number> = { '': 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

/**
 * A count as finviz prints it — `"950.54M"`, `"23.19B"`, `"1.46B"`, `"812K"`,
 * `"1,234"` — as a number. Anything else is `undefined`: `-`, an empty cell,
 * a negative, junk.
 */
export function parseCount(v: FieldValue | undefined): number | undefined {
	if (typeof v !== 'string') return undefined;
	const m = /^(\d+(?:\.\d+)?)\s*([KMBT]?)$/i.exec(v.trim().replace(/,/g, ''));
	if (!m) return undefined;
	// Rounded at the scale's own precision so 950.54M is 950_540_000, not 950_539_999.99.
	const n = Math.round(Number(m[1]) * SCALE[m[2].toUpperCase()]);
	return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** A percentage as finviz prints it — `"17.26%"` — as `17.26`. Anything else is `undefined`. */
export function parsePercent(v: FieldValue | undefined): number | undefined {
	if (typeof v !== 'string') return undefined;
	const m = /^(\d+(?:\.\d+)?)\s*%$/.exec(v.trim());
	if (!m) return undefined;
	const n = Number(m[1]);
	return Number.isFinite(n) ? n : undefined;
}

/**
 * The key a symbol is filed and looked up under: the class separator written
 * `.`, the app's own spelling (`BRK.B`). The roster writes `BRK/B`, finviz
 * `BRK-B` and a reader's URL either `BRK.B` or `BRK-B`; all four meet here,
 * by the same rule the scrape used to spell them (`spellSymbol`).
 */
export const symbolKey = (symbol: string) => spellSymbol(symbol.trim(), '.');

/** One page's figures, or `undefined` when it failed or carried neither. */
export function rowOf(r: ScrapeResult): FinvizShort | undefined {
	if (r.error || !r.fields) return undefined;
	const shortFloatPct = parsePercent(r.fields.shortFloat);
	const floatShares = parseCount(r.fields.sharesFloat);
	if (shortFloatPct === undefined && floatShares === undefined) return undefined;
	return {
		...(shortFloatPct !== undefined ? { shortFloatPct } : {}),
		...(floatShares !== undefined ? { floatShares } : {}),
		fetchedAt: r.fetchedAt
	};
}

/** A complete run's rows by symbol key. A page with no symbol is not a listing's and is left out. */
export function indexRun(header: ScrapeHeader, results: readonly ScrapeResult[]): FinvizShortIndex {
	const rows = new Map<string, FinvizShort>();
	for (const r of results) {
		if (!r.symbol) continue;
		const row = rowOf(r);
		if (row) rows.set(symbolKey(r.symbol), row);
	}
	return { runDate: header.runDate, finishedAt: header.finishedAt, rows };
}

/** What the wire carries for one name: the figures, their source and the day they were read. */
export interface FloatFigures {
	percentOfFloat?: number;
	floatShares?: number;
	floatSource: 'finviz';
	/** `YYYY-MM-DD`, New York's date of the page's read. */
	floatAsOf: string;
}

/**
 * One symbol's figures, or `undefined` when there are none to show: no index,
 * no row, or a run more than `MAX_AGE_DAYS` before `now`.
 */
export function floatFor(index: FinvizShortIndex | undefined, symbol: string, now: number): FloatFigures | undefined {
	if (!index) return undefined;
	const finished = Date.parse(index.finishedAt);
	if (!Number.isFinite(finished) || now - finished > MAX_AGE_DAYS * 86_400_000) return undefined;
	const row = index.rows.get(symbolKey(symbol));
	if (!row) return undefined;
	const at = new Date(row.fetchedAt);
	if (!Number.isFinite(at.getTime())) return undefined;
	return {
		...(row.shortFloatPct !== undefined ? { percentOfFloat: row.shortFloatPct } : {}),
		...(row.floatShares !== undefined ? { floatShares: row.floatShares } : {}),
		floatSource: 'finviz',
		floatAsOf: easternDate(at)
	};
}
