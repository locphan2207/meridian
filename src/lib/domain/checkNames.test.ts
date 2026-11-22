import { describe, expect, it } from 'vitest';

import {
	CHECK_COUNT,
	CHECK_GROUPS,
	CHECK_NAMES,
	checkAnchor,
	groupOf,
	groupRuns,
	inWords,
	nameOf
} from './checkNames';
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

	it('puts each label inside the name the Signals card prints (#294)', () => {
		for (const name of Object.values(CHECK_NAMES)) expect(name.card).toContain(name.label);
		expect(checks.map((c) => nameOf(c).card)).toEqual([
			'Trend (20-day)',
			'RSI',
			'MACD',
			'vs S&P (5 days)',
			'200-day trend',
			'Analysts',
			'Earnings',
			'Options',
			'Short interest',
			'Insiders',
			'Retail'
		]);
	});

	it('falls back to the full name for a check outside the table', () => {
		expect(nameOf({ name: 'Breadth' })).toEqual({
			label: 'Breadth',
			spoken: 'breadth',
			card: 'Breadth',
			plural: false
		});
	});
});

describe('the check groups', () => {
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

	it('puts every check in exactly one group', () => {
		for (const check of checks) {
			expect(CHECK_GROUPS.filter((g) => g.checks.includes(check.name))).toHaveLength(1);
		}
		expect(CHECK_GROUPS.flatMap((g) => g.checks)).toHaveLength(checks.length);
	});

	it('reads, group after group, as the checks in order', () => {
		expect(CHECK_GROUPS.flatMap((g) => g.checks)).toEqual(checks.map((c) => c.name));
	});

	it('is Price, Street, Positioning and Crowd, of five, two, three and one', () => {
		expect(CHECK_GROUPS.map((g) => g.label)).toEqual(['Price', 'Street', 'Positioning', 'Crowd']);
		expect(groupRuns(checks)).toEqual([5, 2, 3, 1]);
	});

	it('names the group of a check, and none for a check outside the table', () => {
		expect(groupOf({ name: 'Earnings' })?.id).toBe('street');
		expect(groupOf({ name: 'Breadth' })).toBeUndefined();
	});

	it('keeps a check outside every group as a run of its own', () => {
		const odd = [{ name: 'Breadth' }, { name: 'Volume' }, { name: 'Earnings' }];
		expect(groupRuns(odd)).toEqual([1, 1, 1]);
		expect(groupRuns([])).toEqual([]);
	});
});

describe('a check’s anchor on the board', () => {
	it('is a plain id from the full name, one per check', () => {
		expect(checkAnchor('Trend · MA20')).toBe('signal-trend-ma20');
		expect(checkAnchor('MACD 12/26/9')).toBe('signal-macd-12-26-9');
		const ids = Object.keys(CHECK_NAMES).map(checkAnchor);
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) expect(id).toMatch(/^signal-[a-z0-9]+(-[a-z0-9]+)*$/);
	});
});

describe('inWords', () => {
	it('spells small counts and leaves large ones as figures', () => {
		expect(inWords(2)).toBe('two');
		expect(inWords(7)).toBe('seven');
		expect(inWords(12)).toBe('12');
	});
});
