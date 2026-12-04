import { describe, expect, it } from 'vitest';
import { ApprovalBox, HOLD_MS, MAX_HELD, isState, readRedirect } from './xCallback';
import { randomToken } from './xAuth';

const S = randomToken(32);
const T0 = 1_000_000;

describe('the state', () => {
	it('is the runner’s 256 random bits, or at least 128', () => {
		expect(S).toHaveLength(43);
		expect(isState(S)).toBe(true);
		expect(isState(randomToken(16))).toBe(true);
	});
	it('refuses short, empty, missing and foreign shapes', () => {
		expect(isState('abc')).toBe(false);
		expect(isState('')).toBe(false);
		expect(isState(null)).toBe(false);
		expect(isState(undefined)).toBe(false);
		expect(isState(`${S.slice(0, 30)}/../${S.slice(0, 10)}`)).toBe(false);
		expect(isState('a'.repeat(129))).toBe(false);
	});
});

describe('X’s redirect', () => {
	it('reads a code under its state', () => {
		expect(readRedirect(new URLSearchParams({ code: 'abc', state: S }))).toEqual({ state: S, approval: { code: 'abc' } });
	});
	it('reads a refusal in X’s words, before any code', () => {
		expect(readRedirect(new URLSearchParams({ error: 'access_denied', error_description: 'The user denied', state: S }))).toEqual({
			state: S,
			approval: { error: 'access_denied: The user denied' }
		});
		expect(readRedirect(new URLSearchParams({ error: 'access_denied', code: 'abc', state: S }))?.approval).toEqual({ error: 'access_denied' });
	});
	it('is nothing without a state of the right shape, or without a code or an error', () => {
		expect(readRedirect(new URLSearchParams({ code: 'abc' }))).toBeUndefined();
		expect(readRedirect(new URLSearchParams({ code: 'abc', state: 'short' }))).toBeUndefined();
		expect(readRedirect(new URLSearchParams({ state: S }))).toBeUndefined();
		expect(readRedirect(new URLSearchParams({ code: 'a b', state: S }))).toBeUndefined();
		expect(readRedirect(new URLSearchParams({ code: 'x'.repeat(513), state: S }))).toBeUndefined();
	});
});

describe('the box', () => {
	it('hands an approval over once', () => {
		const box = new ApprovalBox();
		box.put(S, { code: 'abc' }, T0);
		expect(box.take(S, T0 + 1000)).toEqual({ code: 'abc' });
		expect(box.take(S, T0 + 2000)).toBeUndefined();
	});
	it('keeps the first answer for a state', () => {
		const box = new ApprovalBox();
		box.put(S, { code: 'first' }, T0);
		box.put(S, { code: 'second' }, T0 + 10);
		expect(box.take(S, T0 + 20)).toEqual({ code: 'first' });
	});
	it('forgets an approval after two minutes', () => {
		const box = new ApprovalBox();
		box.put(S, { code: 'abc' }, T0);
		expect(box.take(S, T0 + HOLD_MS)).toBeUndefined();
		box.put(S, { code: 'abc' }, T0);
		expect(box.take(S, T0 + HOLD_MS - 1)).toEqual({ code: 'abc' });
	});
	it('holds at most twenty, dropping the oldest', () => {
		const box = new ApprovalBox();
		const states = Array.from({ length: MAX_HELD + 5 }, () => randomToken(32));
		states.forEach((s, i) => box.put(s, { code: `c${i}` }, T0 + i));
		expect(box.size).toBe(MAX_HELD);
		expect(box.take(states[0], T0 + 100)).toBeUndefined();
		expect(box.take(states[4], T0 + 100)).toBeUndefined();
		expect(box.take(states[5], T0 + 100)).toEqual({ code: 'c5' });
		expect(box.take(states.at(-1)!, T0 + 100)).toEqual({ code: `c${MAX_HELD + 4}` });
	});
});
