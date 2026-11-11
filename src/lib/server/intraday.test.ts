import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { easternInstant } from '$lib/domain/intraday';

/**
 * The scheduled run and the read, against the in-memory store with the
 * upstreams mocked — the real feed serves one session and cannot be asked to
 * be another, so a rerun or a failed name can only be staged.
 */

const SESSION = '2026-10-30';

let failing = new Set<string>();
let served = SESSION;
let calls: string[] = [];

function fiveMinute(date: string, base: number) {
	const out = [];
	for (let m = 570; m < 960; m += 5) {
		const close = base + (m - 570) / 1000;
		out.push({ date: new Date(easternInstant(date, m)).toISOString(), open: close, high: close, low: close, close });
	}
	return out;
}

vi.mock('./sources/nasdaq', () => ({
	intradaySession: async (symbol: string) => {
		calls.push(symbol);
		if (failing.has(symbol)) throw new Error(`${symbol} refused`);
		return { bars: fiveMinute(symbol === 'STALE' ? '2026-10-29' : served, 100), closeMinute: 960 };
	}
}));

vi.mock('./sources/ssga', () => ({
	SECTOR_FUNDS: { XLK: 'Information Technology' },
	sp500: async () => ({ members: [{ symbol: 'AAPL' }, { symbol: 'BRK.B' }, { symbol: 'STALE' }] })
}));

/** What the price store holds, by symbol, as `StoredPrice`'s headline fields. */
type Held = { basis: 'live' | 'close'; px: number; change?: number; closeDate?: string };
let held = new Map<string, Held>();

vi.mock('./prices', () => ({
	ready: async () => {},
	prices: (symbols: readonly string[]) =>
		new Map(symbols.flatMap((s) => (held.has(s) ? [[s, held.get(s)!]] : [])))
}));

const { setIntradayHistory } = await import('./history/drivers');
const { memoryIntraday } = await import('./history/intraday-memory');
const { ingest, sessionsFor } = await import('./intraday');

const afterClose = easternInstant(SESSION, 16 * 60 + 20);

beforeEach(() => {
	// The memory store applies Firestore's TTL (`expireAt`, ten days after the
	// session) against the real clock, as production should. Pin the clock to the
	// run's own instant so the suite does not age out with the calendar.
	vi.useFakeTimers({ now: afterClose, toFake: ['Date'] });
	setIntradayHistory(memoryIntraday());
	failing = new Set();
	served = SESSION;
	calls = [];
	held = new Map();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('ingest', () => {
	it('stores the session the feed served, one row a name, and a failure as a gap', async () => {
		failing = new Set(['AAPL']);
		const report = await ingest({ now: afterClose });

		expect(report.status).toBe('stored');
		expect(report.session).toBe(SESSION);
		// SPY QQQ DIA IWM XLK, then the index.
		expect(report.population.total).toBe(8);
		// AAPL refused; STALE answered for another session.
		expect(report.gapSample.sort()).toEqual(['AAPL', 'STALE']);
		expect(report.rows).toBe(6);
		expect(report.bytes).toBeGreaterThan(0);

		const aapl = await sessionsFor('AAPL');
		expect(aapl.sessions).toEqual([]);
		expect(aapl.gaps).toEqual([SESSION]);

		const brk = await sessionsFor('BRK.B');
		expect(brk.durable).toBe(false);
		expect(brk.sessions[0].points).toHaveLength(26);
		expect(brk.sessions[0].points[0].at).toBe('2026-10-30T09:30:00-04:00');
		expect(brk.sessions[0].closeAt).toBe('2026-10-30T16:00:00-04:00');
	});

	it('rereads only what it does not hold, and a retry fills a gap without rewriting the rest', async () => {
		failing = new Set(['AAPL']);
		await ingest({ now: afterClose });

		failing = new Set();
		calls = [];
		const retry = await ingest({ now: afterClose });
		// The probe, then the two names the first run did not store.
		expect(calls.sort()).toEqual(['AAPL', 'SPY', 'STALE']);
		expect(retry.rows).toBe(7);
		expect((await sessionsFor('AAPL')).sessions).toHaveLength(1);

		calls = [];
		failing = new Set(['STALE']);
		const third = await ingest({ now: afterClose });
		expect(third.gaps).toBe(1);
		expect(third.rows).toBe(7);
	});

	it('stores nothing while the session is still in progress', async () => {
		const report = await ingest({ now: easternInstant(SESSION, 14 * 60) });
		expect(report.status).toBe('in-progress');
		expect(calls).toEqual(['SPY']);
		expect((await sessionsFor('SPY')).sessions).toEqual([]);
	});

	it('fails the run, in the feed’s words, when the probe is refused', async () => {
		failing = new Set(['SPY']);
		await expect(ingest({ now: afterClose })).rejects.toThrow('SPY refused');
	});

	it('reads only the first names when limited', async () => {
		const report = await ingest({ now: afterClose, limit: 3 });
		expect(report.population.total).toBe(3);
		expect(report.rows).toBe(3);
	});
});

describe('bases', () => {
	const dated = (px: number, change: number, closeDate = SESSION): Held => ({ basis: 'close', px, change, closeDate });

	it('stamps each stored name the price store holds a close for, dated to the session, and no other', async () => {
		held = new Map<string, Held>([
			['AAPL', dated(344.17, -5.34)],
			// Another session's close: no base.
			['BRK.B', dated(572.33, -6.76, '2026-10-29')],
			['SPY', { basis: 'close', px: 680, change: 2 }]
		]);
		const report = await ingest({ now: afterClose });
		expect(report.bases).toBe(1);
		expect(report.unbased).toBe(6);

		const stored = (await (await import('./history/drivers')).intradayHistory().session(SESSION))!;
		expect(stored.bases).toEqual({ AAPL: { prev: 349.51, close: 344.17 } });
	});

	describe('a later run', () => {
		// STALE always answers another session; leave it out so a run can find nothing to do.
		const run = () => ingest({ now: afterClose, limit: 7 });
		const stored = async () =>
			(await (await import('./history/drivers')).intradayHistory().session(SESSION))!.bases;

		beforeEach(async () => {
			held = new Map([
				['AAPL', dated(344.17, -5.34)],
				['SPY', dated(500, 5)]
			]);
			await run();
			calls = [];
		});

		it('fills what is missing without a read', async () => {
			held.set('BRK.B', dated(572.33, -6.76));
			const later = await run();
			// Every name was stored: only the probe was read.
			expect(calls).toEqual(['SPY']);
			expect(later).toMatchObject({ status: 'stored', bases: 1, rebased: 0 });
			expect((await stored())!['BRK.B']).toEqual({ prev: 579.09, close: 572.33 });
		});

		it('replaces a base with a later close dated to the same session', async () => {
			// The official close, landing after the first run's last print.
			held.set('AAPL', dated(343.9, -5.61));
			const later = await run();
			expect(later).toMatchObject({ status: 'stored', bases: 1, rebased: 1 });
			expect((await stored())!.AAPL).toEqual({ prev: 349.51, close: 343.9 });
		});

		it('keeps a base when the later read is another session, undated or missing', async () => {
			held.set('AAPL', dated(350, 1, '2026-10-31'));
			held.set('SPY', { basis: 'close', px: 510, change: 2 });
			const later = await run();
			expect(later.status).toBe('up-to-date');
			held.delete('AAPL');
			held.delete('SPY');
			expect((await run()).status).toBe('up-to-date');
			expect(await stored()).toEqual({ AAPL: { prev: 349.51, close: 344.17 }, SPY: { prev: 495, close: 500 } });
		});
	});

	it('leaves 5D as it was', async () => {
		held = new Map([['BRK.B', dated(572.33, -6.76)]]);
		await ingest({ now: afterClose });
		const brk = await sessionsFor('BRK.B');
		expect(brk.sessions[0].points).toHaveLength(26);
		expect(Object.keys(brk.sessions[0]).sort()).toEqual(['closeAt', 'date', 'points']);
	});
});
