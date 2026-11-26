import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	atmStraddle,
	chainAnswer,
	chainRows,
	expiryGroupDate,
	figure,
	maxPainOf,
	nearestStrike,
	occOf,
	strikeWindow,
	totalsOf,
	type ChainStrike
} from './nasdaqChain';

/*
 * Nasdaq's option chain as it answered on 25 November 2026, after the close
 * (`design/chain-from-nasdaq.md`, the appendix). Every fixture is an answer
 * as it came back.
 */

const fixture = (name: string): unknown =>
	JSON.parse(readFileSync(new URL(`./fixtures/nasdaq/option-chain-${name}.json`, import.meta.url), 'utf8'));

const chainOf = (name: string) => {
	const a = chainAnswer(fixture(name));
	if (a.kind !== 'chain') throw new Error(`${name} is ${a.kind}`);
	return a.chain;
};

describe('chainAnswer: the four kinds of answer', () => {
	it('reads rows as a chain: every expiry, ascending, each from its header row', () => {
		const f = chainOf('F-all-2026-11-25');
		expect(f.expiries.map((e) => e.date)).toEqual([
			'2026-11-27',
			'2026-12-04',
			'2026-12-11',
			'2026-12-18',
			'2026-12-24',
			'2026-12-31',
			'2027-01-08',
			'2027-01-15',
			'2027-03-19',
			'2027-06-17',
			'2027-09-17',
			'2027-12-17',
			'2028-01-21',
			'2028-12-15',
			'2029-01-19'
		]);
		// 383 records: 15 headers and 368 strikes, none dropped.
		expect(f.expiries.reduce((n, e) => n + e.strikes.length, 0)).toBe(368);
		for (const e of f.expiries) {
			const ks = e.strikes.map((s) => s.strike);
			expect(ks).toEqual([...ks].sort((a, b) => a - b));
		}
	});

	it('reads BF.B whether or not its lastTrade carries the zero epoch, which is never read', () => {
		expect(chainOf('BFB-all-epoch-stamp-2026-11-25')).toEqual(chainOf('BFB-all-2026-11-25'));
		expect(chainOf('BFB-all-2026-11-25').expiries).toHaveLength(5);
	});

	it('reads "Options are not available for this symbol" as none (SEB)', () => {
		expect(chainAnswer(fixture('SEB-no-options'))).toEqual({ kind: 'none' });
	});

	it('reads "Symbol not exists." as none, for an unknown name and for a wrong class', () => {
		expect(chainAnswer(fixture('ZZZZQ-unknown'))).toEqual({ kind: 'none' });
		expect(chainAnswer(fixture('SPY-wrong-class'))).toEqual({ kind: 'none' });
	});

	it("reads 1000 as a fault in Nasdaq's words (BRK.B), never as none", () => {
		expect(chainAnswer(fixture('BRKB-vendor-fault'))).toEqual({
			kind: 'fault',
			message: 'Nasdaq: 1000 Something went wrong.Please try again later.'
		});
	});

	it('reads a 400 for a parameter as a fault: our bug, not an absence', () => {
		expect(chainAnswer(fixture('AAPL-bad-param'))).toEqual({
			kind: 'fault',
			message: 'Nasdaq: 1014 Month should be greater than or equal to current month'
		});
	});

	it('reads a body of another shape as a fault — the greeks endpoint, an empty body', () => {
		expect(chainAnswer(fixture('greeks-AAPL-2026-12-18')).kind).toBe('fault');
		expect(chainAnswer(null)).toEqual({ kind: 'fault', message: 'Nasdaq answered rCode ? with no option chain' });
		expect(chainAnswer({ data: { totalRecord: 4, table: { rows: null } } }).kind).toBe('fault');
	});
});

describe('the rows', () => {
	it('maps a strike row onto both legs, `--` absent and never zero', () => {
		const dec18 = chainOf('AAPL-2026-12-18').expiries[0];
		expect(dec18.date).toBe('2026-12-18');
		expect(dec18.strikes.find((s) => s.strike === 355)).toMatchObject({
			call: { last: 9.7, bid: 9.4, ask: 10, oi: 8100 },
			put: { last: 8.12, bid: 7.95, ask: 8.65, oi: 4064 }
		});
		// The 5 strike: c_Change, c_Volume, p_Bid and p_Volume are `--`.
		const five = dec18.strikes[0];
		expect(five.strike).toBe(5);
		expect(five.call).toEqual({ last: 336.35, bid: 349.25, ask: 352.5, oi: 11 });
		expect(five.put).toEqual({ last: 0.01, ask: 0.01, oi: 134 });
	});

	it('reads a negative change with its sign', () => {
		const f = chainOf('F-all-2026-11-25').expiries[0];
		expect(f.strikes.find((s) => s.strike === 12)?.put.change).toBe(-0.13);
	});

	it("drops a row whose OCC date disagrees with its header's, and one before any header", () => {
		const header = (group: string) => ({ expirygroup: group, strike: null });
		const row = (strike: string, occ: string) => ({
			expirygroup: '',
			strike,
			c_Bid: '1.00',
			drillDownURL: `/market-activity/stocks/aapl/option-chain/call-put-options/${occ}`
		});
		const chain = chainRows([
			row('100.00', 'aapl--261218c00100000'),
			header('December 18, 2026'),
			row('105.00', 'aapl--261218c00105000'),
			row('110.00', 'aapl--261219c00110000'),
			header('January 15, 2027'),
			row('100.00', 'aapl--270115c00100000')
		]);
		expect(chain.expiries).toEqual([
			{ date: '2026-12-18', strikes: [{ strike: 105, call: { bid: 1 }, put: {} }] },
			{ date: '2027-01-15', strikes: [{ strike: 100, call: { bid: 1 }, put: {} }] }
		]);
	});

	it('keeps one row a strike', () => {
		const chain = chainRows([
			{ expirygroup: 'December 18, 2026', strike: null },
			{ expirygroup: '', strike: '100.00', c_Bid: '1.00' },
			{ expirygroup: '', strike: '100.00', c_Bid: '2.00' }
		]);
		expect(chain.expiries[0].strikes).toEqual([{ strike: 100, call: { bid: 1 }, put: {} }]);
	});
});

describe('the parts', () => {
	it('reads an expiry group as a date, and nothing else', () => {
		expect(expiryGroupDate('November 27, 2026')).toBe('2026-11-27');
		expect(expiryGroupDate('January 8, 2027')).toBe('2027-01-08');
		expect(expiryGroupDate('February 30, 2027')).toBeUndefined();
		expect(expiryGroupDate('Nov 27')).toBeUndefined();
		expect(expiryGroupDate('')).toBeUndefined();
		expect(expiryGroupDate(null)).toBeUndefined();
	});

	it("reads the OCC symbol off the link's end, whatever the root's padding", () => {
		expect(occOf('/x/f-----261127c00005000')).toEqual({ date: '2026-11-27', right: 'call', strike: 5 });
		expect(occOf('/x/aapl--261218p00352500')).toEqual({ date: '2026-12-18', right: 'put', strike: 352.5 });
		expect(occOf(null)).toBeUndefined();
	});

	it('reads a figure, and `--`, blanks and words as absent — never zero', () => {
		expect(figure('9.40')).toBe(9.4);
		expect(figure('-0.13')).toBe(-0.13);
		expect(figure('0')).toBe(0);
		expect(figure('8100')).toBe(8100);
		expect(figure('1,234')).toBe(1234);
		expect(figure('--')).toBeUndefined();
		expect(figure('')).toBeUndefined();
		expect(figure(null)).toBeUndefined();
		expect(figure('N/A')).toBeUndefined();
		expect(figure('$9.40')).toBeUndefined();
	});
});

describe('the reductions', () => {
	const dec18 = () => chainOf('AAPL-2026-12-18').expiries[0].strikes;

	it("is AAPL's Dec 18 straddle as measured: 9.40/10.00 and 7.95/8.65 at 355, $18.00", () => {
		expect(atmStraddle(dec18(), 355.58)).toEqual({ strike: 355, value: 18 });
		expect((18 / 355.58) * 100).toBeCloseTo(5.06, 2);
	});

	it('has no straddle without spot, or without a two-sided market on both legs at the money', () => {
		expect(atmStraddle(dec18(), undefined)).toBeUndefined();
		const strikes: ChainStrike[] = [
			{ strike: 100, call: { bid: 1, ask: 1.2, last: 1.1 }, put: { ask: 1.3, last: 1.25 } },
			{ strike: 105, call: { bid: 0.5, ask: 0.6 }, put: { bid: 4, ask: 4.2 } }
		];
		// The put at 100 has no bid: no straddle, not one from Last and not 105's.
		expect(atmStraddle(strikes, 100.4)).toBeUndefined();
		expect(atmStraddle(strikes, 104)).toEqual({ strike: 105, value: 4.65 });
	});

	it("is AAPL's Dec 18 max pain, 320, from open interest alone", () => {
		expect(maxPainOf(dec18())).toBe(320);
		expect(maxPainOf([{ strike: 100, call: {}, put: {} }])).toBeUndefined();
	});

	it('sums the figures given, a `--` adding nothing', () => {
		expect(
			totalsOf([
				{ strike: 1, call: { oi: 10, volume: 2 }, put: {} },
				{ strike: 2, call: {}, put: { oi: 5 } }
			])
		).toEqual({ callOI: 10, putOI: 5, callVol: 2, putVol: 0 });
	});

	it('windows the seventeen strikes nearest spot, ascending', () => {
		expect(strikeWindow(dec18(), 355.58, 8).map((s) => s.strike)).toEqual([
			332.5, 335, 337.5, 340, 342.5, 345, 347.5, 350, 352.5, 355, 357.5, 360, 362.5, 365, 367.5, 370, 375
		]);
	});

	it('windows the middle strikes without spot', () => {
		const ks = (n: number) => Array.from({ length: n }, (_, i) => ({ strike: i + 1 }));
		expect(strikeWindow(ks(21), undefined, 2).map((s) => s.strike)).toEqual([9, 10, 11, 12, 13]);
		expect(strikeWindow(ks(3), undefined, 2).map((s) => s.strike)).toEqual([1, 2, 3]);
	});

	it('takes the lower of two equally near strikes', () => {
		expect(nearestStrike([{ strike: 10 }, { strike: 11 }], 10.5)?.strike).toBe(10);
	});
});
