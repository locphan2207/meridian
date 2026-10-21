import { describe, expect, it } from 'vitest';

import { lastSessionMove, sameClose, screenerBasis, type SessionAnchor } from './lastSession';

/**
 * One moment, three feeds: 17:57 ET on Tuesday 20 October 2026, after hours.
 *
 * Per name: the batch quote's price and change (after-hours print, change from
 * Tuesday's close); the screener feed's close and move (Monday's — it said
 * `asof: "Last price as of Oct 19, 2026"`); and the quote page's "Closed at
 * Oct 20, 2026 4:00 PM ET" block, which is Nasdaq's own statement of Tuesday.
 * Copied from the live responses; the last three columns are the oracle the
 * join is held to.
 */
const RECORDED: [string, number, number, number, number, number, number, number][] = [
	// symbol,  batch px, change, screener close, pct, closed at, change, pct
	['NVDA', 221.15, 4.68, 217.09, 1.382, 216.47, -0.62, -0.29],
	['AAPL', 338.75, -0.75, 342.94, -0.151, 339.5, -3.44, -1.0],
	['MSFT', 530.72, -1.15, 533.52, 0.845, 531.87, -1.65, -0.31],
	['GOOGL', 340.88, 0.605, 344.18, 1.054, 340.275, -3.905, -1.13],
	['GOOG', 337.1155, 0.7155, 340.16, 0.965, 336.4, -3.76, -1.11],
	['BRK.B', 539.49, -0.97, 532.23, 0.039, 540.46, 8.23, 1.55],
	['JPM', 335.72, 0.27, 333.53, -1.822, 335.45, 1.92, 0.58],
	['LLY', 1282.8, -4.035, 1240.34, -1.328, 1286.835, 46.495, 3.75],
	['XOM', 177.72, -0.15, 178.28, -0.391, 177.87, -0.41, -0.23],
	['TSLA', 378.81, 5.1, 368.06, 3.761, 373.71, 5.65, 1.54]
];

/** NVDA's quote page, the anchor the snapshot is dated by. */
const TUESDAY: SessionAnchor = { date: '2026-10-20', symbol: 'NVDA', close: 216.47, change: -0.62 };
/** The screener's dated one-row read at the same moment, and the download's NVDA row. */
const MONDAY_SCREENER = { date: '2026-10-19', symbol: 'NVDA', close: 217.09, downloaded: 217.09 };

describe('screenerBasis', () => {
	it("reads a screener on the session before the anchor's as one session behind", () => {
		expect(screenerBasis(TUESDAY, MONDAY_SCREENER)).toBe('previous');
	});

	it('reads one dated the same session, at the same close, as the last session', () => {
		// 06:00 ET Wednesday: the screener has caught up with Tuesday.
		const caughtUp = { date: '2026-10-20', symbol: 'NVDA', close: 216.47, downloaded: 216.47 };
		expect(screenerBasis(TUESDAY, caughtUp)).toBe('last');
	});

	it('refuses a date that is a session behind but a price that is not', () => {
		// Two sessions behind reads as "earlier" by date alone; only the price
		// says Friday's $214.13 is not Monday's close.
		const twoBehind = { date: '2026-10-16', symbol: 'NVDA', close: 214.13, downloaded: 214.13 };
		expect(screenerBasis(TUESDAY, twoBehind)).toBeUndefined();
	});

	it('refuses a download from a different publication than the dated read', () => {
		expect(screenerBasis(TUESDAY, { ...MONDAY_SCREENER, downloaded: 214.13 })).toBeUndefined();
		expect(screenerBasis(TUESDAY, { ...MONDAY_SCREENER, downloaded: undefined })).toBeUndefined();
	});

	it('refuses a screener dated after the anchor, or anchored on a different name', () => {
		expect(screenerBasis(TUESDAY, { ...MONDAY_SCREENER, date: '2026-10-21' })).toBeUndefined();
		expect(screenerBasis({ ...TUESDAY, symbol: 'AAPL' }, MONDAY_SCREENER)).toBeUndefined();
	});

	it('answers nothing without both halves', () => {
		expect(screenerBasis(undefined, MONDAY_SCREENER)).toBeUndefined();
		expect(screenerBasis(TUESDAY, undefined)).toBeUndefined();
	});
});

describe('lastSessionMove', () => {
	it.each(RECORDED)(
		"%s matches the quote page's own close for the session",
		(_, px, change, screenerClose, screenerPct, _close, _change, closedPct) => {
			const move = lastSessionMove(
				'previous',
				{ lastClose: px - change },
				{ close: screenerClose, pct: screenerPct }
			);
			// The quote page rounds to two places; the join does not.
			expect(move).toBeCloseTo(closedPct, 2);
			expect(Math.abs(move! - closedPct)).toBeLessThan(0.005);
		}
	);

	it("takes the screener's own move when it is on the last session", () => {
		// Before Monday's open the screener says Friday... and Friday is the last
		// session, so its figure is the answer. NVDA's Monday, as published.
		expect(lastSessionMove('last', { lastClose: 217.09 }, { close: 217.09, pct: 1.382 })).toBe(1.382);
	});

	it("falls back to Nasdaq's own statement for a name nothing has traded in since", () => {
		// AEE at 06:09 ET on 20 October, still at Monday's close.
		expect(lastSessionMove(undefined, { lastClose: 104.01, closeMove: -1.95 }, undefined)).toBe(-1.95);
	});

	it('leaves a traded name without a move when the snapshot cannot be dated', () => {
		expect(lastSessionMove(undefined, { lastClose: 339.5 }, { close: 342.94, pct: -0.151 })).toBeUndefined();
	});

	it("leaves it without one when the join's other half is missing", () => {
		expect(lastSessionMove('previous', undefined, { close: 342.94, pct: -0.151 })).toBeUndefined();
		expect(lastSessionMove('previous', { lastClose: 339.5 }, undefined)).toBeUndefined();
	});
});

describe('sameClose', () => {
	it('allows half a cent, which is how far the feeds round apart', () => {
		expect(sameClose(340.88 - 0.605, 340.275)).toBe(true);
		expect(sameClose(216.47, 216.48)).toBe(false);
	});

	it('scales for a price in the hundreds of thousands', () => {
		expect(sameClose(798699.99, 798700.5)).toBe(true);
	});
});
