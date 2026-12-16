import type { ApiScreenRow } from '$lib/data/api';
import { cap as formatUnits } from './format';
import { consensusRank } from './marketScreen';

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
	/** Market cap in whole currency units — see `format.cap`, not `marketCap`. */
	cap?: number;
	px?: number;
	pct?: number;
	pe?: number;
	/** Dividend yield, percent. */
	dy?: number;
	rsi?: number;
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
		cap: row.marketCap,
		px: row.px,
		pct: row.pct,
		pe: row.peTTM,
		dy: row.dividendYield,
		rsi: row.rsi14,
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
