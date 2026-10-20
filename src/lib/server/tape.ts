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
import { prevailing, type TapeSession } from '$lib/domain/session';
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
	/**
	 * The session the moves below were measured in, from the quotes that
	 * priced them — which is not always `status`, a different read of SPY.
	 */
	session?: TapeSession;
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

/**
 * The head of the universe, priced from the current session.
 *
 * `nasdaq.universe()` decides which names and how large; `nasdaq.quotes()`
 * says where each trades now. The two are joined here because the first is a
 * session late on exactly the figures the second supplies — see the note on
 * `universe()`. A name the quote feed did not answer for is left out rather
 * than drawn with the screener's move, which is not a stand-in for today's
 * but a different day's.
 */
async function priced(limit: number): Promise<nasdaq.UniverseRow[]> {
	const head = (await nasdaq.universe()).slice(0, limit);
	const live = await nasdaq.quotes(head.map((r) => r.symbol));

	return head.flatMap((row) => {
		const q = live.get(row.symbol);
		return q ? [{ ...row, px: q.px, pct: q.pct, volume: q.volume, session: q.session }] : [];
	});
}

/** The tape: sectors by weight, their moves, and the breadth behind them. */
export async function overview(): Promise<MarketOverview> {
	const [universeRes, fgRes, statusRes] = await Promise.allSettled([
		priced(MAP_TILES),
		cnn.fearGreed(),
		nasdaq.quote(BENCHMARK)
	]);

	// One ranking over the whole tape, cut once. `priced` takes the head of a
	// list sorted by cap, which is what makes the tile budget a property of the
	// market rather than of the sector count.
	const rows = universeRes.status === 'fulfilled' ? universeRes.value : [];

	const bySector = new Map<string, nasdaq.UniverseRow[]>();
	for (const row of rows) {
		const list = bySector.get(row.sector);
		if (list) list.push(row);
		else bySector.set(row.sector, [row]);
	}

	const sectors: SectorHeat[] = [...bySector.entries()]
		.map(([name, members]) => {
			const ranked = [...members].sort((a, b) => b.marketCap - a.marketCap);
			const cap = ranked.reduce((sum, r) => sum + r.marketCap, 0);

			return {
				name,
				// Over every name priced, not the tiles a viewport chooses to draw:
				// "which sector led today" must not change with the window size.
				// It used to be over every listing on the tape, which meant over
				// the screener's moves — and those are a session old.
				cap,
				pct: cap ? ranked.reduce((sum, r) => sum + r.marketCap * r.pct, 0) / cap : 0,
				names: ranked.map((r) => ({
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

	// Breadth is counted over the names priced rather than the drawn tiles —
	// counting tiles would make "how many names are green" a fact about the
	// map's own layout rather than about the market. It is the largest
	// `MAP_NAMES` rather than every listing because a breadth count is only
	// worth having from the current session, and pricing seven thousand names
	// is three hundred and fifty requests.
	return {
		fearGreed: fgRes.status === 'fulfilled' ? (fgRes.value ?? undefined) : undefined,
		status: statusRes.status === 'fulfilled' ? (statusRes.value?.marketStatus ?? '') : '',
		session: prevailing(rows.map((r) => r.session)),
		advancing: rows.filter((r) => r.pct > 0).length,
		declining: rows.filter((r) => r.pct < 0).length,
		sectors,
		at: Date.now()
	};
}

/** The screener's population: the largest names, each with a sector, priced now. */
export async function screenerUniverse(limit = UNIVERSE_SIZE): Promise<nasdaq.UniverseRow[]> {
	return priced(limit);
}

export async function search(query: string, limit?: number): Promise<nasdaq.NasdaqMatch[]> {
	return nasdaq.search(query, limit);
}

export async function news(symbol?: string, limit?: number): Promise<nasdaq.NewsArticle[]> {
	return nasdaq.news(symbol, limit);
}

export type { FearGreed } from './sources/cnn';
export type { NasdaqMatch as SymbolMatch, NewsArticle, UniverseRow } from './sources/nasdaq';
