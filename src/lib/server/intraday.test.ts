import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const { setIntradayHistory } = await import('./history/drivers');
const { memoryIntraday } = await import('./history/intraday-memory');
const { ingest, sessionsFor } = await import('./intraday');

const afterClose = easternInstant(SESSION, 16 * 60 + 20);

beforeEach(() => {
	setIntradayHistory(memoryIntraday());
	failing = new Set();
	served = SESSION;
	calls = [];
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
