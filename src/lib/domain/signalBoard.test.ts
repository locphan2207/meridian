import { describe, expect, it } from 'vitest';

import { CHECK_GROUPS } from './checkNames';
import { checksFor, type Check, type CheckVerdict } from './checks';
import { boardSections, rowId, tally, verdictWord } from './signalBoard';

const NOTHING = {
	view: undefined,
	daily: undefined,
	positioning: undefined,
	volatility: undefined,
	targets: undefined,
	crowd: undefined,
	ownership: undefined,
	earnings: undefined
};

const check = (name: string, verdict: CheckVerdict, failed?: true): Check => ({
	name,
	verdict,
	detail: '',
	value: '—',
	...(failed ? { failed } : {})
});

describe('the board’s sections', () => {
	const checks = checksFor(NOTHING);
	const sections = boardSections(checks);

	it('are the meter’s four groups, in meter order', () => {
		expect(sections.map((s) => s.id)).toEqual(['price', 'street', 'positioning', 'crowd']);
		expect(sections.map((s) => s.label)).toEqual(['Price', 'Street', 'Positioning', 'Crowd']);
	});

	it('say what each group reads', () => {
		expect(sections.map((s) => s.reads)).toEqual([
			'the daily closes',
			'analysts and the last print',
			'options, short interest, insiders',
			'Stocktwits'
		]);
	});

	it('list every check in the read once, in the read’s order', () => {
		expect(sections.flatMap((s) => s.checks)).toEqual(checks);
		expect(sections.map((s) => s.checks.length)).toEqual(CHECK_GROUPS.map((g) => g.checks.length));
	});

	it('give a check outside the table a section of its own, where it falls', () => {
		const odd = [
			check('Trend · MA20', 'BULLISH'),
			check('Dark pools', 'NEUTRAL'),
			check('MACD 12/26/9', 'BEARISH')
		];
		const s = boardSections(odd);
		expect(s.map((x) => x.id)).toEqual(['price', 'check:Dark pools', 'price']);
		expect(s[1]).toMatchObject({ label: 'Dark pools', reads: '' });
		expect(s.flatMap((x) => x.checks)).toEqual(odd);
	});

	it('tally their own rows', () => {
		const s = boardSections([
			check('Trend · MA20', 'BULLISH'),
			check('Momentum · RSI 14', 'NEUTRAL'),
			check('Analyst consensus', 'BEARISH')
		]);
		expect(s.map((x) => x.tally)).toEqual(['1 bullish · 1 neutral', '1 bearish']);
	});

	it('are empty for an empty read', () => {
		expect(boardSections([])).toEqual([]);
	});
});

describe('the tally', () => {
	it('names only the counts that are there, sides first', () => {
		expect(
			tally([
				check('a', 'NEUTRAL'),
				check('b', 'BULLISH'),
				check('c', 'NEUTRAL'),
				check('d', 'BULLISH'),
				check('e', 'BULLISH')
			])
		).toBe('3 bullish · 2 neutral');
	});

	it('runs bullish, bearish, neutral, no data, unavailable', () => {
		expect(
			tally([
				check('a', 'ABSENT', true),
				check('b', 'ABSENT'),
				check('c', 'NEUTRAL'),
				check('d', 'BEARISH'),
				check('e', 'BULLISH')
			])
		).toBe('1 bullish · 1 bearish · 1 neutral · 1 no data · 1 unavailable');
	});

	it('counts a failed read apart from no data', () => {
		expect(tally([check('a', 'ABSENT', true), check('b', 'ABSENT', true)])).toBe('2 unavailable');
	});

	it('is empty for no rows', () => {
		expect(tally([])).toBe('');
	});
});

describe('the verdict’s word', () => {
	it('is sentence case', () => {
		expect(
			(['BULLISH', 'BEARISH', 'NEUTRAL', 'ABSENT'] as const).map((v) => verdictWord(v))
		).toEqual(['Bullish', 'Bearish', 'Neutral', 'No data']);
	});

	it('words a failed read as one, never as no data', () => {
		expect(verdictWord('ABSENT', true)).toBe('Unavailable');
	});

	it('is a check’s own failure, as checksFor marks it', () => {
		const checks = checksFor({
			...NOTHING,
			ownershipFailure: { message: 'Nasdaq did not answer', status: 502 },
			earningsFailure: { message: 'Nasdaq did not answer', status: 502 }
		});
		const failed = checks.filter((c) => c.failed).map((c) => c.name);
		expect(failed).toEqual(['Earnings', 'Insider activity']);
		for (const c of checks.filter((c) => c.failed)) {
			expect(verdictWord(c.verdict, c.failed)).toBe('Unavailable');
			expect(c.detail).toMatch(/unavailable · Nasdaq did not answer$/);
		}
		expect(
			checks.filter((c) => !c.failed).every((c) => verdictWord(c.verdict, c.failed) === 'No data')
		).toBe(true);
	});
});

describe('a row’s id', () => {
	it('is stable and readable', () => {
		expect(rowId('Trend · MA20')).toBe('signal-trend-ma20');
		expect(rowId('MACD 12/26/9')).toBe('signal-macd-12-26-9');
		expect(rowId('Short interest')).toBe('signal-short-interest');
	});

	it('is distinct for every check', () => {
		const ids = checksFor(NOTHING).map((c) => rowId(c.name));
		expect(new Set(ids).size).toBe(ids.length);
	});
});
