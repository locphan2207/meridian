import { describe, expect, it } from 'vitest';

import { CHECK_COUNT, CHECK_NAMES, inWords, nameOf } from './checkNames';
import { checksFor } from './checks';

/**
 * The meter labels its bars from this table and the sentence names checks from
 * it, so a check missing here would be a bar and a clause that a reader cannot
 * match up.
 */
describe('the check names', () => {
	const checks = checksFor({
		view: undefined,
		daily: undefined,
		positioning: undefined,
		volatility: undefined,
		targets: undefined,
		crowd: undefined,
		ownership: undefined,
		earnings: undefined
	});

	it('has a row for every check, in order', () => {
		expect(checks.map((c) => c.name)).toEqual(Object.keys(CHECK_NAMES));
	});

	it('counts the checks it names', () => {
		expect(CHECK_COUNT).toBe(checks.length);
		expect(CHECK_COUNT).toBe(11);
	});

	it('puts each label inside the phrase the sentence says', () => {
		for (const name of Object.values(CHECK_NAMES)) {
			expect(name.spoken.toLowerCase()).toContain(name.label.toLowerCase());
		}
	});

	it('falls back to the full name for a check outside the table', () => {
		expect(nameOf({ name: 'Breadth' })).toEqual({
			label: 'Breadth',
			spoken: 'breadth',
			plural: false
		});
	});
});

describe('inWords', () => {
	it('spells small counts and leaves large ones as figures', () => {
		expect(inWords(2)).toBe('two');
		expect(inWords(7)).toBe('seven');
		expect(inWords(12)).toBe('12');
	});
});
