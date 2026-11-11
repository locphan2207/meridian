import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `market.extendedHours`: the extended-trading table's print weighed against
 * the chart read's newest extended point (owner, 9 November 2026). Both reads
 * are faked; the picking is `domain/extendedPrint`, tested on its own — this
 * is the composition around it: which read's failure fails the answer, the
 * move from the same close, and the hold the as-of line states.
 */

const reads = { table: vi.fn(), chart: vi.fn(), session: vi.fn() };

vi.mock('./sources/nasdaq', () => ({
	extendedHours: (s: string) => reads.table(s),
	extendedLast: (s: string) => reads.chart(s),
	currentSession: () => reads.session()
}));
vi.mock('./sources/cboe', () => ({}));
vi.mock('./tape', () => ({ BENCHMARK: 'SPY' }));

const { extendedHours } = await import('./market');

// Monday 9 November 2026, EST.
const et = (hms: string) => Date.parse(`2026-11-09T${hms}-05:00`);
const CLOSE = { date: '2026-11-09', px: 207.4 };

function table(over: Record<string, unknown> = {}) {
	return {
		symbol: 'TTWO',
		session: 'post',
		px: 207.86,
		change: 0.46,
		pct: 0.22,
		volume: 120_000,
		tradedAt: et('16:04:10'),
		close: CLOSE,
		at: et('16:16:30'),
		refreshMs: 60_000,
		...over
	};
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(et('16:16:30'));
	for (const r of Object.values(reads)) r.mockReset();
	reads.session.mockReturnValue('post');
});
afterEach(() => vi.useRealTimers());

describe('extendedHours', () => {
	it('TTWO: the chart point at 16:15 over a table print timed 16:04, measured from the same close', async () => {
		reads.table.mockResolvedValue(table());
		reads.chart.mockResolvedValue({
			closeMinute: 960,
			last: { at: et('16:15:00'), px: 213.15, session: 'post' },
			refreshMs: 60_000
		});
		const out = await extendedHours('TTWO');
		expect(out).toEqual({
			symbol: 'TTWO',
			session: 'post',
			px: 213.15,
			change: 5.75,
			pct: 2.77,
			volume: 120_000,
			tradedAt: et('16:15:00'),
			at: et('16:16:30'),
			refreshMs: 60_000
		});
		expect(out).not.toHaveProperty('close');
	});

	it('the table print when it is the newer', async () => {
		reads.table.mockResolvedValue(table({ tradedAt: et('16:15:20'), px: 213.2 }));
		reads.chart.mockResolvedValue({ closeMinute: 960, last: { at: et('16:15:00'), px: 213.15, session: 'post' }, refreshMs: 60_000 });
		expect(await extendedHours('TTWO')).toMatchObject({ px: 213.2, tradedAt: et('16:15:20'), pct: 2.8 });
	});

	it('RIVN: a table trade timed 14:53 and no chart point is no print, and no time', async () => {
		vi.setSystemTime(et('16:02:00'));
		reads.table.mockResolvedValue(
			table({ symbol: 'RIVN', px: 13.61, tradedAt: et('14:53:00'), close: { date: '2026-11-09', px: 14.01 } })
		);
		reads.chart.mockResolvedValue({ closeMinute: 960, refreshMs: 60_000 });
		expect(await extendedHours('RIVN')).toEqual({ symbol: 'RIVN', session: 'post', at: et('16:16:30'), refreshMs: 60_000 });
	});

	it('the table empty in its first quarter-hour: the chart point still shows', async () => {
		reads.table.mockResolvedValue({ symbol: 'TTWO', session: 'post', close: CLOSE, at: et('16:16:30'), refreshMs: 60_000 });
		reads.chart.mockResolvedValue({ closeMinute: 960, last: { at: et('16:15:00'), px: 213.15, session: 'post' }, refreshMs: 60_000 });
		expect(await extendedHours('TTWO')).toMatchObject({ px: 213.15, tradedAt: et('16:15:00'), pct: 2.77 });
	});

	it('the chart read failing leaves the table print', async () => {
		reads.table.mockResolvedValue(table());
		reads.chart.mockRejectedValue(new Error('chart down'));
		expect(await extendedHours('TTWO')).toMatchObject({ px: 207.86, tradedAt: et('16:04:10') });
	});

	it('the table read failing fails the answer, with its status', async () => {
		const refusal = Object.assign(new Error('Access Denied'), { status: 502 });
		reads.table.mockRejectedValue(refusal);
		reads.chart.mockResolvedValue({ closeMinute: 960, refreshMs: 60_000 });
		await expect(extendedHours('TTWO')).rejects.toBe(refusal);
	});

	it('the regular session: the table read alone, as before', async () => {
		reads.session.mockReturnValue('closed');
		reads.table.mockResolvedValue({ symbol: 'TTWO', session: 'closed', at: et('11:00:00') });
		expect(await extendedHours('TTWO')).toEqual({ symbol: 'TTWO', session: 'closed', at: et('11:00:00') });
		expect(reads.chart).not.toHaveBeenCalled();
	});
});
