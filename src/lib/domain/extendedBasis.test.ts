import { describe, expect, it } from 'vitest';
import { basisDate, extendedMove } from './extendedBasis';

// October 2026 is EDT (UTC-4). Tue 27 Oct, 20:00 ET = 2026-10-28T00:00Z.
const at = (iso: string) => new Date(iso);
const AFTER_CLOSE = at('2026-10-27T22:00:00Z'); // Tue 18:00 ET
const OVERNIGHT = at('2026-10-28T04:45:00Z'); // Wed 00:45 ET
const PRE = at('2026-10-28T11:00:00Z'); // Wed 07:00 ET

describe('basisDate', () => {
	it('post-market, before midnight: today', () => {
		expect(basisDate('post', AFTER_CLOSE)).toBe('2026-10-27');
	});
	it('post-market, after midnight: yesterday, though the Eastern date has turned', () => {
		expect(basisDate('post', OVERNIGHT)).toBe('2026-10-27');
	});
	it('pre-market: the last session before today', () => {
		expect(basisDate('pre', PRE)).toBe('2026-10-27');
	});
	it('rolls a weekend back to Friday', () => {
		expect(basisDate('post', at('2026-10-31T16:00:00Z'))).toBe('2026-10-30'); // Sat noon
		expect(basisDate('post', at('2026-11-02T06:00:00Z'))).toBe('2026-10-30'); // Mon 01:00
		expect(basisDate('pre', at('2026-11-02T12:00:00Z'))).toBe('2026-10-30'); // Mon 07:00
	});
});

describe('extendedMove', () => {
	it('RIVN: measured from the 4:00 PM close, not Nasdaq\'s +3.41%', () => {
		const move = extendedMove('post', 11.8196, { date: '2026-10-27', px: 11.8 }, AFTER_CLOSE);
		expect(move).toEqual({ change: 0.0196, pct: 0.17 });
	});

	it('an unchanged close is a zero, not an absence', () => {
		expect(extendedMove('post', 11.8, { date: '2026-10-27', px: 11.8 }, AFTER_CLOSE)).toEqual({ change: 0, pct: 0 });
	});

	it('never reports a negative zero', () => {
		const m = extendedMove('post', 11.8196, { date: '2026-10-27', px: 11.82 }, AFTER_CLOSE);
		expect(Object.is(m.pct, 0)).toBe(true);
		expect(m.change).toBe(-0.0004);
	});

	it('overnight: Wednesday 00:45 still matches Tuesday\'s close', () => {
		expect(extendedMove('post', 11.8196, { date: '2026-10-27', px: 11.8 }, OVERNIGHT)).toEqual({ change: 0.0196, pct: 0.17 });
	});

	it('a close from the wrong day is absent', () => {
		expect(extendedMove('post', 11.8196, { date: '2026-10-26', px: 11.43 }, OVERNIGHT)).toEqual({});
		// The cached quote straddling 16:00: yesterday's close under today's print.
		expect(extendedMove('post', 11.9, { date: '2026-10-27', px: 11.8 }, at('2026-10-28T21:00:00Z'))).toEqual({});
	});

	it('no close is absent', () => {
		expect(extendedMove('post', 11.8196, undefined, AFTER_CLOSE)).toEqual({});
	});

	it('no price is absent', () => {
		expect(extendedMove('post', undefined, { date: '2026-10-27', px: 11.8 }, AFTER_CLOSE)).toEqual({});
	});

	it('pre-market: from yesterday\'s regular close', () => {
		expect(extendedMove('pre', 12.04, { date: '2026-10-27', px: 11.8 }, PRE)).toEqual({ change: 0.24, pct: 2.03 });
	});
});
