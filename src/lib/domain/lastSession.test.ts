import { describe, expect, it } from 'vitest';

import {
	captureSettled,
	closeDateOf,
	confirmClose,
	nightTrade,
	lastSessionDate,
	lastSessionMove,
	sameClose,
	screenerBasis,
	type SessionAnchor
} from './lastSession';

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

/**
 * 5 November 2026, after 20:00 ET: Nasdaq's quotes rolled back a session.
 * Copied from the live responses at 21:05 ET — the batch quote and the quote
 * page answered AAPL at $349.51, +17.61, +5.31%, stamped "Nov 4, 2026" and
 * "Market Closed", and the screener "Last price as of Nov 4, 2026"; the
 * market calendar read `closeRaw: 2026-11-05T16:00:00`; the daily bars held
 * Thursday at $344.17 for AAPL and nothing yet for Thursday for NVDA.
 */
describe('the evening the quotes rolled back', () => {
	const calendar = { closeRaw: '2026-11-05T16:00:00', previousTradeDate: 'Nov 5, 2026', isBusinessDay: true };
	const evening = { date: '2026-11-05', minutes: 21 * 60 + 5 };
	const aapl = [
		{ date: '2026-11-03', close: 331.9 },
		{ date: '2026-11-04', close: 349.51 },
		{ date: '2026-11-05', close: 344.17, volume: 75_678_950 }
	];
	const nvda = [
		{ date: '2026-11-03', close: 206.69 },
		{ date: '2026-11-04', close: 200.13 }
	];

	it('dates a closed row by its bare date, an evening trade by its day, a pre-market row not at all', () => {
		expect(closeDateOf('Nov 4, 2026', 'closed')).toBe('2026-11-04');
		expect(closeDateOf('Nov 5, 2026 7:59 PM ET', 'post')).toBe('2026-11-05');
		expect(closeDateOf('Nov 5, 2026 4:00 PM ET', 'closed')).toBe('2026-11-05');
		// Before the open an untraded row carries today's date over yesterday's price.
		expect(closeDateOf('Nov 6, 2026', 'pre')).toBeUndefined();
		expect(closeDateOf('Nov 6, 2026 6:09 AM ET', 'pre')).toBeUndefined();
		expect(closeDateOf(undefined, 'closed')).toBeUndefined();
	});

	it('takes the last session from the calendar: Thursday, though every quote said Wednesday', () => {
		expect(lastSessionDate(calendar, evening)).toBe('2026-11-05');
		// Before Thursday's close, the trade date before it.
		const morning = { date: '2026-11-05', minutes: 6 * 60 };
		expect(
			lastSessionDate({ closeRaw: '2026-11-05T16:00:00', previousTradeDate: 'Nov 4, 2026' }, morning)
		).toBe('2026-11-04');
		// A weekend: not a business day, so the previous trade date.
		const weekend = { closeRaw: '2026-11-09T16:00:00', previousTradeDate: 'Nov 6, 2026', isBusinessDay: false };
		expect(lastSessionDate(weekend, { date: '2026-11-07', minutes: 12 * 60 })).toBe('2026-11-06');
		expect(lastSessionDate(undefined, evening)).toBeUndefined();
		expect(lastSessionDate({}, evening)).toBeUndefined();
	});

	it('does not settle on a capture of Wednesday, and does on one of Thursday', () => {
		expect(captureSettled(['2026-11-04', '2026-11-04', undefined], '2026-11-05', '2026-11-05')).toBe(false);
		// A join dated to Wednesday is not settled either, whatever the rows say.
		expect(captureSettled([undefined], '2026-11-05', '2026-11-04')).toBe(false);
		// One stale name — a halted listing — does not keep the whole tier awake.
		expect(captureSettled(['2026-11-05', '2026-11-05', '2026-10-30'], '2026-11-05', '2026-11-05')).toBe(true);
		// Nothing to compare against: as before.
		expect(captureSettled(['2026-11-04'], undefined, '2026-11-04')).toBe(true);
	});

	it("AAPL's headline is Thursday's official close and its move from Wednesday's", () => {
		const c = confirmClose('2026-11-05', aapl, { px: 349.51, date: '2026-11-04' })!;
		expect(c).toMatchObject({ px: 344.17, date: '2026-11-05', prevClose: 349.51, volume: 75_678_950 });
		expect(c.pct).toBeCloseTo(-1.5279, 3);
		expect(c.change).toBeCloseTo(-5.34, 6);
	});

	it("NVDA's bars have no Thursday yet: Wednesday's close stays dated Wednesday, with no move", () => {
		const c = confirmClose('2026-11-05', nvda, { px: 200.13, date: '2026-11-04', pct: -3.174 });
		expect(c).toEqual({ px: 200.13, date: '2026-11-04' });
	});

	/**
	 * 9 December 2026 at 16:47 ET, recorded: the daily bars end on the 8th
	 * ($354.05), the store was restarted after the close so it holds AAPL's
	 * close with no move, and the quote page states "Closed at Dec 9, 2026
	 * 4:00 PM ET", $352.50, −1.55.
	 */
	describe('the evening a restarted store holds a close and no move', () => {
		const bars = [
			{ date: '2026-12-04', close: 345.87 },
			{ date: '2026-12-07', close: 349.46 },
			{ date: '2026-12-08', close: 354.05 }
		];
		const held = { px: 352.5, date: '2026-12-09' };
		const page = { date: '2026-12-09', px: 352.5, change: -1.55, pct: -0.44 };

		it('takes the move from the quote page that states the same session and close', () => {
			const c = confirmClose('2026-12-09', bars, held, page)!;
			expect(c).toMatchObject({ px: 352.5, date: '2026-12-09', change: -1.55 });
			expect(c.prevClose).toBeCloseTo(354.05, 6);
			// The change over the close before, not the page's rounded −0.44.
			expect(c.pct).toBeCloseTo(-0.43779, 4);
		});

		it('without the page, the close keeps no move', () => {
			expect(confirmClose('2026-12-09', bars, held)).toBe(held);
			expect(confirmClose('2026-12-09', bars, held, undefined)).toEqual({ px: 352.5, date: '2026-12-09' });
		});

		it("a page dated to another session, or stating another close, gives no move", () => {
			const yesterday = { date: '2026-12-08', px: 354.05, change: 4.59, pct: 1.31 };
			expect(confirmClose('2026-12-09', bars, held, yesterday)).toEqual(held);
			const other = { ...page, px: 352.6 };
			expect(confirmClose('2026-12-09', bars, held, other)).toEqual(held);
		});

		it('a held close already carrying a move is kept, and a close of another session gains none', () => {
			const moved = { ...held, pct: -0.44, change: -1.55, prevClose: 354.05 };
			expect(confirmClose('2026-12-09', bars, moved, { ...page, change: -9 })).toBe(moved);
			expect(confirmClose('2026-12-10', bars, held, page)).toEqual({ px: 352.5, date: '2026-12-09' });
		});

		it('the bars, once they hold the session, win over the page', () => {
			const c = confirmClose('2026-12-09', [...bars, { date: '2026-12-09', close: 352.5 }], held, {
				...page,
				change: -9
			})!;
			expect(c.change).toBeCloseTo(-1.55, 6);
		});
	});

	it('keeps a held close of the last session as it was, and takes it as it is without a calendar', () => {
		const held = { px: 182.3, date: '2026-11-05', pct: -8.9, prevClose: 200.13 };
		expect(confirmClose('2026-11-05', nvda, held)).toBe(held);
		expect(confirmClose(undefined, aapl, held)).toBe(held);
		expect(confirmClose('2026-11-05', [], undefined)).toBeUndefined();
	});
});

describe('captureSettled and the moves a capture gave', () => {
	const dates = Array(503).fill('2026-11-06');

	it('does not settle a capture with a close for every name and a move for none', () => {
		// 6 November 2026, 16:05 ET: 503 closes dated to the calendar's last session, no moves.
		expect(captureSettled(dates, '2026-11-06', '2026-11-06', Array(503).fill(false))).toBe(false);
		expect(captureSettled(dates, undefined, undefined, Array(503).fill(false))).toBe(false);
	});

	it('settles once most names have a move, and a few without one do not hold it awake', () => {
		expect(captureSettled(dates, '2026-11-06', '2026-11-06', Array(503).fill(true))).toBe(true);
		const few = [...Array(500).fill(true), false, false, false];
		expect(captureSettled(dates, '2026-11-06', '2026-11-06', few)).toBe(true);
		// Without flags it decides on the dates alone, as before.
		expect(captureSettled(dates, '2026-11-06', '2026-11-06')).toBe(true);
	});
});

describe('closeDateOf in the Night Session (10–11 December 2026)', () => {
	it("dates a night trade before midnight to that day's close: AAPL, 9:42 PM", () => {
		expect(closeDateOf('Dec 10, 2026 9:42 PM ET', 'night')).toBe('2026-12-10');
		expect(closeDateOf('Dec 10, 2026 10:37 PM ET', 'night')).toBe('2026-12-10');
	});

	it('leaves a night trade after midnight undated: it is stamped the next day', () => {
		expect(closeDateOf('Dec 11, 2026 1:32 AM ET', 'night')).toBeUndefined();
		expect(closeDateOf('Dec 11, 2026 12:16 AM ET', 'night')).toBeUndefined();
	});

	it("leaves the evening's trade undated: its row's change runs from the close before", () => {
		// KRUS $19.38 −0.98 at 7:30 PM, from Wednesday's $20.36.
		expect(closeDateOf('Dec 10, 2026 7:30 PM ET', 'night')).toBeUndefined();
		expect(closeDateOf('Dec 10, 2026 4:10 PM ET', 'night')).toBeUndefined();
		expect(closeDateOf('Dec 10, 2026', 'night')).toBeUndefined();
	});
});

describe('nightTrade', () => {
	it('is a trade from 21:00 to 04:00', () => {
		expect(nightTrade('Dec 10, 2026 9:42 PM ET')).toBe(true);
		expect(nightTrade('Dec 10, 2026 9:00 PM ET')).toBe(true);
		expect(nightTrade('Dec 11, 2026 1:32 AM ET')).toBe(true);
		expect(nightTrade('Dec 11, 2026 12:16 AM ET')).toBe(true);
		expect(nightTrade('Dec 11, 2026 3:59 AM ET')).toBe(true);
	});

	it("is not the evening's trade, the pre-market's, a bare date or nothing", () => {
		expect(nightTrade('Dec 10, 2026 7:30 PM ET')).toBe(false);
		expect(nightTrade('Dec 10, 2026 8:59 PM ET')).toBe(false);
		expect(nightTrade('Dec 11, 2026 4:00 AM ET')).toBe(false);
		expect(nightTrade('Dec 10, 2026')).toBe(false);
		expect(nightTrade(undefined)).toBe(false);
	});
});

