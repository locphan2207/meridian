/**
 * What the watchlist accepts, at the function rather than through a route.
 *
 * The interesting half is the refusals. A ticker arrives from a text input, is
 * stored, and comes back out into a URL the app builds — `/api/company/${sym}`
 * — so anything admitted here is admitted into a path segment later.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_WATCHLIST, normaliseSymbol, normaliseSymbolList } from './symbols.ts';

describe('normaliseSymbol', () => {
	it('upper-cases and trims', () => {
		assert.equal(normaliseSymbol(' nvda '), 'NVDA');
		assert.equal(normaliseSymbol('brk.b'), 'BRK.B');
		assert.equal(normaliseSymbol('rds-a'), 'RDS-A');
	});

	it('refuses anything that is not a ticker', () => {
		for (const bad of [
			'',
			'   ',
			'TOOLONGSY',
			'NV DA',
			'NVDA.',
			'BRK.BBB',
			'A.B.C',
			'../secrets',
			'NVDA/../AAPL',
			'<script>',
			'NVDA%20',
			123,
			null,
			undefined,
			['NVDA']
		]) {
			assert.throws(() => normaliseSymbol(bad), `${JSON.stringify(bad)} should be refused`);
		}
	});

	it('names the field it was told about, so a form can mark it', () => {
		assert.throws(
			() => normaliseSymbol('nope!', 'defaultSymbol'),
			(error: any) => {
				assert.equal(error.field, 'defaultSymbol');
				assert.equal(error.status, 422);
				return true;
			}
		);
	});
});

describe('normaliseSymbolList', () => {
	it('keeps order and drops later duplicates', () => {
		assert.deepEqual(normaliseSymbolList(['spy', 'AAPL', 'SPY', 'aapl']), ['SPY', 'AAPL']);
	});

	it('accepts an empty list — someone can remove their last symbol', () => {
		assert.deepEqual(normaliseSymbolList([]), []);
	});

	it('refuses a list that is not a list, or is over the cap', () => {
		assert.throws(() => normaliseSymbolList('NVDA'));
		assert.throws(() => normaliseSymbolList({ 0: 'NVDA' }));
		assert.throws(() => normaliseSymbolList(new Array(MAX_WATCHLIST + 1).fill('NVDA')));
	});

	it('refuses the whole list when one entry is malformed', () => {
		// Dropping the bad entry and storing the rest would leave the client
		// believing it wrote something it did not.
		assert.throws(() => normaliseSymbolList(['NVDA', 'not a ticker', 'AAPL']));
	});
});
