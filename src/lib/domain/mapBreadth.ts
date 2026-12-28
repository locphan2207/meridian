import type { ApiOverview, ApiSectorHeat } from '$lib/data/api';

/**
 * Market map breadth ribbon and docked tile readout derivations (#494).
 *
 * Pure functions over `ApiOverview` — which is either the live tape or a
 * replayed frame produced by `overlayMoves` (`domain/heat.ts`). Keeping these
 * reductions here guarantees the top sector-breadth ribbon, the docked tile
 * readout bar, and replay frames always agree on every count and percentage,
 * with zero Svelte imports so they stay directly unit-testable.
 *
 * Absent means absent: missing moves stay `undefined` (rendered as `—`), never
 * coerced to `0`. Sector pills keep `overview.sectors` weight order rather than
 * re-sorting by day move so controls never jump under the pointer on a poll or
 * across replay frames.
 */

export type MoveTone = 'up' | 'down' | undefined;

/** Direction tone for a price move: flat (`0` or rounding to `0.00%`) and absent carry no color. */
export function moveTone(pct: number | undefined): MoveTone {
	if (pct === undefined || !Number.isFinite(pct) || Number(Math.abs(pct).toFixed(2)) === 0) {
		return undefined;
	}
	return pct > 0 ? 'up' : 'down';
}

export interface SectorBreadthItem {
	/** GICS sector name as State Street publishes it, e.g. "Information Technology". */
	name: string;
	/** Select Sector SPDR ETF ticker holding the sector, e.g. "XLK". */
	fund: string;
	/** Weighted sector move in percent; absent when no constituent has a move. */
	pct?: number;
	/** Sector share of the index, in percent. */
	weight: number;
	/** Constituents with `pct > 0`. */
	advancing: number;
	/** Constituents with `pct < 0`. */
	declining: number;
	/** Constituents with `pct === 0`. */
	unchanged: number;
	/** Constituents with a known move (`advancing + declining + unchanged`). */
	priced: number;
	/** Total constituents in the sector. */
	count: number;
	tone: MoveTone;
}

export interface MapBreadthSummary {
	/** Advancing names across the index; absent when no overview or zero names are priced. */
	advancing?: number;
	/** Declining names across the index; absent when no overview or zero names are priced. */
	declining?: number;
	/** Unchanged (`pct === 0`) names; absent when no overview or zero names are priced. */
	unchanged?: number;
	/** Names whose move could not be established. */
	unpriced?: number;
	/** Total index members across all sectors. */
	total: number;
	/** Advancing share of `(advancing + declining)`, in percent `0..100`; absent when none moved. */
	advanceShare?: number;
	/** Strongest sector by weighted move, when at least one sector has a move. */
	leader?: SectorBreadthItem;
	/** Weakest sector by weighted move, when at least two sectors have a move. */
	laggard?: SectorBreadthItem;
}

export interface DockedTileReadout {
	symbol: string;
	company: string;
	/** Nasdaq industry when filed, else company name so the slot never renders blank or mislabels the sector. */
	industryLabel: string;
	/** True when `industryLabel` is Nasdaq's filed industry rather than the company-name fallback. */
	hasNasdaqIndustry: boolean;
	/** GICS sector name. */
	sector: string;
	/** Select Sector SPDR ETF ticker for the sector. */
	sectorFund: string;
	/** Regular-session (or active replay frame) move in percent; absent when unknown. */
	pct?: number;
	tone: MoveTone;
	/** Index weight, in percent. */
	weight: number;
	/** Market cap in whole currency units; absent when unknown. */
	marketCap?: number;
}

function toSectorItem(sector: ApiSectorHeat): SectorBreadthItem {
	let advancing = 0;
	let declining = 0;
	let unchanged = 0;
	for (const row of sector.names) {
		if (row.pct === undefined || !Number.isFinite(row.pct)) continue;
		if (row.pct > 0) advancing += 1;
		else if (row.pct < 0) declining += 1;
		else unchanged += 1;
	}
	const pct = sector.pct !== undefined && Number.isFinite(sector.pct) ? sector.pct : undefined;
	return {
		name: sector.name,
		fund: sector.fund,
		pct,
		weight: sector.weight,
		advancing,
		declining,
		unchanged,
		priced: advancing + declining + unchanged,
		count: sector.names.length,
		tone: moveTone(pct)
	};
}

/**
 * The Select Sector SPDR ETFs driving the top breadth ribbon, in the overview's
 * own weight-descending order so pills stay anchored across polls and replay frames.
 */
export function sectorBreadthItems(overview: ApiOverview | undefined): SectorBreadthItem[] {
	if (!overview?.sectors.length) return [];
	return overview.sectors.map(toSectorItem);
}

/**
 * Index-wide breadth counts, advancing share, and leading/lagging sector ETFs.
 *
 * If the overview has not landed, has no sectors, or every member is unpriced
 * (`advancing + declining + unchanged === 0`), counts remain `undefined` so the
 * display renders `—` rather than claiming `0 up / 0 down`.
 */
export function breadthSummary(overview: ApiOverview | undefined): MapBreadthSummary {
	if (!overview?.sectors.length) return { total: 0 };

	const items = sectorBreadthItems(overview);
	const total = items.reduce((sum, s) => sum + s.count, 0);
	if (!total) return { total: 0 };

	const priced = overview.advancing + overview.declining + overview.unchanged;
	const moved = overview.advancing + overview.declining;

	const ranked = items
		.filter((s): s is SectorBreadthItem & { pct: number } => s.pct !== undefined)
		.sort((a, b) => b.pct - a.pct);

	const leader = ranked[0];
	const laggard = ranked.length > 1 ? ranked[ranked.length - 1] : undefined;

	if (priced === 0) {
		return {
			total,
			unpriced: overview.unpriced,
			leader,
			laggard
		};
	}

	return {
		advancing: overview.advancing,
		declining: overview.declining,
		unchanged: overview.unchanged,
		unpriced: overview.unpriced,
		total,
		advanceShare: moved > 0 ? (overview.advancing / moved) * 100 : undefined,
		leader,
		laggard
	};
}

/**
 * Look up the docked readout record for the hovered or keyboard-focused tile.
 *
 * Reads directly from the active `overview` (live or replay-overlaid) so a poll
 * or replay frame tick updates the readout in step with the tile under the pointer.
 */
export function findTileReadout(
	overview: ApiOverview | undefined,
	symbol: string | undefined
): DockedTileReadout | undefined {
	if (!overview?.sectors.length || !symbol) return undefined;

	for (const sector of overview.sectors) {
		const row = sector.names.find((n) => n.symbol === symbol);
		if (!row) continue;

		const nasdaqIndustry = row.industry.trim() || undefined;
		const pct = row.pct !== undefined && Number.isFinite(row.pct) ? row.pct : undefined;
		const marketCap =
			row.marketCap !== undefined && Number.isFinite(row.marketCap) && row.marketCap > 0
				? row.marketCap
				: undefined;

		return {
			symbol: row.symbol,
			company: row.name,
			industryLabel: nasdaqIndustry ?? row.name,
			hasNasdaqIndustry: Boolean(nasdaqIndustry),
			sector: sector.name,
			sectorFund: sector.fund,
			pct,
			tone: moveTone(pct),
			weight: row.weight,
			marketCap
		};
	}

	return undefined;
}

/**
 * Toggle sector focus: pressing the already-focused sector clears focus;
 * pressing another sector focuses it; passing `undefined` clears focus.
 */
export function toggleFocusedSector(
	current: string | undefined,
	next: string | undefined
): string | undefined {
	if (!next) return undefined;
	return current === next ? undefined : next;
}

/**
 * Drop a focused sector name if it is no longer present in the current sector list,
 * so a refresh or reduced viewport dataset can never leave every sector dimmed.
 */
export function resolveFocusedSector(
	focused: string | undefined,
	sectors: readonly { name: string }[]
): string | undefined {
	if (!focused) return undefined;
	return sectors.some((s) => s.name === focused) ? focused : undefined;
}
