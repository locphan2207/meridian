import { describe, expect, it } from 'vitest';
import {
	BATCH_SIZE,
	PROBE_MS,
	PROMOTED_MAX,
	RESETTLE_MS,
	batches,
	headline,
	isLive,
	isStale,
	merge,
	nextDue,
	planTiers,
	previousClosesConfirmed,
	promotedAt,
	type Entry,
	type Quoted,
	type SessionJoin
} from './priceStore';

const roster = Array.from({ length: 1200 }, (_, i) => `N${i}`);

describe('planTiers', () => {
	it('puts funds, promoted, the top names and index members outside them in fast; the rest in slow', () => {
		const plan = planTiers({
			roster,
			members: ['N5', 'N1100', 'BRK/B'],
			funds: ['SPY', 'XLK'],
			promoted: ['N1150']
		});
		expect(plan.fast.slice(0, 3)).toEqual(['SPY', 'XLK', 'N1150']);
		expect(plan.fast).toContain('N999');
		expect(plan.fast).not.toContain('N1000');
		expect(plan.fast).toContain('N1100');
		// A member the roster does not carry is still priced.
		expect(plan.fast).toContain('BRK/B');
		expect(plan.fast).toHaveLength(2 + 1 + 1000 + 2);
		expect(plan.slow).toHaveLength(1200 - 1000 - 2);
		expect(plan.slow).not.toContain('N1100');
		expect(plan.slow).not.toContain('N1150');
	});

	it('holds every name in exactly one tier', () => {
		const plan = planTiers({
			roster,
			members: roster.slice(0, 600),
			funds: ['SPY'],
			promoted: ['N5', 'N1199']
		});
		const all = [...plan.fast, ...plan.slow];
		expect(new Set(all).size).toBe(all.length);
		expect(new Set(all)).toEqual(new Set([...roster, 'SPY']));
	});

	it('caps promotion', () => {
		const promoted = Array.from({ length: PROMOTED_MAX + 10 }, (_, i) => `P${i}`);
		const plan = planTiers({ roster: [], members: [], funds: [], promoted });
		expect(plan.fast).toHaveLength(PROMOTED_MAX);
	});

	it('takes the size of the top from its argument', () => {
		expect(planTiers({ roster, members: [], funds: [], promoted: [] }, 10).fast).toEqual(roster.slice(0, 10));
	});
});

describe('promotedAt', () => {
	it('keeps the window, most recent first', () => {
		const noted = new Map([
			['OLD', 0],
			['A', 9_000],
			['B', 10_000]
		]);
		expect(promotedAt(noted, 10_000, 5_000)).toEqual(['B', 'A']);
	});
});

describe('batches', () => {
	it('groups by twenty, the last short', () => {
		const out = batches(Array.from({ length: 45 }, (_, i) => i));
		expect(out.map((b) => b.length)).toEqual([BATCH_SIZE, BATCH_SIZE, 5]);
		expect(out.flat()).toEqual(Array.from({ length: 45 }, (_, i) => i));
	});

	it('answers nothing for nothing, and refuses a size below one', () => {
		expect(batches([])).toEqual([]);
		expect(() => batches([1], 0)).toThrow();
	});
});

const q = (px: number, pct: number, extra: Partial<Quoted> = {}): Quoted => ({
	px,
	pct,
	session: 'regular',
	...extra
});

describe('merge', () => {
	it('writes what a batch priced, stamped with its time', () => {
		const held = new Map<string, Entry>();
		const count = merge(
			held,
			[
				{
					symbols: ['A', 'B'],
					quotes: new Map([
						['A', q(10, 1)],
						['B', q(20, -1)]
					])
				}
			],
			1000
		);
		expect(count).toEqual({ priced: 2, unanswered: 0, failed: 0, behind: 0, kept: 0 });
		expect(held.get('A')).toMatchObject({ px: 10, pct: 1, session: 'regular', at: 1000 });
		expect(held.get('A')!.sessionPrev!.close).toBeCloseTo(10 / 1.01, 9);
	});

	it("keeps the session's previous close, dated, through the sweeps after the close", () => {
		const held = new Map<string, Entry>();
		// 18 November 2026, 15:59:40 ET and 16:40 ET.
		const inSession = Date.UTC(2026, 10, 18, 20, 59, 40);
		const after = Date.UTC(2026, 10, 18, 21, 40);
		merge(held, [{ symbols: ['AAPL'], quotes: new Map([['AAPL', q(352.4, 0.14, { change: 0.49 })]]) }], inSession);
		expect(held.get('AAPL')!.sessionPrev).toEqual({ date: '2026-11-18', close: 352.4 - 0.49 });
		merge(
			held,
			[{ symbols: ['AAPL'], quotes: new Map([['AAPL', q(351.65, -0.23, { change: -0.8, session: 'post', prevClose: 352.78 })]]) }],
			after
		);
		expect(held.get('AAPL')).toMatchObject({ px: 351.65, prevClose: 352.78, at: after });
		expect(held.get('AAPL')!.sessionPrev!.close).toBeCloseTo(351.91, 9);
		// A store started after the close has none.
		const cold = new Map<string, Entry>();
		merge(cold, [{ symbols: ['AAPL'], quotes: new Map([['AAPL', q(351.65, -0.23, { session: 'post' })]]) }], after);
		expect(cold.get('AAPL')!.sessionPrev).toBeUndefined();
	});

	it('keeps the previous value and its time for a failed batch, never blanking it', () => {
		const held = new Map<string, Entry>([['A', { ...q(10, 1), at: 1000 }]]);
		const count = merge(held, [{ symbols: ['A', 'C'], error: new Error('refused') }], 2000);
		expect(count).toEqual({ priced: 0, unanswered: 0, failed: 2, behind: 0, kept: 0 });
		expect(held.get('A')).toEqual({ ...q(10, 1), at: 1000 });
		// Never priced, still absent rather than zero.
		expect(held.has('C')).toBe(false);
	});

	it('keeps a name an answering batch left out, at its old time', () => {
		const held = new Map<string, Entry>([['A', { ...q(10, 1), at: 1000 }]]);
		const count = merge(held, [{ symbols: ['A', 'B'], quotes: new Map([['B', q(5, 0)]]) }], 2000);
		expect(count).toEqual({ priced: 1, unanswered: 1, failed: 0, behind: 0, kept: 0 });
		expect(held.get('A')!.at).toBe(1000);
		expect(held.get('B')!.at).toBe(2000);
	});

	it('mixes good and failed batches in one sweep', () => {
		const held = new Map<string, Entry>([['X', { ...q(1, 0), at: 1 }]]);
		const count = merge(
			held,
			[
				{ symbols: ['A'], quotes: new Map([['A', q(10, 1)]]) },
				{ symbols: ['X'], error: new Error('timeout') }
			],
			5
		);
		expect(count).toEqual({ priced: 1, unanswered: 0, failed: 1, behind: 0, kept: 0 });
		expect(held.get('X')!.at).toBe(1);
	});
});

const join = (
	basis: SessionJoin['basis'],
	rows: Record<string, { close: number; pct?: number }>
): SessionJoin => ({
	basis,
	date: '2026-11-04',
	screened: (s) => rows[s]
});

describe('headline', () => {
	it('is the live quote during the regular session', () => {
		const h = headline({ ...q(110, 10, { change: 10 }), at: 1 }, undefined, 'A');
		expect(h).toEqual({
			px: 110,
			pct: 10,
			change: 10,
			session: 'regular',
			basis: 'live'
		});
	});

	it('derives the change from the move when the feed did not state one', () => {
		expect(headline({ ...q(110, 10), at: 1 }, undefined, 'A')!.change).toBeCloseTo(10, 9);
	});

	it('outside the session is the last close, never the extended print', () => {
		// AAPL after hours: $338.75, −$0.75 from a $339.50 close; the screener
		// one session behind at $342.94.
		const entry: Entry = {
			px: 338.75,
			pct: -0.22,
			change: -0.75,
			session: 'post',
			lastClose: 339.5,
			at: 1
		};
		const h = headline(entry, join('previous', { AAPL: { close: 342.94, pct: 0.4 } }), 'AAPL')!;
		expect(h.px).toBe(339.5);
		expect(h.pct).toBeCloseTo(-1.0031, 3);
		expect(h.change).toBeCloseTo(339.5 - 342.94, 9);
		expect(h).toMatchObject({
			basis: 'close',
			session: 'post',
			closeDate: '2026-11-04'
		});
	});

	it("takes the screener's move when it is on the last session", () => {
		const entry: Entry = {
			px: 50,
			pct: 2,
			session: 'pre',
			lastClose: 49,
			at: 1
		};
		const h = headline(entry, join('last', { A: { close: 49, pct: -3 } }), 'A')!;
		expect(h).toMatchObject({ px: 49, pct: -3, basis: 'close' });
	});

	it('uses the stated change of a name nothing has traded in since the close', () => {
		// AEE at its close: $104.01, −1.95% for the session, −$2.07.
		const entry: Entry = {
			px: 104.01,
			pct: 0,
			change: -2.07,
			session: 'pre',
			lastClose: 104.01,
			closeMove: -1.95,
			at: 1
		};
		const h = headline(entry, join(undefined, {}), 'AEE')!;
		expect(h).toMatchObject({ px: 104.01, pct: -1.95, change: -2.07 });
	});

	it('keeps the close with no move when the join cannot establish one', () => {
		const entry: Entry = {
			px: 20,
			pct: 1,
			change: 0.2,
			session: 'closed',
			lastClose: 19.8,
			at: 1
		};
		const h = headline(entry, join(undefined, {}), 'A')!;
		expect(h).toEqual({
			px: 19.8,
			pct: undefined,
			change: undefined,
			session: 'closed',
			basis: 'close',
			closeDate: '2026-11-04'
		});
	});

	it('has no headline outside the session without a close', () => {
		expect(headline({ px: 20, pct: 1, session: 'post', at: 1 }, undefined, 'A')).toBeUndefined();
	});
});

describe('isStale', () => {
	it("is stale when its tier's last sweep did not reprice it", () => {
		expect(isStale(100, { lastSweepStart: 200, cadenceMs: 20_000, live: false }, 300)).toBe(true);
		expect(isStale(250, { lastSweepStart: 200, cadenceMs: 20_000, live: false }, 300)).toBe(false);
	});

	it('is stale past three cycles while sweeps should run, and a close does not age', () => {
		expect(isStale(0, { cadenceMs: 20_000, live: true }, 60_001)).toBe(true);
		expect(isStale(0, { cadenceMs: 20_000, live: true }, 59_000)).toBe(false);
		expect(isStale(0, { cadenceMs: 20_000, live: false }, 10 * 3_600_000)).toBe(false);
	});
});

describe('scheduling', () => {
	const thursday = (h: number, m = 0) => ({ weekday: 4, minutes: h * 60 + m });
	const cad = { cadenceMs: 20_000, outsideMs: 0 };

	it('is live in the window unless the feed says otherwise past the grace', () => {
		expect(isLive(thursday(10), 'regular')).toBe(true);
		expect(isLive(thursday(9, 26), 'pre')).toBe(true);
		expect(isLive(thursday(10), 'closed')).toBe(false);
		expect(isLive(thursday(10), undefined)).toBe(true);
		expect(isLive(thursday(16, 30), 'regular')).toBe(false);
		expect(isLive({ weekday: 6, minutes: 600 }, 'regular')).toBe(false);
	});

	it('sweeps at cadence while live', () => {
		expect(nextDue('fast', { lastStart: 1000, lastSession: 'regular' }, cad, thursday(11), 'regular')).toBe(
			21_000
		);
	});

	it('sweeps at once when it has never swept, at any hour', () => {
		expect(nextDue('slow', {}, cad, { weekday: 0, minutes: 120 }, undefined)).toBe(-Infinity);
	});

	it('captures the close once after the session and then rests', () => {
		// Last sweep still read the session: keep sweeping until one reads it closed.
		expect(nextDue('slow', { lastStart: 0, lastSession: 'regular' }, cad, thursday(16, 20), 'regular')).toBe(
			20_000
		);
		expect(
			nextDue('slow', { lastStart: 0, lastSession: 'post' }, cad, thursday(16, 20), 'post')
		).toBeUndefined();
		expect(
			nextDue('fast', { lastStart: 0, lastSession: 'closed' }, cad, { weekday: 6, minutes: 600 }, 'closed')
		).toBeUndefined();
	});

	it('repeats outside the session when asked to', () => {
		const outside = { cadenceMs: 20_000, outsideMs: 60_000 };
		expect(nextDue('fast', { lastStart: 0, lastSession: 'pre' }, outside, thursday(5), 'pre')).toBe(60_000);
	});

	it('probes for a late open on a holiday with the fast tier only', () => {
		expect(nextDue('fast', { lastStart: 0, lastSession: 'closed' }, cad, thursday(11), 'closed')).toBe(
			PROBE_MS
		);
		expect(
			nextDue('slow', { lastStart: 0, lastSession: 'closed' }, cad, thursday(11), 'closed')
		).toBeUndefined();
	});

	it("holds every tier through the gate's cool-down", () => {
		expect(
			nextDue(
				'fast',
				{ lastStart: 0, lastSession: 'regular', holdUntil: 90_000 },
				cad,
				thursday(11),
				'regular'
			)
		).toBe(90_000);
		expect(nextDue('slow', { holdUntil: 90_000 }, cad, thursday(11), undefined)).toBe(90_000);
	});
});

/**
 * Production at about 20:17 ET on Thursday 5 November 2026: the store read
 * AAPL and NVDA from a batch quote that had rolled back to Wednesday —
 * "Market Closed", stamped "Nov 4, 2026" — while the join was dated Thursday
 * with the screener a session behind on Wednesday's closes. The header showed
 * AAPL at $349.51 "+0.00% (+17.61)" and NVDA at $200.13, +0.00%.
 */
describe('the evening the quotes rolled back', () => {
	const aapl: Entry = {
		px: 349.51,
		pct: 5.31,
		change: 17.61,
		session: 'closed',
		lastClose: 349.51,
		closeMove: 5.31,
		at: 1
	};
	const nvda: Entry = { ...aapl, px: 200.13, pct: -3.17, change: -6.56, lastClose: 200.13, closeMove: -3.17 };
	const screened: Record<string, { close: number; pct: number }> = {
		AAPL: { close: 349.51, pct: 5.306 },
		NVDA: { close: 200.13, pct: -3.174 }
	};
	const thursday: SessionJoin = {
		basis: 'previous',
		date: '2026-11-05',
		last: '2026-11-05',
		screened: (s) => screened[s]
	};

	it('never reads a session-old close as +0.00%: no move, and the close keeps its own date', () => {
		for (const [s, e] of [
			['AAPL', aapl],
			['NVDA', nvda]
		] as const) {
			const h = headline({ ...e, closeDate: '2026-11-04' }, thursday, s)!;
			expect(h).toEqual({ px: e.lastClose, session: 'closed', basis: 'close', closeDate: '2026-11-04' });
		}
	});

	it('catches it undated too: the row says +5.31% for the session, the join 0, so neither is used', () => {
		// The same row as before closes were dated, and no calendar: the old
		// answer was a move of 0 with the row's +17.61 as its change.
		const h = headline(aapl, { ...thursday, last: undefined }, 'AAPL')!;
		expect(h.pct).toBeUndefined();
		expect(h.change).toBeUndefined();
		expect(h.px).toBe(349.51);
	});

	it('a join dated to another session than the calendar establishes no move', () => {
		const h = headline(aapl, { ...thursday, basis: 'last', date: '2026-11-04' }, 'AAPL')!;
		expect(h.pct).toBeUndefined();
		expect(h.closeDate).toBe('2026-11-04');
	});

	it("keeps Thursday's close when the rolled-back row arrives later, and the time it was read", () => {
		const thursdayClose: Entry = {
			px: 343.32,
			pct: -0.25,
			change: -0.85,
			session: 'post',
			lastClose: 344.17,
			closeDate: '2026-11-05',
			at: 5
		};
		const held = new Map<string, Entry>([['AAPL', thursdayClose]]);
		const rolledBack = new Map([['AAPL', { ...aapl, closeDate: '2026-11-04' }]]);
		const count = merge(held, [{ symbols: ['AAPL'], quotes: rolledBack }], 9);
		expect(count).toEqual({ priced: 0, unanswered: 0, failed: 0, behind: 1, kept: 0 });
		expect(held.get('AAPL')).toMatchObject({ lastClose: 344.17, closeDate: '2026-11-05', at: 5 });
	});

	it('an unsettled capture is read again in fifteen minutes; a settled one rests', () => {
		const cad = { cadenceMs: 20_000, outsideMs: 0 };
		const evening = { weekday: 4, minutes: 20 * 60 + 17 };
		const state = { lastStart: 0, lastSession: 'closed' as const };
		expect(nextDue('fast', { ...state, settled: false }, cad, evening, 'closed')).toBe(RESETTLE_MS);
		expect(RESETTLE_MS).toBe(15 * 60_000);
		expect(nextDue('slow', { ...state, settled: true }, cad, evening, 'closed')).toBeUndefined();
	});
});

/**
 * 6 November 2026 at 16:38 ET, copied from the live answers: the screener
 * still read Nov 5, at AAPL $345.15 where Nov 5 closed at $344.17, so the
 * join could not be dated; the batch quote stated today's close (price less
 * its after-hours change) and the official close before it.
 */
describe('previousClosesConfirmed and the move it allows', () => {
	const anchor = { date: '2026-11-06', symbol: 'AAPL', close: 342.37, change: -1.8 };
	const aapl: Entry = {
		px: 341.9,
		pct: -0.14,
		change: -0.47,
		session: 'post',
		lastClose: 342.37,
		closeDate: '2026-11-06',
		prevClose: 344.17,
		at: 1
	};
	const nvda: Entry = {
		px: 187.55,
		pct: 0.49,
		change: 0.91,
		session: 'post',
		lastClose: 186.64,
		closeDate: '2026-11-06',
		prevClose: 181.6,
		sessionPrev: { date: '2026-11-06', close: 181.6 },
		at: 1
	};
	// The screener a session behind at a price that is not that session's close.
	const undated: SessionJoin = {
		date: '2026-11-06',
		last: '2026-11-06',
		anchor,
		screened: (s) => ({ AAPL: { close: 345.15 }, NVDA: { close: 182.29 } })[s]
	};

	it("confirms the session when the anchor's row holds the quote page's close and the close before it", () => {
		expect(previousClosesConfirmed(anchor, aapl)).toBe('2026-11-06');
	});

	it('confirms nothing on a row of another session, another close, or no previous close', () => {
		expect(previousClosesConfirmed(anchor, { ...aapl, closeDate: '2026-11-05' })).toBeUndefined();
		expect(previousClosesConfirmed(anchor, { ...aapl, closeDate: undefined })).toBeUndefined();
		expect(previousClosesConfirmed(anchor, { ...aapl, lastClose: 341.9 })).toBeUndefined();
		// A previous close a session off: Nov 4's $349.51.
		expect(previousClosesConfirmed(anchor, { ...aapl, prevClose: 349.51 })).toBeUndefined();
		expect(previousClosesConfirmed(anchor, { ...aapl, prevClose: undefined })).toBeUndefined();
		expect(previousClosesConfirmed(undefined, aapl)).toBeUndefined();
		expect(previousClosesConfirmed(anchor, undefined)).toBeUndefined();
	});

	it('is no move without the confirmation, as before', () => {
		const h = headline(nvda, undated, 'NVDA')!;
		expect(h).toMatchObject({ px: 186.64, basis: 'close', closeDate: '2026-11-06' });
		expect(h.pct).toBeUndefined();
		expect(h.change).toBeUndefined();
	});

	it("measures a confirmed row's close from its own previous close", () => {
		const h = headline(nvda, undated, 'NVDA', '2026-11-06')!;
		expect(h.px).toBe(186.64);
		expect(h.change).toBeCloseTo(5.04, 9);
		expect(h.pct).toBeCloseTo((186.64 / 181.6 - 1) * 100, 9);
		expect(h).toMatchObject({ basis: 'close', session: 'post', closeDate: '2026-11-06' });
	});

	it("never measures a row dated to another session, or a confirmation that is not the calendar's last", () => {
		expect(headline({ ...nvda, closeDate: '2026-11-05' }, undated, 'NVDA', '2026-11-06')!.pct).toBeUndefined();
		expect(headline(nvda, { ...undated, last: '2026-11-09' }, 'NVDA', '2026-11-06')!.pct).toBeUndefined();
		expect(headline({ ...nvda, prevClose: undefined }, undated, 'NVDA', '2026-11-06')!.pct).toBeUndefined();
	});

	it('reads a previous close equal to the close as a row rolled forward, not a flat day', () => {
		const rolled = { ...nvda, prevClose: 186.64 };
		const h = headline(rolled, undated, 'NVDA', '2026-11-06')!;
		expect(h.px).toBe(186.64);
		expect(h.pct).toBeUndefined();
		expect(h.change).toBeUndefined();
	});

	it('leaves a move the join established as the join had it', () => {
		const last: SessionJoin = { ...undated, basis: 'last', screened: () => ({ close: 186.64, pct: 2.78 }) };
		expect(headline(nvda, last, 'NVDA', '2026-11-06')!.pct).toBe(2.78);
	});
});

describe('a fund after the close: no screener row', () => {
	// 18 November 2026, 17:47 ET, as Nasdaq answered: SPY's batch row after
	// hours, its previous close a session stale (the 16th's $739.95, not the
	// 17th's $732.44), and its quote page's "Closed at Nov 18, 2026 4:00 PM ET".
	const spy: Entry = {
		px: 729.961,
		pct: -0.04,
		change: -0.289,
		session: 'post',
		lastClose: 730.25,
		closeDate: '2026-11-18',
		prevClose: 739.95,
		at: 1
	};
	const anchor = { date: '2026-11-18', symbol: 'AAPL', close: 352.45, change: 0.54 };
	const stated = { date: '2026-11-18', px: 730.25, change: -2.19, pct: -0.3 };
	// The screener dated and on the last session — but it carries no ETF.
	const join: SessionJoin = {
		basis: 'last',
		date: '2026-11-18',
		last: '2026-11-18',
		anchor,
		screened: (s) => (s === 'AAPL' ? { close: 352.45, pct: 0.15 } : undefined)
	};
	const withStated: SessionJoin = { ...join, stated: (s) => (s === 'SPY' ? stated : undefined) };

	it('has no move from the join or an unconfirmed previous close, as production read it', () => {
		const h = headline(spy, join, 'SPY')!;
		expect(h).toMatchObject({ px: 730.25, basis: 'close', closeDate: '2026-11-18' });
		expect(h.pct).toBeUndefined();
		expect(h.change).toBeUndefined();
	});

	it("takes the session's move from its own quote page, dated and at the row's close", () => {
		const h = headline(spy, withStated, 'SPY')!;
		expect(h).toMatchObject({ px: 730.25, change: -2.19, session: 'post', basis: 'close', closeDate: '2026-11-18' });
		// From the stated change, not the page's rounded −0.30%.
		expect(h.pct).toBeCloseTo((-2.19 / 732.44) * 100, 9);
	});

	it('without the quote page, measures from a confirmed previous close, as a stock', () => {
		const h = headline(
			{ ...spy, prevClose: 732.44, sessionPrev: { date: '2026-11-18', close: 732.44 } },
			join,
			'SPY',
			'2026-11-18'
		)!;
		expect(h.change).toBeCloseTo(-2.19, 9);
		expect(h.pct).toBeCloseTo((730.25 / 732.44 - 1) * 100, 9);
	});

	it("prefers the quote page to a confirmation that was the anchor's row, not this one", () => {
		// The anchor's row was right, SPY's a session stale: −1.31% would be the 16th to the 18th.
		const h = headline(spy, withStated, 'SPY', '2026-11-18')!;
		expect(h.change).toBe(-2.19);
		expect(h.pct).toBeCloseTo(-0.299, 3);
	});

	it('never reads a stale session, another close, or the extended print as the move', () => {
		// The quote page still on the 17th.
		const old: SessionJoin = { ...join, stated: () => ({ ...stated, date: '2026-11-17' }) };
		expect(headline(spy, old, 'SPY')!.pct).toBeUndefined();
		// The row's close is not the page's: another publication.
		expect(headline({ ...spy, lastClose: 729.961 }, withStated, 'SPY')!.pct).toBeUndefined();
		// The row dated to another session than the calendar's last.
		expect(headline({ ...spy, closeDate: '2026-11-17' }, withStated, 'SPY')!.pct).toBeUndefined();
		// The join dated to another session.
		expect(headline(spy, { ...withStated, date: '2026-11-17' }, 'SPY')!.pct).toBeUndefined();
		// No calendar: the row's own date must be the page's.
		expect(headline({ ...spy, closeDate: undefined }, { ...withStated, last: undefined }, 'SPY')!.pct).toBeUndefined();
		expect(headline(spy, { ...withStated, last: undefined }, 'SPY')!.change).toBe(-2.19);
		// No row close at all.
		expect(headline({ ...spy, lastClose: undefined }, withStated, 'SPY')).toBeUndefined();
	});

	it("pre-market, an undated row is measured once its close is the page's and the page is the last session", () => {
		const pre: Entry = { ...spy, session: 'pre', closeDate: undefined, prevClose: undefined };
		expect(headline(pre, withStated, 'SPY')!.change).toBe(-2.19);
	});

	it('leaves a stock the join priced as the join had it', () => {
		const aapl: Entry = { px: 351.65, pct: -0.23, change: -0.8, session: 'post', lastClose: 352.45, closeDate: '2026-11-18', at: 1 };
		const page: SessionJoin = { ...join, stated: () => ({ date: '2026-11-18', px: 352.45, change: 9, pct: 9 }) };
		expect(headline(aapl, page, 'AAPL')!.pct).toBe(0.15);
	});
});

describe('a row whose own previous close is a session stale', () => {
	// 18 November 2026 after the close: the anchor's row stated the 17th's
	// close, confirming the session, while AAPL's stated the 16th's ($352.78)
	// — as 408 of 503 S&P rows did that evening. The 17th's was $351.91.
	const anchor = { date: '2026-11-18', symbol: 'MSFT', close: 508.29, change: 2.05 };
	const undated: SessionJoin = { date: '2026-11-18', last: '2026-11-18', anchor, screened: () => undefined };
	const aapl: Entry = {
		px: 351.65,
		pct: -0.23,
		change: -0.8,
		session: 'post',
		lastClose: 352.45,
		closeDate: '2026-11-18',
		prevClose: 352.78,
		sessionPrev: { date: '2026-11-18', close: 351.91 },
		at: 1
	};

	it('has no move, never the 16th-to-18th −0.09%', () => {
		const h = headline(aapl, undated, 'AAPL', '2026-11-18')!;
		expect(h).toMatchObject({ px: 352.45, basis: 'close', closeDate: '2026-11-18' });
		expect(h.pct).toBeUndefined();
		expect(h.change).toBeUndefined();
	});

	it("measures the row once its previous close is the one the session's live move used", () => {
		const h = headline({ ...aapl, prevClose: 351.91 }, undated, 'AAPL', '2026-11-18')!;
		expect(h.change).toBeCloseTo(0.54, 9);
		expect(h.pct).toBeCloseTo((352.45 / 351.91 - 1) * 100, 9);
	});

	it('vouches for nothing without a capture from that session', () => {
		const right = { ...aapl, prevClose: 351.91 };
		expect(headline({ ...right, sessionPrev: undefined }, undated, 'AAPL', '2026-11-18')!.pct).toBeUndefined();
		// Yesterday's capture, the store having slept through today's session.
		expect(
			headline({ ...right, sessionPrev: { date: '2026-11-17', close: 351.91 } }, undated, 'AAPL', '2026-11-18')!.pct
		).toBeUndefined();
	});

	it('leaves a move the join established as the join had it', () => {
		const previous: SessionJoin = { ...undated, basis: 'previous', screened: () => ({ close: 351.91 }) };
		expect(headline(aapl, previous, 'AAPL', '2026-11-18')!.pct).toBeCloseTo((352.45 / 351.91 - 1) * 100, 9);
	});
});

describe('the Night Session (10–11 December 2026)', () => {
	/** AAPL as the store captured it after the close, and the night rows' readings of it. */
	const captured: Entry = {
		px: 341.39,
		pct: -3.09,
		change: -10.88,
		session: 'closed',
		lastClose: 341.39,
		closeMove: -3.09,
		closeDate: '2026-12-10',
		prevClose: 352.27,
		at: 1000
	};
	// 21:42 ET: the night print, dated by its stamp to Thursday's close.
	const at2142: Quoted = {
		px: 340.55,
		pct: -0.26,
		change: -0.88,
		session: 'night',
		lastClose: 341.43,
		closeDate: '2026-12-10',
		prevClose: 352.27
	};
	// 01:32 ET: after midnight, undated.
	const at0132: Quoted = {
		px: 341.93,
		pct: 0.15,
		change: 0.5,
		session: 'night',
		lastClose: 341.43
	};
	// KRUS at either: its last trade the evening's, so no close at all.
	const krus: Quoted = {
		px: 19.38,
		pct: -4.81,
		change: -0.98,
		session: 'night'
	};

	it('a night row never replaces a held close, or takes it away', () => {
		for (const q of [at2142, at0132, krus]) {
			const held = new Map<string, Entry>([['X', { ...captured }]]);
			const count = merge(held, [{ symbols: ['X'], quotes: new Map([['X', q]]) }], 2000);
			expect(count).toEqual({
				priced: 0,
				unanswered: 0,
				failed: 0,
				behind: 0,
				kept: 1
			});
			expect(held.get('X')).toEqual(captured);
		}
	});

	it('a night row with a later close does replace it, and one fills a name the store does not hold', () => {
		const held = new Map<string, Entry>([['X', { ...captured, closeDate: '2026-12-09' }]]);
		merge(
			held,
			[
				{
					symbols: ['X', 'Y'],
					quotes: new Map([
						['X', at2142],
						['Y', at0132]
					])
				}
			],
			2000
		);
		expect(held.get('X')).toMatchObject({
			px: 340.55,
			lastClose: 341.43,
			closeDate: '2026-12-10',
			at: 2000
		});
		expect(held.get('Y')).toMatchObject({
			lastClose: 341.43,
			session: 'night'
		});
	});

	it("headlines a night row's close and never its print", () => {
		const join: SessionJoin = {
			date: '2026-12-10',
			last: '2026-12-10',
			screened: () => undefined
		};
		expect(headline({ ...at0132, at: 1 }, join, 'AAPL')).toMatchObject({
			px: 341.43,
			basis: 'close',
			closeDate: '2026-12-10',
			session: 'night'
		});
		// No close and no join on the last session: no headline, never the print.
		expect(headline({ ...krus, at: 1 }, join, 'KRUS')).toBeUndefined();
	});

	it('rests on a captured close through the night, at no cadence (A2)', () => {
		const cad = { cadenceMs: 20_000, outsideMs: 0 };
		const thursdayNight = { weekday: 4, minutes: 21 * 60 + 42 };
		const fridayNight = { weekday: 5, minutes: 60 + 32 };
		for (const clock of [thursdayNight, fridayNight]) {
			expect(
				nextDue(
					'fast',
					{ lastStart: 1000, lastSession: 'night', settled: true },
					cad,
					clock,
					'night'
				)
			).toBeUndefined();
			expect(
				nextDue(
					'slow',
					{ lastStart: 1000, lastSession: 'night', settled: true },
					cad,
					clock,
					'night'
				)
			).toBeUndefined();
			expect(isLive(clock, 'night')).toBe(false);
		}
		// Before this, a night sweep's session was nothing, and the store swept at cadence all night.
		expect(
			nextDue('fast', { lastStart: 1000, lastSession: undefined }, cad, thursdayNight, undefined)
		).toBe(21_000);
	});
});

