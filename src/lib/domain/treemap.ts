/**
 * Squarified treemap layout — the geometry behind the market map.
 *
 * One pure function, no Svelte, no DOM: given a list of weights and a
 * rectangle, it answers where each weight goes. That is what lets the map's
 * layout be unit-tested rather than eyeballed, and it is why the same routine
 * lays out sectors, industries and tickers without knowing what any of them are.
 *
 * ## Squarified, not sliced
 *
 * The naive treemap ("slice and dice") splits one axis repeatedly, which for a
 * market map produces 1px ribbons for the long tail — unreadable, and too thin
 * to click. Squarify (Bruls, Huizing & van Wijk, 2000) lays items out in strips
 * instead, extending each strip only while doing so *improves* the worst aspect
 * ratio in it. Tiles come out close to square, which is the whole reason a
 * ticker and its move fit inside one.
 *
 * Area is exactly proportional to weight, and the strips tile the frame with no
 * gaps: each strip runs along the shorter side of whatever is left, the last
 * item in a strip is snapped to the far edge, and the last strip takes the
 * whole remainder — so accumulated rounding cannot leave a seam down the map.
 */

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface Placed<T> {
	item: T;
	rect: Rect;
}

/**
 * The worst aspect ratio in a strip, from its largest and smallest area.
 *
 * Takes the extremes rather than the strip, because the caller already has them
 * — areas arrive sorted descending, so the first is the max and the newest is
 * the min. Copying the strip to find them again would make the layout
 * quadratic in allocations for no new information.
 */
function worst(max: number, min: number, sum: number, side: number): number {
	if (sum <= 0 || side <= 0 || min <= 0) return Infinity;
	const s2 = sum * sum;
	const side2 = side * side;
	return Math.max((side2 * max) / s2, s2 / (side2 * min));
}

/**
 * Place `items` inside `frame`, area proportional to `weight`.
 *
 * Items with a non-positive or non-finite weight are dropped rather than given
 * a zero-area rectangle: a tile with no area is one nobody can see or click,
 * and leaving it in the result only makes every caller guard for it. A frame
 * with no area yields nothing, for the same reason.
 */
export function treemap<T>(
	items: readonly T[],
	weight: (item: T) => number,
	frame: Rect
): Placed<T>[] {
	if (frame.w <= 0 || frame.h <= 0) return [];

	const weighted = items
		.map((item) => ({ item, value: weight(item) }))
		.filter((entry) => Number.isFinite(entry.value) && entry.value > 0)
		.sort((a, b) => b.value - a.value);

	if (!weighted.length) return [];

	const total = weighted.reduce((sum, entry) => sum + entry.value, 0);
	const scale = (frame.w * frame.h) / total;
	const areas = weighted.map((entry) => entry.value * scale);

	const out: Placed<T>[] = [];
	let { x, y, w, h } = frame;
	let i = 0;

	while (i < areas.length) {
		// The strip runs along the shorter side. That is the whole trick: it is
		// what keeps tiles square-ish instead of letting the long axis stretch them.
		const side = Math.min(w, h);

		let count = 0;
		let sum = 0;
		let best = Infinity;

		while (i + count < areas.length) {
			const next = areas[i + count];
			const ratio = worst(areas[i], next, sum + next, side);
			if (count && ratio > best) break;
			count += 1;
			sum += next;
			best = ratio;
		}

		const horizontal = w >= h;
		const along = horizontal ? w : h;
		// The last strip takes the whole remainder, so the frame is covered exactly
		// rather than to within a rounding error.
		const depth = i + count >= areas.length ? along : sum / side;

		let edge = horizontal ? y : x;
		for (let k = 0; k < count; k += 1) {
			const last = k === count - 1;
			const end = last ? (horizontal ? y + h : x + w) : edge + areas[i + k] / depth;
			out.push({
				item: weighted[i + k].item,
				rect: horizontal
					? { x, y: edge, w: depth, h: end - edge }
					: { x: edge, y, w: end - edge, h: depth }
			});
			edge = end;
		}

		if (horizontal) {
			x += depth;
			w -= depth;
		} else {
			y += depth;
			h -= depth;
		}

		i += count;
	}

	return out;
}
