/**
 * The market-wide reads: the tape, the universe, lookup and the wire.
 *
 * Everything here describes the market rather than one company, which is the
 * line between this module and `market.ts`. It is also where the map and the
 * screener stopped being a fixed list: both are now reductions of one live
 * universe snapshot, so the breadth count and the sector averages cannot
 * disagree — they are two views of the same rows from the same moment.
 */

import { MAP_NAMES, UNIVERSE_SIZE } from '$lib/data/api';
import * as cnn from './sources/cnn';
import * as nasdaq from './sources/nasdaq';

export interface SectorHeat {
	name: string;
	/** Total market cap of the constituents, in whole currency units. */
	cap: number;
	/** Cap-weighted average move, in percent. */
	pct: number;
	names: { symbol: string; name: string; industry: string; cap: number; pct: number }[];
}

export interface MarketOverview {
	fearGreed?: cnn.FearGreed;
	/** Nasdaq's own word for the session: "Open", "Closed", "Pre Market". */
	status: string;
	advancing: number;
	declining: number;
	sectors: SectorHeat[];
	at: number;
}

/** The benchmark the session status and every relative figure come from. */
export const BENCHMARK = 'SPY';

/**
 * How many names the map is sent, across every sector together.
 *
 * Deliberately not a per-sector cap, which is what this was. Twelve a sector
 * gave technology and utilities the same twelve tiles, so the map drew eleven
 * equal-weight columns and told you nothing about where the market's money
 * actually is. The map is a treemap now: it wants the largest names on the
 * tape, ranked once, and lets the grouping fall out of where they sit.
 */
const MAP_TILES = MAP_NAMES;

/** The tape: sectors by weight, their moves, and the breadth behind them. */
export async function overview(): Promise<MarketOverview> {
	const [universeRes, fgRes, statusRes] = await Promise.allSettled([
		nasdaq.universe(),
		cnn.fearGreed(),
		nasdaq.quote(BENCHMARK)
	]);

	const rows = universeRes.status === 'fulfilled' ? universeRes.value : [];

	const bySector = new Map<string, nasdaq.UniverseRow[]>();
	for (const row of rows) {
		const list = bySector.get(row.sector);
		if (list) list.push(row);
		else bySector.set(row.sector, [row]);
	}

	// One ranking over the whole tape, then a membership test. `rows` arrives
	// sorted by cap, so the map's names are its head — which is what makes the
	// tile budget a property of the market rather than of the sector count.
	const drawn = new Set(rows.slice(0, MAP_TILES).map((r) => r.symbol));

	const sectors: SectorHeat[] = [...bySector.entries()]
		.map(([name, members]) => {
			const ranked = [...members].sort((a, b) => b.marketCap - a.marketCap);
			const cap = ranked.reduce((sum, r) => sum + r.marketCap, 0);

			return {
				name,
				// Cap and move stay over every constituent: they answer "which sector
				// led today", which is not a question about how many tiles we drew.
				cap,
				pct: cap ? ranked.reduce((sum, r) => sum + r.marketCap * r.pct, 0) / cap : 0,
				names: ranked
					.filter((r) => drawn.has(r.symbol))
					.map((r) => ({
						symbol: r.symbol,
						name: r.name,
						// Blank rather than absent: the map groups by it, and an
						// unclassified name still has to land somewhere. `heatGroups`
						// files those under the sector's own name.
						industry: r.industry,
						cap: r.marketCap,
						pct: r.pct
					}))
			};
		})
		.filter((sector) => sector.names.length)
		.sort((a, b) => b.cap - a.cap);

	// Breadth is counted over the whole universe rather than the drawn tiles —
	// counting tiles would make "how many names are green" a fact about the
	// map's own layout rather than about the market.
	return {
		fearGreed: fgRes.status === 'fulfilled' ? (fgRes.value ?? undefined) : undefined,
		status: statusRes.status === 'fulfilled' ? (statusRes.value?.marketStatus ?? '') : '',
		advancing: rows.filter((r) => r.pct > 0).length,
		declining: rows.filter((r) => r.pct < 0).length,
		sectors,
		at: Date.now()
	};
}

/** The screener's population: the largest names, each with a sector. */
export async function screenerUniverse(limit = UNIVERSE_SIZE): Promise<nasdaq.UniverseRow[]> {
	return (await nasdaq.universe()).slice(0, limit);
}

export async function search(query: string, limit?: number): Promise<nasdaq.NasdaqMatch[]> {
	return nasdaq.search(query, limit);
}

export async function news(symbol?: string, limit?: number): Promise<nasdaq.NewsArticle[]> {
	return nasdaq.news(symbol, limit);
}

export type { FearGreed } from './sources/cnn';
export type { NasdaqMatch as SymbolMatch, NewsArticle, UniverseRow } from './sources/nasdaq';
