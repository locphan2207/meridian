import { isCovered } from '$lib/data/mock/db';
import { UNIVERSE } from '$lib/data/mock/universe';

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
	cap: number;
	pct: number;
	/** Share of the sector's cap — drives flex-grow and label visibility. */
	share: number;
	covered: boolean;
}

export interface HeatSector {
	name: string;
	cap: number;
	/** Cap-weighted average move for the sector. */
	pct: number;
	tiles: HeatTile[];
}

export function heatGroups(): HeatSector[] {
	return UNIVERSE.map(([name, names]) => {
		const cap = names.reduce((sum, [, c]) => sum + c, 0);
		const weighted = names.reduce((sum, [, c, p]) => sum + c * p, 0) / (cap || 1);

		return {
			name,
			cap,
			pct: weighted,
			tiles: names.map(([sym, tileCap, pct]) => ({
				sym,
				cap: tileCap,
				pct,
				share: tileCap / (cap || 1),
				covered: isCovered(sym)
			}))
		};
	});
}

/** The generated headline sentence above the map. */
export function mapSentence(sectors: HeatSector[]): string {
	const tiles = sectors.flatMap((s) => s.tiles);
	const green = tiles.filter((t) => t.pct >= 0).length;
	const ranked = [...sectors].sort((a, b) => b.pct - a.pct);
	const leader = ranked[0];
	const laggard = ranked.at(-1)!;

	const breadth =
		green > tiles.length * 0.6
			? 'broadly higher'
			: green < tiles.length * 0.4
				? 'broadly lower'
				: 'mixed';

	return `The tape is ${breadth} — ${green} of ${tiles.length} names green, ${leader.name.toLowerCase()} leads and ${laggard.name.toLowerCase()} lags.`;
}
