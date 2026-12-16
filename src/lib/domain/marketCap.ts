/**
 * Market cap: one share count times the one price everyone sees.
 *
 * Nasdaq publishes the share count, and in both of the reads that state a cap
 * it is the same count to the share — AAPL 14,532,182,000 in the quote summary
 * and in the screener feed, read 16 December 2026 (#405). What differed was
 * the price each cap was stated at: the summary at Nasdaq's latest trade,
 * extended and overnight trades included, and held six hours in our cache; the
 * feed at the close of the session it was published for, a session behind.
 * Neither was the price on screen, so the header read 4.79T and the screener
 * 4.76T beside the same $327.68.
 *
 * So the count is taken from the feed — its cap over its own close, both from
 * one row of one publication, so the price cancels exactly — and the cap is
 * that count times the price store's price: the live price in the session and
 * the last regular close outside it, the headline's at every hour. The header
 * multiplies by the headline it draws, the screener by the store's price it
 * draws in the row, so the two screens cannot disagree.
 *
 * Absent means absent: no count, or no price, is no cap — never the feed's
 * stale figure, never a zero.
 */

/**
 * Shares outstanding implied by a cap and the price it was stated at, to the
 * whole share. `undefined` unless both are positive finite numbers.
 */
export function sharesOf(cap: number | undefined, price: number | undefined): number | undefined {
	if (!positive(cap) || !positive(price)) return undefined;
	const shares = Math.round(cap / price);
	return shares > 0 ? shares : undefined;
}

/** A share count at a price, in whole currency units. `undefined` unless both are positive. */
export function capAt(shares: number | undefined, price: number | undefined): number | undefined {
	if (!positive(shares) || !positive(price)) return undefined;
	return Math.round(shares * price);
}

function positive(n: number | undefined): n is number {
	return typeof n === 'number' && Number.isFinite(n) && n > 0;
}
