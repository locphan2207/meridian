/**
 * The last regular session's move, for every name on the map, at any hour.
 *
 * finviz.com/map colours its tiles by the regular session's move and keeps
 * showing the last one after the close, overnight and before the open. Nasdaq
 * has no feed that answers that directly for five hundred names:
 *
 * - **The batch quote** follows the extended sessions. After the close it
 *   answers NVDA at $221.34, +2.25%, which is the after-hours print against
 *   the close — not the day, which was −0.29%.
 * - **The screener feed** carries a close and a move per name, but for the
 *   session it was published for, and it is published hours after the close:
 *   at 17:40 ET on Tuesday it still said Monday.
 * - **The quote page** states the last session exactly ("Closed at Oct 20,
 *   2026 4:00 PM ET", $216.47, −0.29%), one name per request. Forty took
 *   twelve seconds, so five hundred is not a cold start anyone would wait for.
 *
 * Each of the first two holds half of the answer. The batch quote knows the
 * last close: a name traded since sits at its price less its change, and one
 * not traded since sits *at* the close. The screener knows the close before
 * it, whenever it is a session behind. So:
 *
 * - **The screener is on the last session** (`'last'`): its move is the answer.
 * - **It is one session behind** (`'previous'`): the move is the last close
 *   over the screener's close. AAPL: 339.50 / 342.94 − 1 = −1.00%, which is
 *   the quote page's figure.
 *
 * Which of the two holds is decided once per snapshot, by dating the screener
 * (its `asof` line) against the last session (one quote page), and then
 * checking the date by price: the screener's close for that one name must be
 * the quote page's close (`'last'`) or the close before it (`'previous'`).
 * The price check is what makes it certain rather than likely — it fails if
 * the screener were two sessions behind, which a date comparison alone would
 * read as one, and it fails if the download and the dated read came from
 * different publications.
 *
 * When neither holds the snapshot is `undefined` and the move is known only
 * for a name nothing has traded in since the close, whose quote still states
 * the session's move itself. Every other name is left without a move rather
 * than given a guess: absent means absent, and the map draws it uncoloured.
 */

/** How the screener's snapshot relates to the last completed session. */
export type ScreenerBasis = 'last' | 'previous';

/** The last session as one quote page states it. */
export interface SessionAnchor {
	/** `YYYY-MM-DD`. */
	date: string;
	symbol: string;
	close: number;
	change: number;
}

/** The screener's dated read, and the same name's row in the download. */
export interface ScreenerDating {
	/** `YYYY-MM-DD`. */
	date: string;
	symbol: string;
	/** The close the dated read gave for `symbol`. */
	close: number;
	/** The close the download gave for `symbol` — must be the same publication. */
	downloaded?: number;
}

/**
 * Two closes are the same close. Nasdaq writes prices to two to four decimals
 * across these feeds (GOOGL closed at $340.275), so half a cent is the
 * tolerance, scaled up for a price in the hundreds of thousands.
 */
export function sameClose(a: number, b: number): boolean {
	return Math.abs(a - b) <= Math.max(0.005, Math.abs(b) * 1e-6) + 1e-9;
}

/**
 * Which session the screener snapshot holds, or `undefined` if that cannot
 * be established with certainty.
 */
export function screenerBasis(
	anchor: SessionAnchor | undefined,
	screener: ScreenerDating | undefined
): ScreenerBasis | undefined {
	if (!anchor || !screener || screener.symbol !== anchor.symbol) return undefined;
	if (screener.downloaded === undefined || !sameClose(screener.downloaded, screener.close)) {
		return undefined;
	}

	if (screener.date === anchor.date) {
		return sameClose(screener.close, anchor.close) ? 'last' : undefined;
	}
	if (screener.date < anchor.date) {
		return sameClose(screener.close, anchor.close - anchor.change) ? 'previous' : undefined;
	}
	return undefined;
}

/** What one name's batch quote says about the last session. */
export interface QuotedClose {
	lastClose?: number;
	/** Present only where nothing has traded since the close. */
	closeMove?: number;
}

/** One name's screener row: its close and move in the screener's session. */
export interface ScreenedClose {
	close: number;
	pct?: number;
}

/**
 * One name's move over the last completed session, in percent, or `undefined`
 * when it cannot be known.
 */
export function lastSessionMove(
	basis: ScreenerBasis | undefined,
	quoted: QuotedClose | undefined,
	screened: ScreenedClose | undefined
): number | undefined {
	if (basis === 'last' && screened?.pct !== undefined) return screened.pct;
	if (basis === 'previous' && quoted?.lastClose !== undefined && screened) {
		return (quoted.lastClose / screened.close - 1) * 100;
	}
	return quoted?.closeMove;
}
