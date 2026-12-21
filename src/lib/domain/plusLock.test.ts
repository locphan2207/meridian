import { describe, expect, it } from 'vitest';

import { PLUS_FEATURES } from '$lib/data/api';
import { LOCK_BUTTONS, lockAction, marked, plusFeatures } from './plusLock';

const ALL = [...PLUS_FEATURES];
const OFFER = { offer: { trialDays: 90 as const } };

describe('plusFeatures', () => {
	it('opens everything while the session is still asking, so no chip flashes', () => {
		expect(plusFeatures({ settled: false, signedIn: false, terms: { billable: true } })).toEqual(ALL);
	});

	it('signed in, is the account’s own list', () => {
		expect(plusFeatures({ settled: true, signedIn: true, accountFeatures: [], terms: { billable: true } })).toEqual([]);
		expect(plusFeatures({ settled: true, signedIn: true, accountFeatures: ALL })).toEqual(ALL);
		expect(plusFeatures({ settled: true, signedIn: true, accountFeatures: ['macro'] })).toEqual(['macro']);
	});

	it('signed in, ignores the terms: the account already says what billing decided', () => {
		expect(plusFeatures({ settled: true, signedIn: true, accountFeatures: [], terms: { billable: false } })).toEqual([]);
	});

	it('signed out, is nothing while billable and everything while billing is off', () => {
		expect(plusFeatures({ settled: true, signedIn: false, terms: { billable: true } })).toEqual([]);
		expect(plusFeatures({ settled: true, signedIn: false, terms: { billable: false } })).toEqual(ALL);
	});

	it('signed out with the terms not in yet, is everything', () => {
		expect(plusFeatures({ settled: true, signedIn: false })).toEqual(ALL);
	});

	it('returns a copy, never the caller’s array', () => {
		const own = ['notes'] as const;
		const out = plusFeatures({ settled: true, signedIn: true, accountFeatures: own });
		expect(out).not.toBe(own);
	});
});

describe('marked', () => {
	it('marks a feature the reader lacks, and nothing for a view that is not a feature', () => {
		expect(marked([], 'macro')).toBe(true);
		expect(marked(['macro'], 'macro')).toBe(false);
		expect(marked([], undefined)).toBe(false);
	});

	it('marks nothing for an entitled reader', () => {
		for (const f of PLUS_FEATURES) expect(marked(ALL, f)).toBe(false);
	});
});

describe('lockAction', () => {
	it('signed in on Free is Unlock, offer or not', () => {
		expect(lockAction(true, undefined)).toBe('unlock');
		expect(lockAction(true, OFFER)).toBe('unlock');
	});

	it('signed out during the offer is the trial', () => {
		expect(lockAction(false, OFFER)).toBe('trial');
	});

	it('signed out without the offer, or before the terms answer, is the sheet’s signed-out path', () => {
		expect(lockAction(false, {})).toBe('join');
		expect(lockAction(false, undefined)).toBe('join');
	});

	it('only the trial carries the offer’s line, and paid buttons use plain action copy', () => {
		expect(LOCK_BUTTONS.unlock.label).toBe('Upgrade to Plus');
		expect(LOCK_BUTTONS.join.label).toBe('Get Meridian Plus');
		expect(LOCK_BUTTONS.trial.label).toBe('Start 3 months free');
		expect(LOCK_BUTTONS.trial.note).toBe('Launch offer: new accounts get 3 months of Plus free. No card — it ends by itself.');
		expect(LOCK_BUTTONS.unlock.note).toBeUndefined();
		expect(LOCK_BUTTONS.join.note).toBeUndefined();
	});
});
