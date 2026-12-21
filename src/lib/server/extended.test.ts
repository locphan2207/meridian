import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `market.extendedHours`: the extended-trading table's print weighed against
 * the chart read's newest extended point (owner, 9 November 2026). Both reads
 * are faked; the picking is `domain/extendedPrint`, tested on its own — this
 * is the composition around it: which read's failure fails the answer, the
 * move from the same close, and the hold the as-of line states.
 */

const reads = { table: vi.fn(), chart: vi.fn(), session: vi.fn(), quote: vi.fn(), calendar: vi.fn() };

vi.mock('./sources/nasdaq', () => ({
	extendedHours: (s: string) => reads.table(s),
	extendedLast: (s: string) => reads.chart(s),
	currentSession: () => reads.session(),
	quote: (s: string) => reads.quote(s),
	marketCalendar: () => reads.calendar(),
	QUOTE_HOLD_MS: 30_000
}));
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
	reads.calendar.mockResolvedValue(null);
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

	it('the table read failing (403) falls back to the chart print measured from the independent close basis', async () => {
		const refusal = Object.assign(new Error('Access Denied'), { status: 403 });
		reads.table.mockRejectedValue(refusal);
		reads.quote.mockResolvedValue({
			symbol: 'TTWO',
			px: 207.4,
			lastClose: { date: '2026-11-09', px: 207.4, change: 1.2, pct: 0.58 }
		});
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
			volume: undefined,
			tradedAt: et('16:15:00'),
			at: et('16:16:30'),
			refreshMs: 60_000
		});
	});

	it('the table read failing with no chart print yet answers an empty session rather than failing', async () => {
		reads.table.mockRejectedValue(Object.assign(new Error('Access Denied'), { status: 403 }));
		reads.quote.mockResolvedValue({
			symbol: 'RIVN',
			px: 14.01,
			lastClose: { date: '2026-11-09', px: 14.01, change: 0, pct: 0 }
		});
		reads.chart.mockResolvedValue({ closeMinute: 960, refreshMs: 60_000 });
		expect(await extendedHours('RIVN')).toEqual({
			symbol: 'RIVN',
			session: 'post',
			at: et('16:16:30'),
			refreshMs: 60_000
		});
	});

	it('both table and chart failing fails the answer, with its status', async () => {
		const tableRefusal = Object.assign(new Error('extended-trading 403'), { status: 403 });
		const chartFailure = Object.assign(new Error('chart 502'), { status: 502 });
		reads.table.mockRejectedValue(tableRefusal);
		reads.chart.mockRejectedValue(chartFailure);
		await expect(extendedHours('TTWO')).rejects.toBe(chartFailure);
	});

	it('an unknown symbol returns null even when the chart read resolves empty', async () => {
		reads.table.mockResolvedValue(null);
		reads.chart.mockResolvedValue({ closeMinute: 960, refreshMs: 60_000 });
		expect(await extendedHours('ZZZZZZ')).toBeNull();
	});

	it('the regular session: the table read alone, as before', async () => {
		reads.session.mockReturnValue('closed');
		reads.table.mockResolvedValue({ symbol: 'TTWO', session: 'closed', at: et('11:00:00') });
		expect(await extendedHours('TTWO')).toEqual({ symbol: 'TTWO', session: 'closed', at: et('11:00:00') });
		expect(reads.chart).not.toHaveBeenCalled();
	});

	it("the Night Session before a night print: the evening's last after-hours trade, answered as after hours (AAPL, 11 December 2026)", async () => {
		// Read at 01:52 ET: the post table's cell empty, its first trade 19:59:56 at
		// $341.20 (`nasdaq.tablePrint`); the chart read rolled to the night, so no
		// point; the quote page and the calendar did not answer.
		const at = Date.parse('2026-12-11T01:52:32-05:00');
		vi.setSystemTime(at);
		reads.session.mockReturnValue('night');
		reads.quote.mockRejectedValue(new Error('down'));
		reads.calendar.mockResolvedValue(NIGHT_CALENDAR);
		reads.table.mockResolvedValue({
			symbol: 'AAPL',
			session: 'night',
			px: 341.2,
			tradedAt: Date.parse('2026-12-10T19:59:56-05:00'),
			close: { date: '2026-12-10', px: 341.43 },
			at,
			refreshMs: 60_000
		});
		reads.chart.mockResolvedValue({ closeMinute: 960, refreshMs: 60_000 });
		expect(await extendedHours('AAPL')).toEqual({
			symbol: 'AAPL',
			session: 'post',
			px: 341.2,
			change: -0.23,
			pct: -0.07,
			tradedAt: Date.parse('2026-12-10T19:59:56-05:00'),
			at,
			refreshMs: 60_000
		});
	});
});

/**
 * The night print (`design/overnight-session.md`, Part B), on the appendix's
 * real answers: AAPL's quote page at 21:40 and 01:30 on 10–11 December 2026,
 * the `rs` chart's night minutes, and the calendar after its 21:00 roll.
 */
const NIGHT_CALENDAR = {
	indicator: 'PRE_MID_GT',
	isBusinessDay: true,
	nightOpen: '2026-12-10T21:00',
	preOpen: '2026-12-11T04:00',
	open: '2026-12-11T09:30',
	closeRaw: '2026-12-11T16:00:00',
	afterClose: '2026-12-11T20:00',
	previousTradeDate: 'Dec 10, 2026'
};
const AAPL_TABLE = {
	symbol: 'AAPL',
	session: 'night',
	px: 341.2,
	tradedAt: Date.parse('2026-12-10T19:59:56-05:00'),
	close: { date: '2026-12-10', px: 341.43 },
	refreshMs: 60_000
};
const nightQuote = (px: number, stamp: string) => ({ symbol: 'AAPL', px, marketStatus: 'Global Trading Session', stamp });
const minute = (iso: string, px: number) => ({ at: Date.parse(iso), px });

describe('extendedHours — the night print', () => {
	beforeEach(() => {
		reads.session.mockReturnValue('night');
		reads.calendar.mockResolvedValue(NIGHT_CALENDAR);
	});

	it('21:40: the quote page’s print at 9:40 PM, measured from Thursday’s official close', async () => {
		const at = Date.parse('2026-12-10T21:40:30-05:00');
		vi.setSystemTime(at);
		reads.table.mockResolvedValue({ ...AAPL_TABLE, at });
		reads.quote.mockResolvedValue(nightQuote(340.53, 'Dec 10, 2026 9:40 PM ET'));
		// The chart ran twenty minutes behind: its newest minute 21:20.
		reads.chart.mockResolvedValue({
			closeMinute: 960,
			night: [minute('2026-12-10T21:19:00-05:00', 340.7), minute('2026-12-10T21:20:00-05:00', 340.66)],
			refreshMs: 60_000
		});
		expect(await extendedHours('AAPL')).toEqual({
			symbol: 'AAPL',
			session: 'night',
			px: 340.53,
			change: -0.9,
			pct: -0.26,
			tradedAt: Date.parse('2026-12-10T21:40:00-05:00'),
			at,
			refreshMs: 30_000
		});
	});

	it('01:30: the print at 1:29 AM, from the same close — the last before today', async () => {
		const at = Date.parse('2026-12-11T01:30:20-05:00');
		vi.setSystemTime(at);
		reads.table.mockResolvedValue({ ...AAPL_TABLE, at });
		reads.quote.mockResolvedValue(nightQuote(341.81, 'Dec 11, 2026 1:29 AM ET'));
		reads.calendar.mockResolvedValue({ ...NIGHT_CALENDAR, indicator: 'POST_MID_GT' });
		reads.chart.mockResolvedValue({
			closeMinute: 960,
			night: [minute('2026-12-11T01:29:00-05:00', 341.78), minute('2026-12-11T01:30:00-05:00', 341.81)],
			refreshMs: 60_000
		});
		expect(await extendedHours('AAPL')).toMatchObject({
			session: 'night',
			px: 341.81,
			change: 0.38,
			pct: 0.11,
			tradedAt: Date.parse('2026-12-11T01:29:00-05:00')
		});
	});

	it('a quote price outside the chart’s prices at its minute is refused; the chart’s minute is the print', async () => {
		const at = Date.parse('2026-12-11T01:30:20-05:00');
		vi.setSystemTime(at);
		reads.table.mockResolvedValue({ ...AAPL_TABLE, at });
		// The regular close under the current minute — TSLA's 5 November case.
		reads.quote.mockResolvedValue(nightQuote(345.5, 'Dec 11, 2026 1:30 AM ET'));
		reads.chart.mockResolvedValue({
			closeMinute: 960,
			night: [minute('2026-12-11T01:29:00-05:00', 341.78), minute('2026-12-11T01:30:00-05:00', 341.81)],
			refreshMs: 60_000
		});
		expect(await extendedHours('AAPL')).toMatchObject({
			session: 'night',
			px: 341.81,
			tradedAt: Date.parse('2026-12-11T01:30:00-05:00'),
			refreshMs: 60_000
		});
	});

	it('KRUS: a quote stamped 7:30 PM is no night print, and no chart: the after-hours print stays', async () => {
		const at = Date.parse('2026-12-10T21:40:30-05:00');
		vi.setSystemTime(at);
		reads.table.mockResolvedValue({
			symbol: 'KRUS',
			session: 'night',
			px: 19.38,
			tradedAt: Date.parse('2026-12-10T19:30:02-05:00'),
			close: { date: '2026-12-10', px: 19.41 },
			at,
			refreshMs: 60_000
		});
		reads.quote.mockResolvedValue({ symbol: 'KRUS', px: 19.38, marketStatus: 'Global Trading Session', stamp: 'Dec 10, 2026 7:30 PM ET' });
		reads.chart.mockResolvedValue({ closeMinute: 960, night: [], refreshMs: 60_000 });
		expect(await extendedHours('KRUS')).toMatchObject({
			session: 'post',
			px: 19.38,
			change: -0.03,
			tradedAt: Date.parse('2026-12-10T19:30:02-05:00')
		});
	});

	it('a night the calendar does not state is no night: Saturday 22:00 keeps Friday’s after-hours print', async () => {
		const at = Date.parse('2026-12-12T22:00:00-05:00');
		vi.setSystemTime(at);
		reads.table.mockResolvedValue({
			...AAPL_TABLE,
			tradedAt: Date.parse('2026-12-11T19:59:50-05:00'),
			close: { date: '2026-12-11', px: 341 },
			at
		});
		// Monday's night opens Sunday 21:00; on Saturday the calendar says closed.
		reads.calendar.mockResolvedValue({
			...NIGHT_CALENDAR,
			indicator: 'Market Closed',
			isBusinessDay: false,
			nightOpen: '2026-12-13T21:00',
			preOpen: '2026-12-14T04:00',
			open: '2026-12-14T09:30',
			closeRaw: '2026-12-14T16:00:00',
			afterClose: '2026-12-14T20:00'
		});
		reads.quote.mockResolvedValue(nightQuote(342, 'Dec 12, 2026 9:59 PM ET'));
		reads.chart.mockResolvedValue({ closeMinute: 960, night: [], refreshMs: 60_000 });
		expect(await extendedHours('AAPL')).toMatchObject({ session: 'post', px: 341.2 });
	});

	it('Sunday 21:30, on the calendar’s pmOpenRaw: the night print, measured from Friday’s close', async () => {
		const at = Date.parse('2026-12-13T21:30:30-05:00');
		vi.setSystemTime(at);
		reads.table.mockResolvedValue({
			...AAPL_TABLE,
			tradedAt: Date.parse('2026-12-11T19:59:50-05:00'),
			close: { date: '2026-12-11', px: 340 },
			at
		});
		reads.calendar.mockResolvedValue({
			...NIGHT_CALENDAR,
			nightOpen: '2026-12-13T21:00',
			preOpen: '2026-12-14T04:00',
			open: '2026-12-14T09:30',
			closeRaw: '2026-12-14T16:00:00',
			afterClose: '2026-12-14T20:00',
			previousTradeDate: 'Dec 11, 2026'
		});
		reads.quote.mockResolvedValue(nightQuote(343.4, 'Dec 13, 2026 9:30 PM ET'));
		reads.chart.mockResolvedValue({ closeMinute: 960, night: [], refreshMs: 60_000 });
		expect(await extendedHours('AAPL')).toMatchObject({
			session: 'night',
			px: 343.4,
			change: 3.4,
			pct: 1,
			tradedAt: Date.parse('2026-12-13T21:30:00-05:00')
		});
	});

	it('the table read failing (403) during the Night Session still serves the night print from quote + close basis', async () => {
		const at = Date.parse('2026-12-10T21:40:30-05:00');
		vi.setSystemTime(at);
		reads.table.mockRejectedValue(Object.assign(new Error('Access Denied'), { status: 403 }));
		reads.quote.mockResolvedValue({
			...nightQuote(340.53, 'Dec 10, 2026 9:40 PM ET'),
			lastClose: { date: '2026-12-10', px: 341.43, change: 1.2, pct: 0.35 }
		});
		reads.chart.mockResolvedValue({
			closeMinute: 960,
			night: [minute('2026-12-10T21:19:00-05:00', 340.7), minute('2026-12-10T21:20:00-05:00', 340.66)],
			refreshMs: 60_000
		});
		expect(await extendedHours('AAPL')).toEqual({
			symbol: 'AAPL',
			session: 'night',
			px: 340.53,
			change: -0.9,
			pct: -0.26,
			tradedAt: Date.parse('2026-12-10T21:40:00-05:00'),
			at,
			refreshMs: 30_000
		});
	});
});
