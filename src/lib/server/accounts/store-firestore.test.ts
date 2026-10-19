import { describe, expect, it } from 'vitest';
import { applyPrefsPatch, DEFAULT_PREFS } from '$lib/domain/account';
import { prefsWrite } from './store-firestore';

const REMOVE = Symbol('delete');

describe('prefsWrite', () => {
	it('removes a cleared pin rather than leaving it to the merge', () => {
		const pinned = applyPrefsPatch({ ...DEFAULT_PREFS }, { defaultSymbol: 'NVDA' });
		const unpinned = applyPrefsPatch(pinned, { defaultSymbol: null });

		expect(prefsWrite(unpinned, 1, REMOVE).defaultSymbol).toBe(REMOVE);
	});

	it('writes a pin and every other field as given', () => {
		const pinned = applyPrefsPatch({ ...DEFAULT_PREFS }, { defaultSymbol: 'nvda' });

		expect(prefsWrite(pinned, 7, REMOVE)).toEqual({ ...pinned, defaultSymbol: 'NVDA', updatedAt: 7 });
	});
});
