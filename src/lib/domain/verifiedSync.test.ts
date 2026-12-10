import { describe, expect, it } from 'vitest';
import { lookupDue, repairsTo, VERIFIED_LOOKUP_MS } from './verifiedSync';

describe('lookupDue', () => {
	const now = 1_000_000;

	it('never asks about a stored true, throttled or not', () => {
		expect(lookupDue(true, undefined, now, false)).toBe(false);
		expect(lookupDue(true, undefined, now, true)).toBe(false);
	});

	it('asks about a stored false on sign-in, whenever', () => {
		expect(lookupDue(false, now - 1, now, false)).toBe(true);
	});

	it('asks on a read the first time, then at most once a minute', () => {
		expect(lookupDue(false, undefined, now, true)).toBe(true);
		expect(lookupDue(false, now - 1, now, true)).toBe(false);
		expect(lookupDue(false, now - VERIFIED_LOOKUP_MS + 1, now, true)).toBe(false);
		expect(lookupDue(false, now - VERIFIED_LOOKUP_MS, now, true)).toBe(true);
	});

	it('a clock that went backwards does not hold the lookup off', () => {
		expect(lookupDue(false, now + 5_000, now, true)).toBe(true);
	});
});

describe('repairsTo', () => {
	const at = (emailVerified: boolean, email = 'owner@desk.com') => ({ email, emailVerified });

	it('repairs a stored false that the provider says is true, for the same address in any case', () => {
		expect(repairsTo(at(false), at(true))).toBe(true);
		expect(repairsTo(at(false), at(true, 'Owner@Desk.com'))).toBe(true);
	});

	it('never moves toward false, and no answer is no repair', () => {
		expect(repairsTo(at(true), at(false))).toBe(false);
		expect(repairsTo(at(true), undefined)).toBe(false);
		expect(repairsTo(at(false), at(false))).toBe(false);
		expect(repairsTo(at(false), undefined)).toBe(false);
		expect(repairsTo(at(true), at(true))).toBe(false);
	});

	it('a confirmed address that is not the stored one repairs nothing', () => {
		expect(repairsTo(at(false), at(true, 'new@desk.com'))).toBe(false);
	});
});
