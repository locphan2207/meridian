import type { ApiRow, ApiUniverseRow } from '$lib/data/api';
import { cap as formatUnits } from './format';

/**
 * The screener's rows, filters and sort.
 *
 * ## What this used to be
 *
 * `SCREENER_UNIVERSE` was a module-level `const` — evaluated once at import,
 * from a sixty-name array typed into `mock/universe.ts`. Two consequences, both
 * of which were visible:
 *
 * - **The screener could never update.** Not "did not refresh often"; a
 *   top-level constant is computed at module load and never again, so no price
 *   here ever moved.
 * - **Four columns were a hash of the ticker string.** P/E, yield, RSI and
 *   consensus came from `symbolHash.ts` for every name outside the thirteen-name
 *   fixture, and RSI and IV rank came from it for *all* of them. So the
 *   screener's RSI column and the drawer's RSI check were unrelated numbers for
 *   the same symbol, and could be read side by side without ever agreeing.
 *
 * Everything is a function of its arguments now, and the rows arrive in two
 * pieces for a reason the module has to respect: the universe (price, move, cap,
 * sector) comes back for thousands of names in one read, while the per-symbol
 * columns are five reads *each* and are hydrated only for rows on screen.
 * `detail` is therefore optional on every row, and absent means not-yet-known.
 */

export type Verdict = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export interface ScreenerName {
	sym: string;
	name: string;
	sector: string;
	/** Market cap in whole currency units — see `format.cap`, not `marketCap`. */
	cap: number;
	pct: number;
	px: number;
	volume?: number;
	/* Hydrated per row, so every one of these is absent until it lands. */
	pe?: number;
	/** Dividend yield, percent. */
	dy?: number;
	rsi?: number;
	/** Implied vol against a year of realised vol. Not a vendor "IV rank". */
	ivr?: number;
	cons?: string;
	/** 0–3, ranking the consensus word for the colour ramp. */
	ci?: number;
	verdict: Verdict;
}

/** Consensus words ranked for the colour ramp, best first. */
const CONSENSUS_RANK: Record<string, number> = {
	'strong buy': 0,
	buy: 0,
	outperform: 0,
	overweight: 1,
	hold: 2,
	neutral: 2,
	underperform: 3,
	underweight: 3,
	sell: 3,
	reduce: 3
};

function consensusRank(word: string | undefined): number | undefined {
	if (!word) return undefined;
	return CONSENSUS_RANK[word.trim().toLowerCase()] ?? 2;
}

/**
 * One screener row, from a universe entry plus whatever detail has landed.
 *
 * The verdict degrades rather than guessing. It needs the day's move, which is
 * always present; RSI and consensus sharpen it when they have been hydrated and
 * are simply not consulted when they have not. The previous version always had
 * all three because two of them were hashed.
 */
export function toRow(row: ApiUniverseRow, detail?: ApiRow): ScreenerName {
	const rsi = detail?.rsi14;
	const ci = consensusRank(detail?.consensus);

	const overbought = rsi !== undefined && rsi > 70;
	const streetLikes = ci !== undefined && ci <= 1;
	const streetDislikes = ci !== undefined && ci >= 2;

	const verdict: Verdict =
		row.pct >= 0.5 && !overbought && (ci === undefined || streetLikes)
			? 'BULLISH'
			: row.pct <= -0.5 && (rsi === undefined || rsi > 68 || streetDislikes)
				? 'BEARISH'
				: 'NEUTRAL';

	return {
		sym: row.symbol,
		name: row.name,
		sector: row.sector,
		cap: row.marketCap,
		pct: row.pct,
		px: row.px,
		volume: row.volume,
		pe: detail?.peTTM,
		dy: detail?.dividendYield,
		rsi,
		ivr: detail?.ivRank,
		cons: detail?.consensus,
		ci,
		verdict
	};
}

/**
 * The sort keys whose values are hydrated per row rather than arriving with the
 * universe, and the name each goes by in the table head.
 *
 * Sorting by one of these is a genuinely different operation from sorting by
 * market cap, and the difference is invisible on screen: `screen()` orders
 * absent values last, so a sort by P/E puts the handful of rows that have one
 * in order and then lists everything else beneath them. That looks exactly like
 * a complete ranking of the result set, and it is a ranking of the ~40 rows
 * that happened to be hydrated.
 *
 * The columns are left sortable — the ordering is real as far as it goes, and
 * disabling a header that looks clickable is its own kind of lie. What is added
 * is the count, so the sentence above the table can say what was actually
 * sorted. Hydrating the whole result set instead would be five upstream reads
 * per row, and it is circular besides: you would need the values in order to
 * know which rows the sort brings to the top.
 */
export const HYDRATED_SORTS: Readonly<Partial<Record<SortKey, string>>> = {
	pe: 'P/E',
	dy: 'yield',
	rsi: 'RSI',
	ivr: 'IV rank',
	cons: 'consensus'
};

/** How many of these rows carry a value for `key`. */
export function loadedCount(rows: ScreenerName[], key: SortKey): number {
	return rows.reduce((n, row) => (row[key] === undefined ? n : n + 1), 0);
}

/** The sectors present in the live universe, for the filter bar. */
export function sectorsOf(rows: ScreenerName[]): string[] {
	return ['All', ...new Set(rows.map((r) => r.sector).filter(Boolean))].sort((a, b) =>
		a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)
	);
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

/*
 * Thresholds are in whole currency units, not billions.
 *
 * The fixture stored caps as `4200` meaning $4.2T; the live universe reports
 * `4572794419400`. Same boundaries, expressed in the unit the data actually
 * arrives in — a factor of a billion, and silently wrong if missed.
 */
const MEGA = 500e9;
const LARGE = 120e9;

const matchesSize = (r: ScreenerName, f: SizeFilter) =>
	f === 'All' ||
	(f === 'Mega' ? r.cap >= MEGA : f === 'Large' ? r.cap >= LARGE && r.cap < MEGA : r.cap < LARGE);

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

export function screen(
	rows: ScreenerName[],
	filters: Filters,
	sort: SortKey,
	dir: 1 | -1
): ScreenerName[] {
	return rows
		.filter((row) => matches(row, filters))
		.sort((a, b) => {
			const x = a[sort];
			const y = b[sort];

			// A column that has not hydrated yet sorts last in either direction.
			// Treating absent as zero would rank every un-hydrated row as the
			// cheapest stock on the screen.
			if (x === undefined && y === undefined) return 0;
			if (x === undefined) return 1;
			if (y === undefined) return -1;

			const cmp =
				typeof x === 'string' && typeof y === 'string'
					? x.localeCompare(y)
					: Number(x) - Number(y);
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
	size: (v) => ({ Mega: 'Mega ≥$500B', Large: 'Large $120–500B', Mid: 'Mid <$120B' })[v] ?? v,
	signal: (v) => v
};

export function activeFilters(rows: ScreenerName[], filters: Filters): ActiveFilter[] {
	return (Object.keys(filters) as (keyof Filters)[])
		.filter((group) => filters[group] !== 'All')
		.map((group) => ({
			group,
			label: GROUP_LABELS[group](filters[group]),
			wouldShow: rows.filter((row) => matches(row, { ...filters, [group]: 'All' })).length
		}));
}

/**
 * The single filter most worth dropping — the one that frees up the most
 * names. Returns undefined when dropping any one filter still yields nothing.
 */
export function blockingFilter(
	rows: ScreenerName[],
	filters: Filters
): ActiveFilter | undefined {
	return activeFilters(rows, filters)
		.filter((f) => f.wouldShow > 0)
		.sort((a, b) => b.wouldShow - a.wouldShow)[0];
}

/**
 * Market cap for display, from whole units.
 *
 * Delegates to `format.cap` rather than doing its own arithmetic, so the
 * screener and the drawer round a trillion the same way.
 */
export function formatCap(units: number): string {
	return formatUnits(units);
}
