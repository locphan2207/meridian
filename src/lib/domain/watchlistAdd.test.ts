import { describe, expect, it } from 'vitest';
import { watchlistAddOf } from './watchlistAdd';

describe('watchlistAddOf', () => {
	it('is the symbol of a symbol result', () => {
		expect(watchlistAddOf({ to: 'symbol', symbol: 'NVDA' })).toBe('NVDA');
	});

	it('is nothing for every other kind of result', () => {
		expect(watchlistAddOf({ to: 'map' })).toBeUndefined();
		expect(watchlistAddOf({ to: 'screener' })).toBeUndefined();
		expect(watchlistAddOf({ to: 'sector', sector: 'Energy' })).toBeUndefined();
		expect(watchlistAddOf({ to: 'option', symbol: 'AAPL' })).toBeUndefined();
		expect(watchlistAddOf({ to: 'article', url: 'https://example.com' })).toBeUndefined();
	});
});
