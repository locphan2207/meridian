import { describe, expect, it } from 'vitest';
import { barExtent, contextTag, dashForNoLine, daysUntil, linesCaption, relativeSentence, sectorOf, sparkline, yieldAt } from './relative';

const name = (symbol: string) => ({ symbol, name: symbol, industry: '', weight: 1 });

const SECTORS = [
	{ name: 'Information Technology', fund: 'XLK', names: [name('AAPL'), name('NVDA')] },
	{ name: 'Financials', fund: 'XLF', names: [name('JPM'), name('BRK.B')] }
];

describe('sectorOf', () => {
	it("finds the fund that holds a member, from State Street's membership", () => {
		expect(sectorOf('AAPL', SECTORS)).toEqual({ fund: 'XLK', sector: 'Information Technology' });
		expect(sectorOf('jpm', SECTORS)).toEqual({ fund: 'XLF', sector: 'Financials' });
	});

	it("reads a share class in Nasdaq's spelling as State Street's", () => {
		expect(sectorOf('BRK/B', SECTORS)?.fund).toBe('XLF');
	});

	it('answers a sector fund with itself', () => {
		expect(sectorOf('XLF', SECTORS)).toEqual({ fund: 'XLF', sector: 'Financials' });
	});

	it('answers nothing for a name outside the index, and for the index fund', () => {
		expect(sectorOf('PLTR', SECTORS)).toBeUndefined();
		expect(sectorOf('SPY', SECTORS)).toBeUndefined();
		expect(sectorOf('', SECTORS)).toBeUndefined();
	});
});

describe('relativeSentence', () => {
	it('says behind one and ahead of the other, with the unit once', () => {
		expect(
			relativeSentence({ symbol: 'AAPL', pct: 0.5, sector: { fund: 'XLK', pct: 0.9 }, market: -0.3 })
		).toBe('AAPL is behind its sector by 0.4 points and ahead of the market by 0.8.');
	});

	it('says ahead of both', () => {
		expect(
			relativeSentence({ symbol: 'JPM', pct: 2, sector: { fund: 'XLF', pct: 1 }, market: 0.5 })
		).toBe('JPM is ahead of its sector by 1.0 points and ahead of the market by 1.5.');
	});

	it('says behind both', () => {
		expect(
			relativeSentence({ symbol: 'JPM', pct: -2, sector: { fund: 'XLF', pct: -1 }, market: 0.25 })
		).toBe('JPM is behind its sector by 1.0 points and behind the market by 2.3.');
	});

	it('calls a gap that rounds to nothing in line, and puts the unit on the first figure', () => {
		expect(
			relativeSentence({ symbol: 'AAPL', pct: 0.52, sector: { fund: 'XLK', pct: 0.5 }, market: 0.1 })
		).toBe('AAPL is in line with its sector and ahead of the market by 0.4 points.');
		expect(
			relativeSentence({ symbol: 'AAPL', pct: 0.5, sector: { fund: 'XLK', pct: 0.5 }, market: 0.5 })
		).toBe('AAPL is in line with its sector and in line with the market.');
	});

	it('says a name outside the S&P 500 has no sector fund, and still compares it with SPY', () => {
		expect(relativeSentence({ symbol: 'PLTR', pct: 3, outside: true, market: 1 })).toBe(
			'PLTR is ahead of the market by 2.0 points. It is not in the S&P 500, so there is no sector fund to compare.'
		);
	});

	it('leaves the sector out without a word when membership is merely unknown', () => {
		expect(relativeSentence({ symbol: 'AAPL', pct: 1, market: 0.5 })).toBe(
			'AAPL is ahead of the market by 0.5 points.'
		);
	});

	it('names the side with no move rather than comparing against nothing', () => {
		expect(relativeSentence({ symbol: 'AAPL', pct: 1, sector: { fund: 'XLK' }, market: 0.5 })).toBe(
			'AAPL is ahead of the market by 0.5 points. XLK has no move to compare.'
		);
		expect(relativeSentence({ symbol: 'AAPL', pct: 1, sector: { fund: 'XLK', pct: 2 } })).toBe(
			'AAPL is behind its sector by 1.0 points. SPY has no move to compare.'
		);
		expect(relativeSentence({ symbol: 'PLTR', pct: 1, outside: true })).toBe(
			'PLTR is not in the S&P 500, so there is no sector fund to compare. SPY has no move to compare.'
		);
	});

	it("says so when the name's own move is missing", () => {
		expect(relativeSentence({ symbol: 'AAPL', sector: { fund: 'XLK', pct: 1 }, market: 1 })).toBe(
			'AAPL has no move to compare.'
		);
	});

	it('reads sensibly when the open symbol is SPY', () => {
		expect(relativeSentence({ symbol: 'SPY', pct: 0.4, outside: true, market: 0.4 })).toBe(
			'SPY is the market here: the S&P 500 fund every name is measured against.'
		);
	});

	it('compares a sector fund with the market alone', () => {
		expect(
			relativeSentence({ symbol: 'XLF', pct: 1.2, sector: { fund: 'XLF', pct: 1.2 }, market: 0.4 })
		).toBe("XLF is its sector's fund, and it is ahead of the market by 0.8 points.");
		expect(relativeSentence({ symbol: 'XLF', pct: 1.2, sector: { fund: 'XLF', pct: 1.2 } })).toBe(
			"XLF is its sector's fund. SPY has no move to compare."
		);
	});
});

describe('barExtent', () => {
	it('is the largest move drawn', () => {
		expect(barExtent([0.5, -2.4, undefined, 1])).toBe(2.4);
	});

	it('never magnifies a quiet session past one point', () => {
		expect(barExtent([0.04, -0.02])).toBe(1);
		expect(barExtent([])).toBe(1);
	});
});

describe('sparkline', () => {
	// 09:30 and 12:45 Eastern on a day in EDT.
	const bars = [
		{ date: '2026-10-20T13:30:00Z', open: 10, high: 10, low: 10, close: 10 },
		{ date: '2026-10-20T16:45:00Z', open: 12, high: 12, low: 12, close: 12 }
	];

	it("places closes on the session's clock, so a session in progress stops partway", () => {
		const spark = sparkline(bars, 11)!;
		expect(spark.points.map(([x]) => x)).toEqual([0, 0.5]);
		expect(spark.points.map(([, y]) => y)).toEqual([1, 0]);
	});

	it('keeps the previous close inside the box and colours by it', () => {
		expect(sparkline(bars, 11)).toMatchObject({ base: 0.5, dir: 'up' });
		expect(sparkline(bars, 14)).toMatchObject({ base: 0, dir: 'down' });
	});

	it('draws no baseline and takes no direction without a previous close', () => {
		const spark = sparkline(bars)!;
		expect(spark.base).toBeUndefined();
		expect(spark.dir).toBeUndefined();
	});

	it('draws nothing for a session with no bars', () => {
		expect(sparkline([], 11)).toBeUndefined();
		expect(sparkline(undefined)).toBeUndefined();
	});
});

describe('daysUntil', () => {
	it('counts calendar days from the server day', () => {
		expect(daysUntil('2026-10-21', '2026-10-28')).toBe('in 7 days');
		expect(daysUntil('2026-10-21', '2026-10-22')).toBe('tomorrow');
		expect(daysUntil('2026-10-21', '2026-10-21')).toBe('today');
	});

	it('answers nothing for a day already past or unreadable', () => {
		expect(daysUntil('2026-10-21', '2026-10-20')).toBeUndefined();
		expect(daysUntil('2026-10-21', 'October')).toBeUndefined();
	});
});

describe('yieldAt', () => {
	const points = [
		{ tenor: '2Y', months: 24, yield: 3.52 },
		{ tenor: '10Y', months: 120, yield: 4.11 }
	];

	it('reads one tenor, and nothing for a tenor the day did not publish', () => {
		expect(yieldAt(points, '10Y')).toBe(4.11);
		expect(yieldAt(points, '20Y')).toBeUndefined();
		expect(yieldAt(undefined, '2Y')).toBeUndefined();
	});
});

describe('contextTag', () => {
	it('says Today during the session and the session word outside it', () => {
		expect(contextTag('regular')).toBe('Today');
		expect(contextTag('post')).toBe('After hours');
		expect(contextTag('pre')).toBe('Pre-market');
		expect(contextTag('closed')).toBe('Market closed');
	});

	it('says nothing before the tape has answered', () => {
		expect(contextTag(undefined)).toBeUndefined();
	});
});

describe('dashForNoLine', () => {
	it('dashes a missing line only in the session, where it means absent', () => {
		expect(dashForNoLine('regular')).toBe(true);
		expect(dashForNoLine(undefined)).toBe(true);
	});

	it('leaves the cell empty before the open, after the close and overnight', () => {
		for (const s of ['pre', 'post', 'night', 'closed'] as const) expect(dashForNoLine(s)).toBe(false);
	});
});

describe('linesCaption', () => {
	it('keeps "regular session only" when lines are drawn', () => {
		expect(linesCaption(true)).toBe('the lines are the regular session only');
	});

	it('says where the lines begin when none is drawn', () => {
		expect(linesCaption(false)).toBe("the lines are the regular session's, drawn from the open");
	});
});
