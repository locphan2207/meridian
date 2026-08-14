import type { ApiOverview } from '$lib/data/api';

/**
 * Heat scale: colour by daily move, saturating at ±3%.
 *
 * Lightness and chroma both ramp with |move| so a flat name reads as almost
 * background and a big mover is unmistakable. Hue is the only thing that
 * encodes direction — 158 green, 25 red — which keeps it legible when the
 * magnitudes are similar.
 */
export function heatColor(pct: number): string {
	const t = Math.min(Math.abs(pct) / 3, 1);
	const l = 0.235 + 0.3 * t;
	const c = 0.02 + 0.13 * t;
	const hue = pct >= 0 ? 158 : 25;
	return `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${hue})`;
}

export interface HeatTile {
	sym: string;
	name: string;
	cap: number;
	pct: number;
	/** Share of the sector's cap — drives flex-grow and label visibility. */
	share: number;
}

export interface HeatSector {
	name: string;
	cap: number;
	/** Cap-weighted average move for the sector. */
	pct: number;
	tiles: HeatTile[];
}

/**
 * The map's columns, from the live tape.
 *
 * This used to read a hand-written constant: sixty tickers with a market cap in
 * billions and a daily move, typed into `mock/universe.ts`. Two things followed
 * from that, and both were visible on screen. The moves never changed, because
 * they were literals. And they *disagreed with the rest of the app* — the same
 * fixture had a second, independent set of day moves in `mock/db.ts`, so TSLA
 * could render green in the watchlist and red on the map at the same moment.
 *
 * Now the sectors, the caps and the moves are all reductions of one universe
 * snapshot taken at one instant on the server, which is what makes the map and
 * the breadth count incapable of contradicting each other.
 *
 * The `covered` flag is gone from the tile. It marked whether a symbol existed
 * in the thirteen-name fixture and therefore whether the terminal could open it;
 * every listed symbol is fetched the same way now, so every tile is clickable.
 */
export function heatGroups(overview: ApiOverview | undefined): HeatSector[] {
	if (!overview) return [];

	return overview.sectors.map((sector) => ({
		name: sector.name,
		cap: sector.cap,
		pct: sector.pct,
		tiles: sector.names.map((row) => ({
			sym: row.symbol,
			name: row.name,
			cap: row.cap,
			pct: row.pct,
			share: sector.cap ? row.cap / sector.cap : 0
		}))
	}));
}

/** The generated headline sentence above the map. */
/**
 * The headline sentence above the map.
 *
 * Breadth is counted over the **whole universe** rather than the drawn tiles.
 * The old version counted tiles, which made "how many names are green" a fact
 * about the map's own layout — change how many tiles a column draws and the
 * sentence changed with it. `advancing`/`declining` come from the same snapshot
 * the columns do, over every listing in it.
 */
export function mapSentence(overview: ApiOverview | undefined): string {
	if (!overview) return 'Reading the tape…';

	const sectors = overview.sectors;
	if (!sectors.length) return 'No sector data on the tape right now.';

	const ranked = [...sectors].sort((a, b) => b.pct - a.pct);
	const leader = ranked[0];
	const laggard = ranked[ranked.length - 1];

	const total = overview.advancing + overview.declining;
	const breadth =
		total === 0
			? 'quiet'
			: overview.advancing > total * 0.6
				? 'broadly higher'
				: overview.advancing < total * 0.4
					? 'broadly lower'
					: 'mixed';

	const count = total
		? `${overview.advancing.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} names green`
		: 'nothing trading';

	return `The tape is ${breadth} — ${count}, ${leader.name.toLowerCase()} leads and ${laggard.name.toLowerCase()} lags.`;
}
