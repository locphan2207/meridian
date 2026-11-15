/**
 * Where a price sits in its 52-week range, for the quote header's bar (#202).
 *
 * "52W 243 – 359" made the reader work out where 358 falls between them; the
 * bar draws it. The fraction is `(price − low) / (high − low)`, clamped to
 * [0, 1]: the record's range and the headline's price are two reads that land
 * at different times, and a price that has just broken through the year's
 * high is at the high end of the bar, not off the end of it.
 *
 * Absent means absent: no low, no high, or a range with no width is no
 * position (`undefined`), never the middle of the bar. A missing price leaves
 * the range itself standing — the caller draws the track without its marker.
 */
export function rangePosition(
	price: number | undefined,
	low: number | undefined,
	high: number | undefined
): number | undefined {
	if (price === undefined || low === undefined || high === undefined) return undefined;
	if (![price, low, high].every(Number.isFinite) || !(high > low)) return undefined;
	return Math.min(1, Math.max(0, (price - low) / (high - low)));
}

/**
 * The bar's accessible name: the bar is `role="img"`, so this is what a
 * screen reader hears in place of the picture. It states the position as a
 * whole percent and both ends, so the sentence stands on its own.
 */
export function rangePositionLabel(at: number | undefined, low: string, high: string): string {
	const span = `of its 52-week range, ${low} to ${high}`;
	return at === undefined ? `52-week range ${low} to ${high}` : `The price is at ${Math.round(at * 100)}% ${span}`;
}
