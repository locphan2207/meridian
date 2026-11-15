/**
 * The Overview tab's two pieces of arithmetic (#197): where each performance
 * bar sits against zero, and how far the price is from a 52-week bound.
 *
 * ## One scale for every row
 *
 * The performance card draws one bar a horizon, today to a year, and the
 * relative row under its rule. The bars are there so a reader sees that a year
 * is thirty times today without reading two numbers, which only works if every
 * row is measured on the same scale: a percentage point is the same length in
 * every row, and the largest move sets how long that is.
 *
 * Zero is not always the middle. A name up over every horizon would leave the
 * left half of each track empty, so zero sits where the moves need it: its
 * share of the track is the largest fall's share of the whole span, held
 * between `MIN_SIDE` and `1 − MIN_SIDE` so a small move the other way still has
 * room to be seen, and so the zero line never sits on the track's edge. With
 * zero placed, the side whose largest move needs the most room per point sets
 * the scale, and the other side is drawn on it too — it never stretches to fill
 * its own half. (The board's AAPL: every horizon up, +28.93% the largest, the
 * relative row −0.18%; zero at 12%, a year 88% of the track, the relative row
 * 0.55% of it.)
 *
 * A row with no value has no bar: `place` answers `undefined`, which the card
 * draws as nothing — never a zero-length bar, which would claim a move of
 * nothing. A move of exactly zero is a value and does have a place, of width 0;
 * the card gives it no sliver, because a sliver has a side.
 */

/** The least share of the track either side of zero keeps. */
export const MIN_SIDE = 0.12;

export interface BarPlace {
	/** Where the bar starts, in percent of the track from its left edge. */
	left: number;
	/** How long it is, in percent of the track. */
	width: number;
	/** Which side of zero it extends to. */
	side: 'up' | 'down';
}

export interface BarScale {
	/** The zero line, in percent of the track from its left edge. */
	zero: number;
	/** A move's bar, or nothing for a row with no value. */
	place(value: number | undefined): BarPlace | undefined;
}

const finite = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v);

/**
 * The shared scale for a set of moves, in percent. Values that are absent
 * do not take part; a set with none, or with every move exactly zero, has
 * nothing to scale by, so every bar it places has no length.
 */
export function barScale(values: readonly (number | undefined)[]): BarScale {
	const present = values.filter(finite);
	const up = Math.max(0, ...present);
	const down = Math.max(0, ...present.map((v) => -v));
	const span = up + down;

	const share = span > 0 ? down / span : 0;
	const z = Math.min(1 - MIN_SIDE, Math.max(MIN_SIDE, share));
	// Points per whole track: the side that needs the most room per point.
	const perTrack = Math.max(up / (1 - z), down / z);

	return {
		zero: z * 100,
		place(value) {
			if (!finite(value)) return undefined;
			const width = perTrack > 0 ? (Math.abs(value) / perTrack) * 100 : 0;
			return value < 0
				? { left: z * 100 - width, width, side: 'down' }
				: { left: z * 100, width, side: 'up' };
		}
	};
}

/**
 * How far the price is from a 52-week bound, in percent of the bound — the
 * figure beside the low and high tiles: `243.42 +47.20%` is a price 47.20%
 * above its low, `359.37 −0.29%` one 0.29% below its high. Absent when either
 * side is, or when the bound is not a positive price: a distance from nothing
 * is not a small distance.
 */
export function fromBound(price: number | undefined, bound: number | undefined): number | undefined {
	if (!finite(price) || !finite(bound) || bound <= 0) return undefined;
	return (price / bound - 1) * 100;
}
