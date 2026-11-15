/**
 * Which of a strip's items are drawn whole (#203, the top bar's index funds).
 *
 * The strip lays its items out itself — one line tall, wrapping, right-aligned
 * — so an item that does not fit on the line wraps to a second line the strip
 * clips. That leaves two ways an item can be partly or wholly out of sight:
 * wrapped below the line, or, when even the first item is wider than the
 * strip, run past its left edge (a right-aligned line overflows at its start).
 * Either way it is not drawn: a fund is shown whole or dropped whole, never
 * clipped or ellipsised, and the dropped ones leave from the end.
 *
 * So the answer is the length of the leading run of items whose box lies
 * inside the strip's, to half a pixel for subpixel layout. A prefix rather
 * than a filter: once one item is out, every item after it is too, even one
 * that happens to land inside — order is the point of the strip.
 */
export interface Box {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

const SLACK = 0.5;

export function wholeInside(items: readonly Box[], strip: Box): number {
	let n = 0;
	for (const item of items) {
		const inside =
			item.left >= strip.left - SLACK &&
			item.right <= strip.right + SLACK &&
			item.top >= strip.top - SLACK &&
			item.bottom <= strip.bottom + SLACK;
		if (!inside) break;
		n++;
	}
	return n;
}
