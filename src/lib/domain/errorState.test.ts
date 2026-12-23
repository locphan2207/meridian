import { describe, expect, it } from 'vitest';
import { errorForm, errorWords } from './errorState';

describe('errorForm', () => {
	it('is one quiet line while the stale banner is up', () => {
		expect(errorForm(true)).toBe('line');
	});

	it('is a box when the panel failed on its own', () => {
		expect(errorForm(false)).toBe('box');
	});
});

describe('errorWords', () => {
	it('keeps the upstream’s words, trimmed', () => {
		expect(errorWords('  Access Denied ')).toBe('Access Denied');
	});

	it('reads blank or missing words as absent', () => {
		expect(errorWords('')).toBeUndefined();
		expect(errorWords('   ')).toBeUndefined();
		expect(errorWords(undefined)).toBeUndefined();
	});
});
