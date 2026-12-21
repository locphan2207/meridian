import { describe, expect, it } from 'vitest';
import { restoreSymbolAt, WATCHLIST_UNDO_MS } from './watchlistUndo';

describe('restoreSymbolAt', () => {
	it('restores a removed symbol at its previous middle index', () => {
		const original = ['NVDA', 'MSFT', 'TSLA'];
		const next = restoreSymbolAt(original, 'AAPL', 1);
		expect(next).toEqual(['NVDA', 'AAPL', 'MSFT', 'TSLA']);
		expect(original).toEqual(['NVDA', 'MSFT', 'TSLA']);
	});

	it('restores at index 0 and at the end of the list', () => {
		expect(restoreSymbolAt(['AAPL', 'MSFT'], 'NVDA', 0)).toEqual(['NVDA', 'AAPL', 'MSFT']);
		expect(restoreSymbolAt(['NVDA', 'AAPL'], 'MSFT', 2)).toEqual(['NVDA', 'AAPL', 'MSFT']);
	});

	it('restores into an empty list', () => {
		expect(restoreSymbolAt([], 'NVDA', 0)).toEqual(['NVDA']);
	});

	it('clamps out-of-range and non-finite indices safely', () => {
		expect(restoreSymbolAt(['NVDA'], 'SPY', 7)).toEqual(['NVDA', 'SPY']);
		expect(restoreSymbolAt(['NVDA', 'AAPL'], 'MSFT', -3)).toEqual(['MSFT', 'NVDA', 'AAPL']);
		expect(restoreSymbolAt(['NVDA', 'AAPL'], 'MSFT', Number.NaN)).toEqual(['NVDA', 'AAPL', 'MSFT']);
		expect(restoreSymbolAt(['NVDA', 'AAPL'], 'MSFT', Number.POSITIVE_INFINITY)).toEqual([
			'NVDA',
			'AAPL',
			'MSFT'
		]);
	});

	it('does not duplicate a symbol that is already present', () => {
		const original = ['NVDA', 'AAPL', 'MSFT'];
		const next = restoreSymbolAt(original, 'AAPL', 0);
		expect(next).toEqual(['NVDA', 'AAPL', 'MSFT']);
		expect(next).not.toBe(original);
	});

	it('normalises whitespace and case and rejects malformed tickers', () => {
		expect(restoreSymbolAt(['NVDA'], ' brk.b ', 0)).toEqual(['BRK.B', 'NVDA']);
		expect(restoreSymbolAt(['NVDA'], 'BAD SYMBOL!', 0)).toEqual(['NVDA']);
		expect(restoreSymbolAt(['NVDA'], '', 0)).toEqual(['NVDA']);
	});

	it('refuses to exceed the list cap', () => {
		expect(restoreSymbolAt(['NVDA', 'AAPL'], 'MSFT', 1, 2)).toEqual(['NVDA', 'AAPL']);
	});

	it('uses a 5-second undo window', () => {
		expect(WATCHLIST_UNDO_MS).toBe(5000);
	});
});
