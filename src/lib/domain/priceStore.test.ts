import { describe, expect, it } from 'vitest';
import {
	BATCH_SIZE,
	PROBE_MS,
	PROMOTED_MAX,
	batches,
	headline,
	isLive,
	isStale,
	merge,
	nextDue,
	planTiers,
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
		expect(count).toEqual({ priced: 2, unanswered: 0, failed: 0 });
		expect(held.get('A')).toEqual({
			px: 10,
			pct: 1,
			session: 'regular',
			at: 1000
		});
	});

	it('keeps the previous value and its time for a failed batch, never blanking it', () => {
		const held = new Map<string, Entry>([['A', { ...q(10, 1), at: 1000 }]]);
		const count = merge(held, [{ symbols: ['A', 'C'], error: new Error('refused') }], 2000);
		expect(count).toEqual({ priced: 0, unanswered: 0, failed: 2 });
		expect(held.get('A')).toEqual({ ...q(10, 1), at: 1000 });
		// Never priced, still absent rather than zero.
		expect(held.has('C')).toBe(false);
	});

	it('keeps a name an answering batch left out, at its old time', () => {
		const held = new Map<string, Entry>([['A', { ...q(10, 1), at: 1000 }]]);
		const count = merge(held, [{ symbols: ['A', 'B'], quotes: new Map([['B', q(5, 0)]]) }], 2000);
		expect(count).toEqual({ priced: 1, unanswered: 1, failed: 0 });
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
		expect(count).toEqual({ priced: 1, unanswered: 0, failed: 1 });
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
