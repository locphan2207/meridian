import type { ApiScreenRow, ScreenColumn } from '$lib/data/api';
import { cap as formatUnits, direction, NONE, numOr, pctOr } from './format';
import { consensusRank, mobileMetricLabel } from './marketScreen';

/**
 * A screener row as the table, the search box and the rail draw it.
 *
 * The query — filters, sort, paging, which filter emptied a result — runs on
 * the server over every listing (`domain/marketScreen.ts`); what arrives is a
 * page of `ApiScreenRow`s, and this is their display shape. Every field past
 * the identity is optional for the reason the wire gives: a name the price
 * store has not priced has no `px`, and the per-company columns exist only for
 * listings the column warmer reads. Absent is drawn as a dash, never a zero.
 *
 * ## What this used to be
 *
 * A module-level constant over a sixty-name fixture, then the 250 largest
 * listings filtered in the browser, with four columns once hashed from the
 * ticker string. Neither could find a mid-cap.
 */

/** The Today column's value: the day's move, nudged by RSI and consensus. */
export type Today = 'UP' | 'DOWN' | 'MIXED';

/** The Today column's words, as the cell and the filter token write them. */
export const TODAY_WORD: Readonly<Record<Today, string>> = { UP: 'Up', DOWN: 'Down', MIXED: 'Mixed' };

export interface ScreenerName {
	sym: string;
	name: string;
	sector: string;
	industry?: string;
	exchange?: ApiScreenRow['exchange'];
	country?: string;
	/** Market cap in whole currency units — see `format.cap`, not `marketCap`. */
	cap?: number;
	px?: number;
	pct?: number;
	pe?: number;
	/** Dividend yield, percent. */
	dy?: number;
	beta?: number;
	rsi?: number;
	/** 5-session return minus SPY, percent. */
	rel5d?: number;
	cons?: string;
	/** 0–3, ranking the consensus word for the colour ramp. */
	ci?: number;
	today?: Today;
}

export function toRow(row: ApiScreenRow): ScreenerName {
	return {
		sym: row.symbol,
		name: row.name,
		sector: row.sector,
		industry: row.industry,
		exchange: row.exchange,
		country: row.country,
		cap: row.marketCap,
		px: row.px,
		pct: row.pct,
		pe: row.peTTM,
		dy: row.dividendYield,
		beta: row.beta,
		rsi: row.rsi14,
		rel5d: row.relative5d,
		cons: row.consensus,
		ci: consensusRank(row.consensus),
		today: row.today
	};
}

/**
 * Market cap for display, from whole units.
 *
 * Delegates to `format.cap` rather than doing its own arithmetic, so the
 * screener and the drawer round a trillion the same way.
 */
export function formatCap(units: number | undefined): string {
	return formatUnits(units);
}

export interface ScreenerHeaderCopy {
	sentence: string;
	note?: string;
}

/**
 * Header sentence and baseline note for `/screener`.
 *
 * Omits the trailing period on `sentence` whenever `note` follows on the same
 * baseline so the header never reads `"All 5,273 US common-stock listings. sorted by..."`.
 */
export function screenerHeaderCopy(input: {
	universe: number;
	total: number;
	filterCount: number;
	sortLabel: string;
	sortedOver?: number;
}): ScreenerHeaderCopy {
	const fmt = (x: number) => x.toLocaleString('en-US');
	const of = input.filterCount > 0 ? `of ${fmt(input.universe)} US common-stock listings` : '';
	const sorted =
		input.sortedOver !== undefined
			? `sorted by ${input.sortLabel} across the ${fmt(input.sortedOver)} that have one`
			: '';
	const note =
		[of, sorted].filter(Boolean).join(' · ') || undefined;

	const lead =
		input.filterCount === 0
			? `All ${fmt(input.universe)} US common-stock listings`
			: `${fmt(input.total)} ${input.total === 1 ? 'name matches' : 'names match'} ${input.filterCount === 1 ? 'your filter' : 'your filters'}`;

	return {
		sentence: note ? lead : `${lead}.`,
		note: note ? (of ? note : `· ${note}`) : undefined
	};
}

/** One active hidden metric formatted for a mobile screener row's sub-line (#458). */
export interface MobileMetric {
	column: ScreenColumn;
	label: string;
	value: string;
	/** True when the row has no reading for this column (rendered as `—`). */
	absent: boolean;
	/** Numeric measurements take `--font-num`; words take `--font-ui`. */
	numeric: boolean;
	/** Price-move ink (`--up-text` / `--down-text`) for directional columns only. */
	dir?: 'up' | 'down';
}

/**
 * Formats one column of a `ScreenerName` for the phone sub-line, using the
 * same formatting and absent-means-absent rules as the desktop cells.
 */
export function formatMobileMetric(row: ScreenerName, column: ScreenColumn): MobileMetric {
	const label = mobileMetricLabel(column);
	switch (column) {
		case 'cap':
			return { column, label, value: formatCap(row.cap), absent: row.cap === undefined, numeric: true };
		case 'pe':
			return { column, label, value: numOr(row.pe, 1), absent: row.pe === undefined, numeric: true };
		case 'dy':
			return {
				column,
				label,
				value: row.dy === undefined ? NONE : `${row.dy.toFixed(2)}%`,
				absent: row.dy === undefined,
				numeric: true
			};
		case 'rsi':
			return {
				column,
				label,
				value: row.rsi === undefined ? NONE : row.rsi.toFixed(0),
				absent: row.rsi === undefined,
				numeric: true
			};
		case 'beta':
			return { column, label, value: numOr(row.beta, 2), absent: row.beta === undefined, numeric: true };
		case 'rel5d':
			return {
				column,
				label,
				value: pctOr(row.rel5d),
				absent: row.rel5d === undefined,
				numeric: true,
				dir: row.rel5d === undefined ? undefined : direction(row.rel5d)
			};
		case 'cons':
			return { column, label, value: row.cons ?? NONE, absent: !row.cons, numeric: false };
		case 'today':
			return {
				column,
				label,
				value: row.today ? TODAY_WORD[row.today] : NONE,
				absent: !row.today,
				numeric: false,
				dir: row.today === 'UP' ? 'up' : row.today === 'DOWN' ? 'down' : undefined
			};
		case 'sector':
			return { column, label, value: row.sector || NONE, absent: !row.sector, numeric: false };
		case 'industry':
			return { column, label, value: row.industry || NONE, absent: !row.industry, numeric: false };
		case 'exchange':
			return { column, label, value: row.exchange ?? NONE, absent: !row.exchange, numeric: false };
		case 'country':
			return { column, label, value: row.country || NONE, absent: !row.country, numeric: false };
		case 'px':
			return { column, label, value: numOr(row.px), absent: row.px === undefined, numeric: true };
		case 'pct':
			return {
				column,
				label,
				value: pctOr(row.pct),
				absent: row.pct === undefined,
				numeric: true,
				dir: row.pct === undefined ? undefined : direction(row.pct)
			};
		case 'sym':
			return { column, label, value: row.sym || NONE, absent: !row.sym, numeric: false };
		case 'name':
			return { column, label, value: row.name || NONE, absent: !row.name, numeric: false };
	}
}
