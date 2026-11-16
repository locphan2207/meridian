import { describe, expect, it } from 'vitest';
import { trapStep } from './focusTrap';

describe('trapStep', () => {
	it('steps forward and back through the panel', () => {
		expect(trapStep(0, 3, false)).toBe(1);
		expect(trapStep(2, 3, true)).toBe(1);
	});

	it('wraps at both ends', () => {
		expect(trapStep(2, 3, false)).toBe(0);
		expect(trapStep(0, 3, true)).toBe(2);
	});

	it('brings focus from outside the panel to its first or last control', () => {
		expect(trapStep(-1, 3, false)).toBe(0);
		expect(trapStep(-1, 3, true)).toBe(2);
		expect(trapStep(7, 3, false)).toBe(0);
	});

	it('stays on the only control', () => {
		expect(trapStep(0, 1, false)).toBe(0);
		expect(trapStep(0, 1, true)).toBe(0);
	});

	it('answers nothing when there is nothing to focus', () => {
		expect(trapStep(-1, 0, false)).toBeUndefined();
	});
});
