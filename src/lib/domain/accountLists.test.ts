import { describe, expect, it } from 'vitest';
import { notesHref } from './notesLink';

describe('notesHref', () => {
	it('opens the terminal on the name with the Notes tab', () => {
		expect(notesHref('AAPL')).toBe('/terminal/AAPL?tab=notes');
	});
	it('upper-cases the symbol and encodes what a path cannot hold', () => {
		expect(notesHref('brk.b')).toBe('/terminal/BRK.B?tab=notes');
		expect(notesHref('a/b')).toBe('/terminal/A%2FB?tab=notes');
	});
	it('names one note to highlight', () => {
		expect(notesHref('NVDA', 'n1')).toBe('/terminal/NVDA?tab=notes&note=n1');
	});
});
