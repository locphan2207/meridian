import { describe, expect, it } from 'vitest';

import type { SymbolView } from '$lib/data/view';
import type { Check, CheckVerdict } from './checks';
import { read } from './theRead';

/**
 * The read is the product's signature: it states an opinion in a full sentence.
 * That makes its failure mode unusually expensive — a confident sentence about
 * a name nothing is known about reads exactly like a confident sentence about a
 * name everything is known about.
 *
 * These tests pin the places where it must decline to assert.
 */

const check = (name: string, verdict: CheckVerdict): Check => ({
	name,
	verdict,
	detail: '',
	value: ''
});

const view = { symbol: 'AAPL', pending: false, stale: false } as SymbolView;

/** The seven checks' real names, in `checksFor` order, so the wording is the shipped wording. */
const NAMES = [
	'Trend · MA20',
	'Momentum · RSI 14',
	'MACD 12/26/9',
	'Analyst consensus',
	'Options positioning',
	'Retail sentiment',
	'Relative strength'
];

const seven = (...verdicts: CheckVerdict[]): Check[] => verdicts.map((v, i) => check(NAMES[i], v));

describe('when nothing has answered', () => {
	const result = read(seven(...Array<CheckVerdict>(7).fill('ABSENT')), view);

	/*
	 * A thinly covered name, or one whose reads are still in flight. Asserting a
	 * stance here would be inventing one — and this is precisely the case the
	 * simulated dataset never produced, because every symbol had a value for
	 * every field.
	 */
	it('says so instead of taking a stance', () => {
		expect(result.stance).toBe('not yet readable');
		expect(result.sentence).toBe('AAPL has nothing to read yet — no check has an input.');
	});

	it('counts every check as absent and none as answered', () => {
		expect(result.answeredCount).toBe(0);
		expect(result.absentCount).toBe(7);
		expect(result.neutralCount).toBe(0);
	});

	it('has no symbol to name when nothing is selected', () => {
		expect(read(seven(...Array<CheckVerdict>(7).fill('ABSENT')), undefined).sentence).toBe(
			'Nothing selected.'
		);
	});
});

describe('the stance', () => {
	/*
	 * The net of the checks that *answered*. Counting absent checks as neutral
	 * votes would drag every thinly covered name toward a false middle.
	 */
	it.each([
		[
			['BULLISH', 'BULLISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'],
			'are strongly bullish'
		],
		[['BULLISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'], 'lean bullish'],
		[['BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'], 'tilt bullish'],
		[
			['BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'],
			'are evenly split'
		],
		[['BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'], 'tilt bearish'],
		[['BEARISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'], 'lean bearish'],
		[
			['BEARISH', 'BEARISH', 'BEARISH', 'BEARISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL'],
			'are strongly bearish'
		]
	] as [CheckVerdict[], string][])('%j reads "%s"', (verdicts, stance) => {
		expect(read(seven(...verdicts), view).stance).toBe(stance);
	});

	it('ignores absent checks rather than counting them as neutral', () => {
		const result = read(
			seven('BULLISH', 'BULLISH', 'BULLISH', 'ABSENT', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result.answeredCount).toBe(3);
		expect(result.stance).toBe('are strongly bullish');
	});

	/*
	 * "AAPL is slipping" on a day AAPL was up: the stance used to read as a
	 * claim about the price. It is a claim about the checks, and says so.
	 */
	it('is about the signals, never the price', () => {
		const { sentence } = read(
			seven('BULLISH', 'NEUTRAL', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'BEARISH', 'NEUTRAL'),
			view
		);
		expect(sentence.startsWith("AAPL's signals ")).toBe(true);
		expect(sentence).not.toMatch(/slipping|under pressure|bid|footing/);
	});
});

describe('the sentence', () => {
	it('leads with the winning side when the checks are contested', () => {
		expect(
			read(seven('BULLISH', 'NEUTRAL', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'BEARISH', 'NEUTRAL'), view)
				.sentence
		).toBe(
			"AAPL's signals tilt bearish — MACD and retail sentiment are bearish, trend is bullish."
		);

		expect(
			read(seven('BULLISH', 'NEUTRAL', 'BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'), view)
				.sentence
		).toBe("AAPL's signals tilt bullish — trend and MACD are bullish, analysts are bearish.");
	});

	it('leads with bullish on a tie, as the tally does', () => {
		expect(
			read(seven('NEUTRAL', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'BULLISH', 'NEUTRAL', 'NEUTRAL'), view)
				.sentence
		).toBe("AAPL's signals are evenly split — options positioning is bullish, RSI is bearish.");
	});

	it('says the other side is empty when one side is unopposed', () => {
		expect(
			read(seven('BULLISH', 'NEUTRAL', 'NEUTRAL', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'), view)
				.sentence
		).toBe("AAPL's signals lean bullish — trend and analysts are bullish and no check is bearish.");

		expect(
			read(seven('NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'BEARISH'), view)
				.sentence
		).toBe("AAPL's signals tilt bearish — the move vs S&P is bearish and no check is bullish.");
	});

	it('agrees the verb with the check, not with a fixed plural', () => {
		const one = read(
			seven('NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		expect(one.sentence).toContain('analysts are bullish');
		const other = read(
			seven('BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		expect(other.sentence).toContain('trend is bullish');
		expect(other.sentence).not.toContain('favour');
	});

	it('counts the checks past the second on a side rather than dropping them', () => {
		expect(
			read(seven('BULLISH', 'BULLISH', 'BULLISH', 'BULLISH', 'NEUTRAL', 'BEARISH', 'NEUTRAL'), view)
				.sentence
		).toBe(
			"AAPL's signals are strongly bullish — trend, RSI and two more are bullish; retail sentiment is bearish."
		);

		expect(
			read(seven('NEUTRAL', 'BEARISH', 'BEARISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'), view)
				.sentence
		).toBe(
			"AAPL's signals are strongly bearish — RSI, MACD and one more are bearish and no check is bullish."
		);
	});

	it('keeps the sides apart when both carry a list', () => {
		expect(
			read(seven('BEARISH', 'BULLISH', 'BEARISH', 'BULLISH', 'BEARISH', 'BULLISH', 'BULLISH'), view)
				.sentence
		).toBe(
			"AAPL's signals tilt bullish — RSI, analysts and two more are bullish; trend, MACD and one more are bearish."
		);
	});

	it('does not call it a split when every answering check is neutral', () => {
		const result = read(
			seven('NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result.stance).toBe('are neutral');
		expect(result.sentence).toBe(
			"AAPL's signals are neutral — no check takes a side (on 4 of 7 checks)."
		);
	});

	it('names how many checks answered only when some did not', () => {
		const partial = read(
			seven('BULLISH', 'ABSENT', 'ABSENT', 'ABSENT', 'BEARISH', 'BEARISH', 'ABSENT'),
			view
		);
		expect(partial.sentence).toBe(
			"AAPL's signals tilt bearish — options positioning and retail sentiment are bearish, trend is bullish (on 3 of 7 checks)."
		);

		const complete = read(
			seven('BULLISH', 'BULLISH', 'BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		// On a fully covered name the qualifier is noise.
		expect(complete.sentence).not.toContain('of 7 checks');
	});
});

describe('the tally', () => {
	it('counts each verdict, absent apart from neutral', () => {
		const result = read(
			seven('BULLISH', 'NEUTRAL', 'NEUTRAL', 'BEARISH', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result).toMatchObject({
			bullishCount: 1,
			bearishCount: 1,
			neutralCount: 2,
			absentCount: 3,
			answeredCount: 4
		});
	});
});

describe('the meter', () => {
	it('keeps one cell per check, in check order', () => {
		const verdicts: CheckVerdict[] = [
			'BULLISH',
			'BEARISH',
			'NEUTRAL',
			'ABSENT',
			'BULLISH',
			'NEUTRAL',
			'BEARISH'
		];
		expect(read(seven(...verdicts), view).meter).toEqual(verdicts);
	});
});
