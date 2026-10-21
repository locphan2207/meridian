import { describe, expect, it } from 'vitest';

import type { ApiBar } from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { checksFor, type Check, type CheckInput } from './checks';
import { coverageFacts } from './sentiment';

/**
 * The seven checks are the product: The read, the conviction meter and the
 * signal board are all assembled from nothing but their verdicts. These tests
 * pin the two properties that make them trustworthy — that a check with no
 * input says so rather than guessing, and that no two checks are secretly the
 * same number.
 */

/** A daily series with an explicit shape, so a verdict is predictable. */
function bars(closes: number[]): ApiBar[] {
	return closes.map((close, i) => ({
		date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
		open: close,
		high: close,
		low: close,
		close
	}));
}

const ramp = (n: number, from: number, step: number) =>
	Array.from({ length: n }, (_, i) => from + i * step);

const NOTHING: CheckInput = {
	view: undefined,
	daily: undefined,
	positioning: undefined,
	volatility: undefined,
	targets: undefined,
	crowd: undefined
};

const byName = (checks: Check[], fragment: string): Check => {
	const hit = checks.find((c) => c.name.toLowerCase().includes(fragment.toLowerCase()));
	if (!hit) throw new Error(`no check matching ${fragment}: ${checks.map((c) => c.name).join(', ')}`);
	return hit;
};

describe('checksFor', () => {
	it('always returns the same seven checks in the same order', () => {
		expect(checksFor(NOTHING)).toHaveLength(7);
		expect(checksFor({ ...NOTHING, daily: bars(ramp(60, 100, 1)) })).toHaveLength(7);
	});

	/*
	 * The invariant the whole migration turns on. Every one of these inputs is
	 * genuinely optional — an ETF has no analyst coverage, most listings have no
	 * chain, a recent listing has too little history — and a check with no input
	 * must be ABSENT rather than NEUTRAL. Neutral is a reading; this is the
	 * absence of one, and `theRead` divides by the difference.
	 */
	it('answers ABSENT — never NEUTRAL — when it has nothing to read', () => {
		const checks = checksFor(NOTHING);
		expect(checks.every((c) => c.verdict === 'ABSENT')).toBe(true);
		expect(checks.some((c) => c.verdict === 'NEUTRAL')).toBe(false);
	});

	/*
	 * Ten sessions cannot seed a 20-day mean, a 14-period RSI or a 26/9 MACD.
	 *
	 * The RSI arm of this is the one that was silently broken: `rsi()` clamped
	 * its window instead of warming up, so it always returned a value and the
	 * "Not enough history to seed an RSI" branch was unreachable. A listing four
	 * days old scored a "Momentum · RSI 14" beside names with years of history.
	 */
	it('stays ABSENT on history too short for the indicator', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(10, 100, 1)) });
		expect(byName(checks, 'trend').verdict).toBe('ABSENT');
		expect(byName(checks, 'momentum').verdict).toBe('ABSENT');
		expect(byName(checks, 'macd').verdict).toBe('ABSENT');
	});

	it('reads an RSI as soon as there is a full window to read', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(30, 100, 1)) });
		expect(byName(checks, 'momentum').verdict).not.toBe('ABSENT');
	});
});

describe('trend · MA20', () => {
	it('is bullish above the 20-day mean and bearish below it', () => {
		const rising = checksFor({ ...NOTHING, daily: bars(ramp(60, 100, 1)) });
		expect(byName(rising, 'trend').verdict).toBe('BULLISH');

		const falling = checksFor({ ...NOTHING, daily: bars(ramp(60, 160, -1)) });
		expect(byName(falling, 'trend').verdict).toBe('BEARISH');
	});
});

describe('momentum · RSI 14', () => {
	it('calls a relentless advance overbought', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(60, 100, 1)) });
		const rsi = byName(checks, 'momentum');
		expect(rsi.verdict).toBe('BEARISH');
		expect(Number(rsi.value)).toBeGreaterThan(70);
	});

	it('calls a relentless decline oversold', () => {
		const checks = checksFor({ ...NOTHING, daily: bars(ramp(60, 160, -1)) });
		const rsi = byName(checks, 'momentum');
		expect(rsi.verdict).toBe('BULLISH');
		expect(Number(rsi.value)).toBeLessThan(35);
	});
});

describe('trend and MACD are two checks, not one counted twice', () => {
	/*
	 * Both used to key off the MACD histogram, so they could never disagree —
	 * one check counted twice, inflating conviction by a seventh whenever the
	 * trend was clear. They read different statistics now, so a series that is
	 * above its 20-day mean while its MACD histogram has rolled over must be
	 * able to produce two different verdicts.
	 */
	it('can disagree on a series that is rising but decelerating', () => {
		// A strong advance that flattens: still well above the MA20, but the
		// histogram turns down as the fast EMA stops pulling away.
		const closes = [...ramp(40, 100, 2), ...ramp(25, 180, 0.05)];
		const checks = checksFor({ ...NOTHING, daily: bars(closes) });

		const trend = byName(checks, 'trend');
		const macd = byName(checks, 'macd');

		expect(trend.verdict).toBe('BULLISH');
		expect(macd.verdict).not.toBe('ABSENT');
		expect(macd.verdict).not.toBe(trend.verdict);
	});
});

describe('consensus', () => {
	it('reads the analyst split when there is coverage', () => {
		const checks = checksFor({
			...NOTHING,
			targets: { analystCount: 30, buy: 24, hold: 5, sell: 1, consensus: 'Buy' }
		});
		expect(byName(checks, 'consensus').verdict).toBe('BULLISH');
	});

	it('is ABSENT for a listing nobody covers', () => {
		const checks = checksFor({
			...NOTHING,
			targets: { analystCount: 0, buy: 0, hold: 0, sell: 0 }
		});
		expect(byName(checks, 'consensus').verdict).toBe('ABSENT');
		expect(byName(checks, 'consensus').detail).toBe('No analyst coverage');
	});

	it('is ABSENT with no counts at all', () => {
		const checks = checksFor({ ...NOTHING, targets: undefined });
		expect(byName(checks, 'consensus').detail).toBe('No analyst coverage');
		// A published word with nobody counted behind it is not coverage either.
		const word = checksFor({
			...NOTHING,
			targets: { analystCount: 0, buy: 0, hold: 0, sell: 0, consensus: 'Buy', mean: 50 }
		});
		expect(byName(word, 'consensus').detail).toBe('No analyst coverage');
	});

	// CRWV's shape: Nasdaq publishes a Buy "based on 0 analysts" over 26 rated.
	// The Coverage panel counted the buckets and showed the Buy; the board read
	// only analystCount and dropped the check.
	it('reads a published word when analystCount is 0 but the buckets are not', () => {
		const targets = { analystCount: 0, buy: 19, hold: 4, sell: 3, consensus: 'Buy', mean: 135.08 };
		const check = byName(checksFor({ ...NOTHING, targets }), 'consensus');
		expect(check.verdict).toBe('BULLISH');
		expect(check.detail).toBe('26 firms · target 135');
		expect(coverageFacts(targets)).toEqual({ firms: 26, word: 'Buy' });
	});

	// BOSC's shape: one firm, one buy, no published word. No consensus is
	// derived from the bucket — the source folds strong-buy into buy, so a word
	// of ours could claim a bucket it cannot express.
	it('is ABSENT "No published consensus" for coverage with no word', () => {
		const targets = { analystCount: 1, buy: 1, hold: 0, sell: 0, mean: 8 };
		const check = byName(checksFor({ ...NOTHING, targets }), 'consensus');
		expect(check.verdict).toBe('ABSENT');
		expect(check.detail).toBe('No published consensus · 1 firm · target 8');
	});
});

describe('retail', () => {
	it('is ABSENT when no message carried a sentiment tag', () => {
		const checks = checksFor({
			...NOTHING,
			crowd: { symbol: 'X', tagged: 0, messages: 30, buzz: [], at: 0 }
		});
		// A name nobody has tagged has no split — 50/50 would read as genuine
		// ambivalence, which is a different and false claim.
		expect(byName(checks, 'retail').verdict).toBe('ABSENT');
	});

	it('reads a lopsided tagged sample', () => {
		const checks = checksFor({
			...NOTHING,
			crowd: { symbol: 'X', bullish: 88, bearish: 12, tagged: 40, messages: 120, buzz: [], at: 0 }
		});
		expect(byName(checks, 'retail').verdict).toBe('BULLISH');
	});
});

describe('relative strength', () => {
	it('is ABSENT without a benchmark comparison', () => {
		const view = { symbol: 'X', pending: false, stale: false } as SymbolView;
		expect(byName(checksFor({ ...NOTHING, view }), 'relative').verdict).toBe('ABSENT');
	});
});

describe('options positioning', () => {
	const verdictAt = (putCallOI: number) =>
		byName(checksFor({ ...NOTHING, positioning: { putCallOI } as CheckInput['positioning'] }), 'positioning')
			.verdict;

	it('bands on the same rule as every printed put/call note', () => {
		expect(verdictAt(0.6)).toBe('BULLISH');
		expect(verdictAt(0.749)).toBe('NEUTRAL');
		expect(verdictAt(1.004)).toBe('NEUTRAL');
		expect(verdictAt(1.2)).toBe('BEARISH');
	});
});
