import { DB } from '$lib/data/mock/db';
import { UNIVERSE } from '$lib/data/mock/universe';
import {
	CONSENSUS,
	consensusIndex,
	derivedIvRank,
	derivedPe,
	derivedPrice,
	derivedRsi,
	derivedYield
} from './symbolHash';

export type Verdict = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export interface ScreenerName {
	sym: string;
	name: string;
	sector: string;
	/** Market cap in $B. */
	cap: number;
	pct: number;
	px: number;
	pe: number;
	/** Dividend yield, percent. */
	dy: number;
	rsi: number;
	ivr: number;
	cons: string;
	/** Index into CONSENSUS — drives the colour ramp. */
	ci: number;
	verdict: Verdict;
	/** Whether the terminal has full data for this name. */
	covered: boolean;
}

export type SortKey = keyof Pick<
	ScreenerName,
	'sym' | 'sector' | 'px' | 'pct' | 'cap' | 'pe' | 'dy' | 'rsi' | 'ivr' | 'cons' | 'verdict'
>;

export type MoveFilter = 'All' | 'Up' | 'Down' | 'Big';
export type SizeFilter = 'All' | 'Mega' | 'Large' | 'Mid';
export type SignalFilter = 'All' | 'Bullish' | 'Bearish' | 'Neutral';

export interface Filters {
	sector: string;
	move: MoveFilter;
	size: SizeFilter;
	signal: SignalFilter;
}

/**
 * The full universe with every metric resolved — modelled where we have data,
 * hashed where we don't. Built once: nothing here depends on filter state.
 */
export const SCREENER_UNIVERSE: ScreenerName[] = UNIVERSE.flatMap(([sector, names]) =>
	names.map(([sym, cap, pct]): ScreenerName => {
		const modelled = DB[sym];
		const ci = consensusIndex(sym);
		const rsi = derivedRsi(sym);

		// A name is bullish only if it's moving up, not already overbought, and
		// the street likes it; bearish needs the move plus one of the two
		// negatives. Everything else is neutral.
		const verdict: Verdict =
			pct >= 0.5 && rsi < 70 && ci <= 1
				? 'BULLISH'
				: pct <= -0.5 && (rsi > 68 || ci >= 2)
					? 'BEARISH'
					: 'NEUTRAL';

		return {
			sym,
			sector,
			cap,
			pct,
			rsi,
			ci,
			verdict,
			cons: CONSENSUS[ci],
			covered: Boolean(modelled),
			name: modelled ? modelled.name : sym,
			px: modelled ? modelled.px : derivedPrice(sym),
			pe: modelled ? modelled.pe : derivedPe(sym),
			dy: modelled && modelled.div !== '—' ? parseFloat(modelled.div) : derivedYield(sym),
			ivr: derivedIvRank(sym)
		};
	})
);

/** Filters are single-select per group and combine with AND. */
export function matches(row: ScreenerName, filters: Filters): boolean {
	return (
		matchesSector(row, filters.sector) &&
		matchesMove(row, filters.move) &&
		matchesSize(row, filters.size) &&
		matchesSignal(row, filters.signal)
	);
}

const matchesSector = (r: ScreenerName, f: string) => f === 'All' || r.sector === f;

const matchesMove = (r: ScreenerName, f: MoveFilter) =>
	f === 'All' ||
	(f === 'Up' ? r.pct > 0 : f === 'Down' ? r.pct < 0 : Math.abs(r.pct) >= 1.5);

const matchesSize = (r: ScreenerName, f: SizeFilter) =>
	f === 'All' ||
	(f === 'Mega' ? r.cap >= 500 : f === 'Large' ? r.cap >= 120 && r.cap < 500 : r.cap < 120);

const matchesSignal = (r: ScreenerName, f: SignalFilter) =>
	f === 'All' || r.verdict === f.toUpperCase();

const STRING_KEYS = new Set<SortKey>(['sym', 'sector', 'cons', 'verdict']);

export function isStringKey(key: SortKey): boolean {
	return STRING_KEYS.has(key);
}

/** First click sorts descending for numbers, ascending for strings. */
export function initialDirection(key: SortKey): 1 | -1 {
	return isStringKey(key) ? 1 : -1;
}

export function screen(filters: Filters, sort: SortKey, dir: 1 | -1): ScreenerName[] {
	return SCREENER_UNIVERSE.filter((row) => matches(row, filters)).sort((a, b) => {
		const x = a[sort];
		const y = b[sort];
		const cmp = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : Number(x) - Number(y);
		return cmp * dir;
	});
}

/* -------------------------------------------------------------------------
 * No-matches diagnosis
 *
 * The design's rule: name the filter doing the damage and offer to drop that
 * single filter — never just "no results".
 * ---------------------------------------------------------------------- */

export interface ActiveFilter {
	group: keyof Filters;
	label: string;
	/** How many names would match if this one filter were dropped. */
	wouldShow: number;
}

const GROUP_LABELS: Record<
	keyof Filters,
	(value: string) => string
> = {
	sector: (v) => v,
	move: (v) => ({ Up: 'Green', Down: 'Red', Big: 'Movers ≥1.5%' })[v] ?? v,
	size: (v) => ({ Mega: 'Mega ≥500B', Large: 'Large 120–500B', Mid: 'Mid <120B' })[v] ?? v,
	signal: (v) => v
};

export function activeFilters(filters: Filters): ActiveFilter[] {
	return (Object.keys(filters) as (keyof Filters)[])
		.filter((group) => filters[group] !== 'All')
		.map((group) => ({
			group,
			label: GROUP_LABELS[group](filters[group]),
			wouldShow: SCREENER_UNIVERSE.filter((row) =>
				matches(row, { ...filters, [group]: 'All' })
			).length
		}));
}

/**
 * The single filter most worth dropping — the one that frees up the most
 * names. Returns undefined when dropping any one filter still yields nothing.
 */
export function blockingFilter(filters: Filters): ActiveFilter | undefined {
	return activeFilters(filters)
		.filter((f) => f.wouldShow > 0)
		.sort((a, b) => b.wouldShow - a.wouldShow)[0];
}

/** Market cap for display: 4200 -> "4.20T", 508 -> "508.0B" */
export function formatCap(capBillions: number): string {
	return capBillions >= 1000
		? `${(capBillions / 1000).toFixed(2)}T`
		: `${capBillions.toFixed(1)}B`;
}
