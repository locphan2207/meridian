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

const seven = (...verdicts: CheckVerdict[]): Check[] =>
	verdicts.map((v, i) => check(`Check ${i}`, v));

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

	it('reports no conviction rather than dividing by zero', () => {
		expect(result.conviction).toBe(0);
		expect(Number.isFinite(result.conviction)).toBe(true);
		expect(result.answeredCount).toBe(0);
		expect(result.absentCount).toBe(7);
	});

	it('has no symbol to name when nothing is selected', () => {
		expect(read(seven(...Array<CheckVerdict>(7).fill('ABSENT')), undefined).sentence).toBe(
			'Nothing selected.'
		);
	});
});

describe('conviction', () => {
	/*
	 * The denominator is the checks that *answered*, not seven. Counting absent
	 * checks as evidence would drag every thinly covered name toward a false
	 * middle and make conviction a measure of coverage rather than agreement.
	 */
	it('divides by the checks that answered, not by all seven', () => {
		const result = read(
			seven('BULLISH', 'BULLISH', 'BULLISH', 'ABSENT', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result.answeredCount).toBe(3);
		expect(result.conviction).toBe(100);
	});

	it('is zero when the checks that answered are evenly split', () => {
		const result = read(
			seven('BULLISH', 'BULLISH', 'BEARISH', 'BEARISH', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result.conviction).toBe(0);
		expect(result.stance).toBe('finely balanced');
	});

	it('treats a neutral verdict as an answer that takes no side', () => {
		const result = read(
			seven('BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result.answeredCount).toBe(4);
		expect(result.flatCount).toBe(3);
		expect(result.conviction).toBe(25);
	});
});

describe('the sentence', () => {
	it('names how many checks answered only when some did not', () => {
		const partial = read(
			seven('BULLISH', 'BULLISH', 'ABSENT', 'ABSENT', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(partial.sentence).toContain('(on 2 of 7 checks)');

		const complete = read(
			seven('BULLISH', 'BULLISH', 'BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		// On a fully covered name the qualifier is noise.
		expect(complete.sentence).not.toContain('of 7 checks');
	});

	it('states both sides when the checks are contested', () => {
		const result = read(
			seven('BULLISH', 'BULLISH', 'BEARISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		expect(result.sentence).toContain('favour it');
		expect(result.sentence).toContain('argue the other way');
	});

	it('says nothing pushes back when one side is unopposed', () => {
		const result = read(
			seven('BULLISH', 'BULLISH', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL'),
			view
		);
		expect(result.sentence).toContain('nothing pushes back');
	});

	it('handles every answering check declining to take a side', () => {
		const result = read(
			seven('NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'NEUTRAL', 'ABSENT', 'ABSENT', 'ABSENT'),
			view
		);
		expect(result.sentence).toContain('not one check will take a side');
		expect(result.conviction).toBe(0);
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
