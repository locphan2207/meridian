/**
 * The conviction meter's hover, as arithmetic.
 *
 * With a mouse near the meter the bars rise as a wave whose crest follows the
 * pointer (`ConvictionMeter.svelte`). Which bar is the crest comes from the
 * pointer's x; how high the wave stands comes from its y — full height on a
 * plateau around the bars and the meter's foot, nothing at the edge of the
 * zone around them — and each bar's
 * share of that height comes from how far it is from the crest. Here, rather
 * than in the component, so the shape is testable without a browser, and so
 * the component's move handler is three calls and some writes.
 *
 * The figures are the component's to turn into pixels: a lift is a fraction
 * of the raise the CSS allows (3×, or 2× below 768), never a height.
 */

/**
 * Each bar's share of the crest's lift, by distance from it: the crest, then
 * half either side, then a quarter, then flat. The same three-bar crest the
 * arrival swell draws — at its peak, the neighbours stand at half the peak's
 * extra height (`@keyframes swell`) — with a quarter beyond so the shoulders
 * read as a wave rather than a step.
 */
export const WAVE_FALLOFF: readonly number[] = [1, 0.5, 0.25];

/**
 * How near the pointer must be before the crest is named: half of full
 * height, so the label comes with a crest that has plainly risen and not with
 * the first pixel of the zone, where a name over a flat bar would float free
 * of it.
 */
export const NAME_AT = 0.5;

/** A vertical span in client pixels. */
export interface Span {
	top: number;
	bottom: number;
}

/**
 * The bar whose column the pointer is in: the nearest bar centre, given the
 * first and last centres. The bars are equal and evenly spaced, so the two
 * ends fix every centre between, and the gap between two bars belongs half to
 * each. Clamped, so a pointer past either end of the meter crests the end bar.
 */
export function crestAt(x: number, first: number, last: number, count: number): number {
	if (count <= 1 || last <= first) return 0;
	const i = Math.round(((x - first) / (last - first)) * (count - 1));
	return Math.min(count - 1, Math.max(0, i));
}

/**
 * How near the pointer is, from 1 across the plateau to 0 at the zone's edge,
 * linearly on each side. `core` is the span the pointer is plainly *on* — the
 * bars down to the foot of the meter button — and `plateau` extends it upward
 * by the pixels above the bars at which the wave still stands at full height,
 * so the reader need not put the pointer on a 6px bar to get the whole raise.
 * Inside that span it is 1; beyond it the distance is a fraction of the room
 * the zone leaves on that side, so a zone drawn asymmetrically still fades to
 * nothing exactly at its edge. A plateau that would reach past the zone's top
 * is cut at it, and a zone with no room on a side gives 0 there. Outside the
 * zone, 0.
 */
export function nearness(y: number, core: Span, zone: Span, plateau = 0): number {
	const top = Math.min(core.top, Math.max(zone.top, core.top - plateau));
	if (y >= top && y <= core.bottom) return 1;
	const [edge, from] = y < top ? [zone.top, top] : [zone.bottom, core.bottom];
	const room = Math.abs(from - edge);
	if (room === 0) return 0;
	return Math.max(0, 1 - Math.abs(y - from) / room);
}

/** Bar `i`'s lift, 0 to 1, with the crest at `crest` and the wave at `near` of full height. */
export function liftAt(i: number, crest: number, near: number): number {
	return (WAVE_FALLOFF[Math.abs(i - crest)] ?? 0) * near;
}
