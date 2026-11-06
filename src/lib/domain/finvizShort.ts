/**
 * The daily finviz scrape, read back: each listing's short interest, keyed by
 * the app's own spelling of its symbol.
 *
 * finviz is the source of truth for short interest (owner, 6 November 2026):
 * the shares short, Short Float, Short Ratio (days to cover) and the float it
 * is a percentage of, as its quote page printed them on the morning the daily
 * scrape (`domain/scrape.ts`, target `finviz-short`) read it. No keyless
 * source publishes a float, and one source for the level, the percentage and
 * the days means the three cannot be from different reports.
 *
 * finviz prints neither FINRA's settlement date nor the change since the
 * previous report. Nasdaq's short-interest table carries both, and they are
 * kept — but only when Nasdaq's shares short are finviz's within
 * `SAME_REPORT_TOLERANCE`, i.e. the same report (`sameReport`). Otherwise
 * neither is shown, so one report's date is never printed beside another's
 * number.
 *
 * `server/shortFloat.ts` holds the index in memory, loaded on start and after
 * each run, never on a request. Everything here is pure: which parts make a
 * complete run, how a printed figure becomes a number, which key a row is
 * filed under, whether a row is still young enough to show, and whether
 * Nasdaq's report is the one finviz printed.
 *
 * Absent means absent: a page that failed, a field finviz printed as `-`, a
 * figure that does not parse, and a run more than `MAX_AGE_DAYS` old are all
 * no figure — never a zero. A row with no shares short is no short interest.
 */

import { easternDate } from './extendedBasis';
import { spellSymbol, type FieldValue, type ScrapeHeader, type ScrapePart, type ScrapeResult } from './scrape';

/** The target in `scrape/targets.json` this reads. */
export const FINVIZ_SHORT_TARGET = 'finviz-short';

/** A run older than this is not shown: the short has moved on. */
export const MAX_AGE_DAYS = 7;

/** One listing's figures, as finviz printed them on the morning they were read. */
export interface FinvizShort {
	/** Short Interest, a share count. */
	shortShares?: number;
	/** Short Float, in percent: `17.26` for `"17.26%"`. */
	shortFloatPct?: number;
	/** Short Ratio: days to cover, `6.53`. */
	shortRatio?: number;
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

/** A plain decimal as finviz prints it — `"6.53"` — as `6.53`. Anything else is `undefined`. */
export function parseDecimal(v: FieldValue | undefined): number | undefined {
	if (typeof v !== 'string') return undefined;
	const m = /^(\d+(?:\.\d+)?)$/.exec(v.trim().replace(/,/g, ''));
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

/** One page's figures, or `undefined` when it failed or carried none. */
export function rowOf(r: ScrapeResult): FinvizShort | undefined {
	if (r.error || !r.fields) return undefined;
	const shortShares = parseCount(r.fields.shortInterest);
	const shortFloatPct = parsePercent(r.fields.shortFloat);
	const shortRatio = parseDecimal(r.fields.shortRatio);
	const floatShares = parseCount(r.fields.sharesFloat);
	if ([shortShares, shortFloatPct, shortRatio, floatShares].every((v) => v === undefined)) return undefined;
	return {
		...(shortShares !== undefined ? { shortShares } : {}),
		...(shortFloatPct !== undefined ? { shortFloatPct } : {}),
		...(shortRatio !== undefined ? { shortRatio } : {}),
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

/** What the wire carries for one name from finviz: the figures, their source and the day they were read. */
export interface ShortFigures {
	shares: number;
	percentOfFloat?: number;
	floatShares?: number;
	daysToCover?: number;
	source: 'finviz';
	/** `YYYY-MM-DD`, New York's date of the page's read. */
	asOf: string;
}

/**
 * One symbol's short interest, or `undefined` when there is none to show: no
 * index, no row, no shares short on the row, or a run more than
 * `MAX_AGE_DAYS` before `now`.
 */
export function shortFor(index: FinvizShortIndex | undefined, symbol: string, now: number): ShortFigures | undefined {
	if (!index) return undefined;
	const finished = Date.parse(index.finishedAt);
	if (!Number.isFinite(finished) || now - finished > MAX_AGE_DAYS * 86_400_000) return undefined;
	const row = index.rows.get(symbolKey(symbol));
	if (!row || row.shortShares === undefined) return undefined;
	const at = new Date(row.fetchedAt);
	if (!Number.isFinite(at.getTime())) return undefined;
	return {
		shares: row.shortShares,
		...(row.shortFloatPct !== undefined ? { percentOfFloat: row.shortFloatPct } : {}),
		...(row.floatShares !== undefined ? { floatShares: row.floatShares } : {}),
		...(row.shortRatio !== undefined ? { daysToCover: row.shortRatio } : {}),
		source: 'finviz',
		asOf: easternDate(at)
	};
}

/**
 * How far apart finviz's and Nasdaq's shares short may be and still be one
 * report, as a fraction of finviz's. finviz prints `164.11M`, two decimals at
 * the scale, so the printing alone is under a tenth of this; a different
 * report is almost always further apart than a percent.
 */
export const SAME_REPORT_TOLERANCE = 0.01;

/** The two facts kept from Nasdaq's short-interest report. */
export interface ReportFacts {
	settlementDate?: string;
	changePct?: number;
}

/**
 * Nasdaq's settlement date and change since the previous report, when its
 * shares short are finviz's within `SAME_REPORT_TOLERANCE` — the same FINRA
 * report — and nothing otherwise, so a date is never paired with another
 * report's number. Each fact absent stays absent.
 */
export function sameReport(
	finvizShares: number,
	nasdaq: { shares: number; settlementDate?: string; changePct?: number } | null | undefined
): ReportFacts {
	if (!nasdaq || !(finvizShares > 0) || !Number.isFinite(nasdaq.shares)) return {};
	if (Math.abs(nasdaq.shares - finvizShares) > finvizShares * SAME_REPORT_TOLERANCE) return {};
	return {
		...(nasdaq.settlementDate ? { settlementDate: nasdaq.settlementDate } : {}),
		...(nasdaq.changePct !== undefined && Number.isFinite(nasdaq.changePct) ? { changePct: nasdaq.changePct } : {})
	};
}
