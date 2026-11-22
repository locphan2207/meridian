import { describe, expect, it } from 'vitest';

import type { ApiEarningsPrint } from '$lib/data/api';
import { checksFor, printFinding, type Check, type CheckInput } from './checks';
import { cardFigure, signalsLine, signalsUrl } from './signalsCard';

const NOTHING: CheckInput = {
	view: undefined,
	daily: undefined,
	positioning: undefined,
	volatility: undefined,
	targets: undefined,
	crowd: undefined,
	ownership: undefined,
	earnings: undefined
};

const byName = (checks: Check[], name: string) => checks.find((c) => c.name === name)!;

const print = (p: Partial<ApiEarningsPrint>): ApiEarningsPrint => ({ period: 'Sep 2026', reported: '2026-10-30', ...p });
const earnings = (p: Partial<ApiEarningsPrint>): Check => ({ name: 'Earnings', ...printFinding(print(p), undefined, undefined) });

describe('a check’s figure on the Signals card (#294)', () => {
	it('names the side of an earnings surprise, from the check’s own figure', () => {
		expect(earnings({ epsEstimate: 2, epsActual: 2.07 }).value).toBe('+3.5%');
		expect(cardFigure(earnings({ epsEstimate: 2, epsActual: 2.07 }))).toBe('Beat +3.5%');
		expect(cardFigure(earnings({ epsEstimate: 2, epsActual: 1.9 }))).toBe('Miss −5.0%');
		expect(cardFigure(earnings({ epsEstimate: 2, epsActual: 2 }))).toBe('In line');
	});

	it('prints a put/call ratio as one', () => {
		const options = byName(checksFor({ ...NOTHING, positioning: { putCallOI: 0.9 } as CheckInput['positioning'] }), 'Options positioning');
		expect(options.value).toBe('0.90');
		expect(cardFigure(options)).toBe('P/C 0.90');
	});

	it('counts the insiders who bought', () => {
		const insiders = (value: string): Check => ({ name: 'Insider activity', verdict: 'NEUTRAL', detail: '', value });
		expect(cardFigure(insiders('0 buy · 0 sell'))).toBe('0 buys');
		expect(cardFigure(insiders('1 buy · 3 sell'))).toBe('1 buy');
		expect(cardFigure(insiders('2 buy · 0 sell'))).toBe('2 buys');
	});

	it('says which side a retail share is', () => {
		const crowd = { symbol: 'X', bullish: 56, bearish: 44, tagged: 41, messages: 90, buzz: [], at: 0 };
		const retail = byName(checksFor({ ...NOTHING, crowd }), 'Retail sentiment');
		expect(retail.value).toBe('56%');
		expect(cardFigure(retail)).toBe('56% bull');
	});

	it('is every other check’s own value, unchanged', () => {
		const rsi: Check = { name: 'Momentum · RSI 14', verdict: 'NEUTRAL', detail: '', value: '58.5' };
		const analysts: Check = { name: 'Analyst consensus', verdict: 'NEUTRAL', detail: '', value: 'Hold' };
		const relative: Check = { name: 'Relative strength', verdict: 'BULLISH', detail: '', value: '+1.47%' };
		expect([rsi, analysts, relative].map(cardFigure)).toEqual(['58.5', 'Hold', '+1.47%']);
	});

	it('is an em dash for every check with no data', () => {
		for (const check of checksFor(NOTHING)) {
			expect(check.verdict).toBe('ABSENT');
			expect(cardFigure(check)).toBe('—');
		}
	});

	it('prints a figure in a shape it does not know as the check gave it', () => {
		expect(cardFigure({ name: 'Insider activity', verdict: 'NEUTRAL', value: 'many' })).toBe('many');
		expect(cardFigure({ name: 'Earnings', verdict: 'BULLISH', value: 'Beat' })).toBe('Beat');
	});
});

describe('the line under the ticker', () => {
	const NOW = Date.UTC(2026, 10, 16, 20);

	it('names the close outside the session, by its market date', () => {
		expect(signalsLine({ name: 'Apple Inc.', count: 11, basis: 'close', closeDate: '2026-11-13', now: NOW })).toBe(
			'Apple Inc. · 11 checks on the Nov 13 close'
		);
	});

	it('is the reading’s time in the session, on the reader’s clock', () => {
		const at = Date.UTC(2026, 10, 16, 19, 32);
		expect(
			signalsLine({ name: 'Apple Inc.', count: 11, basis: 'live', at, now: NOW, timeZone: 'America/New_York', locale: 'en-US' })
		).toBe('Apple Inc. · 11 checks as of 2:32 PM EST');
	});

	it('says only the count with no time to state, and leaves out a missing name', () => {
		expect(signalsLine({ name: undefined, count: 11, basis: 'close', closeDate: 'soon', now: NOW })).toBe('11 checks');
		expect(signalsLine({ name: '  ', count: 1, now: NOW })).toBe('1 check');
	});
});

describe('the card’s link', () => {
	it('opens the Signals tab', () => {
		expect(signalsUrl('aapl')).toBe('https://meridianstock.app/terminal/AAPL/signals');
		expect(signalsUrl('BRK.B')).toBe('https://meridianstock.app/terminal/BRK.B/signals');
	});
});
