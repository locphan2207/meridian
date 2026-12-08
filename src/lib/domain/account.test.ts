/**
 * The account rules, called directly.
 *
 * Same split as the rest of this folder: the judgement is a pure function, so
 * it gets a unit test, and the route tests are free to be about routes.
 */

import { describe, expect, it } from 'vitest';
import {
	activeListOf,
	assertNotLastList,
	assertRoomForList,
	canAddList,
	canDeleteList,
	listPhrase,
	MAX_LIST_NAME,
	FREE_LISTS,
	PLUS_LISTS,
	nextListName,
	normaliseListName,
	applyPrefsPatch,
	chartMeansFromLocal,
	assertPassword,
	DEFAULT_PREFS,
	initialsOf,
	MAX_NAME_LENGTH,
	MAX_REFRESH_SECONDS,
	MAX_WATCHLIST,
	MIN_REFRESH_SECONDS,
	normaliseEmail,
	normaliseName,
	requireName,
	normaliseSymbol,
	normaliseSymbols,
	openingSymbol,
	passwordMeetsRule,
	prefsFromStore,
	reauthDue,
	REAUTH_AFTER_MS,
	seedList,
	sessionWasRemembered
} from './account';
import { DRAWER_TABS } from '$lib/data/api';

const codeOf = (fn: () => unknown): string => {
	try {
		fn();
	} catch (e) {
		return (e as { code?: string }).code ?? 'no-code';
	}
	return 'did-not-throw';
};

describe('normaliseEmail', () => {
	it('folds case and trims', () => {
		expect(normaliseEmail('  Ada@Desk.com ')).toBe('ada@desk.com');
	});

	it('does not strip dots — a.b@ and ab@ are two mailboxes almost everywhere', () => {
		expect(normaliseEmail('a.b@desk.com')).toBe('a.b@desk.com');
	});

	it('accepts the addresses people actually have', () => {
		for (const address of ['ada+trading@desk.com', 'ada_lovelace@sub.desk.co.uk', 'a@b.co']) {
			expect(normaliseEmail(address)).toBe(address);
		}
	});

	it('refuses what is not an address', () => {
		for (const bad of ['', '   ', 'ada', 'ada@', '@desk.com', 'ada@desk', 'a b@desk.com', 42]) {
			expect(() => normaliseEmail(bad)).toThrow();
		}
		expect(codeOf(() => normaliseEmail(`${'a'.repeat(250)}@desk.com`))).toBe('email_invalid');
	});
});

describe('normaliseName', () => {
	it('collapses whitespace, including the newline a paste brings', () => {
		expect(normaliseName('  Ada   Byron\tKing ')).toBe('Ada Byron King');
		expect(normaliseName('Ada\nKing')).toBe('Ada King');
	});

	it('treats none, empty and whitespace-only as no name, never ""', () => {
		expect(normaliseName(undefined)).toBeUndefined();
		expect(normaliseName(null)).toBeUndefined();
		expect(normaliseName('')).toBeUndefined();
		expect(normaliseName(' \t\n ')).toBeUndefined();
	});

	it('refuses over-long and control characters in a name that is given', () => {
		expect(codeOf(() => normaliseName('x'.repeat(MAX_NAME_LENGTH + 1)))).toBe('name_too_long');
		expect(codeOf(() => normaliseName(`Ada${String.fromCharCode(0)}King`))).toBe('name_invalid');
	});
});

describe('requireName', () => {
	it('keeps the rule where a name is still required', () => {
		expect(requireName(' Ada  King ')).toBe('Ada King');
		expect(codeOf(() => requireName('  '))).toBe('name_required');
		expect(codeOf(() => requireName(undefined))).toBe('name_required');
	});
});

describe('the password rule', () => {
	it('is the same rule the form promises', () => {
		expect(passwordMeetsRule('analytical1engine')).toBe(true);
		expect(passwordMeetsRule('ten chars!!')).toBe(true);
		expect(passwordMeetsRule('nine1char')).toBe(false);
		expect(passwordMeetsRule('onlylettersinhere')).toBe(false);
	});

	it('counts non-Latin letters as letters', () => {
		// `[^a-zA-Z]` would call every character here a non-letter and wave a
		// ten-character all-letter password straight through.
		expect(passwordMeetsRule('ααββγγδδεε')).toBe(false);
		expect(passwordMeetsRule('ααββγγδδε1')).toBe(true);
	});

	it('throws with the field a form has to mark', () => {
		expect(codeOf(() => assertPassword('short1'))).toBe('password_weak');
		expect(codeOf(() => assertPassword(''))).toBe('password_required');
		expect(assertPassword('analytical1engine')).toBe('analytical1engine');
	});
});

describe('initialsOf', () => {
	it('takes the first and last word', () => {
		expect(initialsOf('Ada Lovelace')).toBe('AL');
		expect(initialsOf('Ada Byron King')).toBe('AK');
		expect(initialsOf('Prince')).toBe('P');
	});

	it('falls back to the first letter of the address when there is no name', () => {
		expect(initialsOf(undefined, 'ada.lovelace@desk.com')).toBe('A');
		expect(initialsOf('', 'grace@desk.com')).toBe('G');
		expect(initialsOf('   ', 'zed@desk.com')).toBe('Z');
		expect(initialsOf(undefined, '')).toBe('?');
	});

	it('leaves a given name as it was', () => {
		expect(initialsOf('Ada Lovelace', 'zed@desk.com')).toBe('AL');
	});
});

describe('symbols', () => {
	it('normalises and refuses', () => {
		expect(normaliseSymbol(' brk.b ')).toBe('BRK.B');
		for (const bad of ['', 'TOOLONGSY', 'A B', '../secrets', 'NVDA/../AAPL', 42, null]) {
			expect(() => normaliseSymbol(bad)).toThrow();
		}
	});

	it('keeps order, drops later duplicates, and caps', () => {
		expect(normaliseSymbols(['spy', 'AAPL', 'SPY'])).toEqual(['SPY', 'AAPL']);
		expect(normaliseSymbols([])).toEqual([]);
		expect(codeOf(() => normaliseSymbols(new Array(MAX_WATCHLIST + 1).fill('NVDA')))).toBe(
			'watchlist_full'
		);
	});

	it('refuses the whole list when one entry is malformed', () => {
		// Dropping the bad entry and storing the rest would leave the client
		// believing it wrote something it did not.
		expect(() => normaliseSymbols(['NVDA', 'not a ticker', 'AAPL'])).toThrow();
	});
});

describe('applyPrefsPatch', () => {
	const base = () => ({ ...DEFAULT_PREFS });

	it('changes only the keys it carries', () => {
		const next = applyPrefsPatch(base(), { chartRange: '1Y' });
		expect(next.chartRange).toBe('1Y');
		expect(next.drawerTab).toBe(DEFAULT_PREFS.drawerTab);
	});

	it('does not mutate what it was handed', () => {
		const current = base();
		applyPrefsPatch(current, { defaultView: 'map' });
		expect(current.defaultView).toBe('terminal');
	});

	it('clears the pinned symbol with null, and normalises it otherwise', () => {
		const pinned = applyPrefsPatch(base(), { defaultSymbol: ' brk.b ' });
		expect(pinned.defaultSymbol).toBe('BRK.B');
		expect('defaultSymbol' in applyPrefsPatch(pinned, { defaultSymbol: null })).toBe(false);
		expect('defaultSymbol' in applyPrefsPatch(pinned, { defaultSymbol: '' })).toBe(false);
	});

	it('refuses rather than clamping', () => {
		expect(() => applyPrefsPatch(base(), { refreshSeconds: MIN_REFRESH_SECONDS - 1 })).toThrow();
		expect(() => applyPrefsPatch(base(), { refreshSeconds: MAX_REFRESH_SECONDS + 1 })).toThrow();
		expect(() => applyPrefsPatch(base(), { refreshSeconds: 20.5 })).toThrow();
		expect(() => applyPrefsPatch(base(), { showMean20: 'yes' as never })).toThrow();
		expect(() => applyPrefsPatch(base(), { chartRange: '2W' as never })).toThrow();
	});

	it('ignores showGreeks, which left with the chain\'s greeks, so an old tab\'s range still lands', () => {
		const next = applyPrefsPatch(base(), { chartRange: '1Y', showGreeks: false } as never);
		expect(next.chartRange).toBe('1Y');
		expect(next).not.toHaveProperty('showGreeks');
		expect(prefsFromStore({ showGreeks: false }, 1)).not.toHaveProperty('showGreeks');
	});

	it('names the offending field, because a form has to mark one', () => {
		try {
			applyPrefsPatch(base(), { drawerTab: 'greeks' as never });
			expect.unreachable('should have thrown');
		} catch (e) {
			expect((e as { field?: string }).field).toBe('drawerTab');
		}
	});
});

describe('the chart mean toggles', () => {
	it('open as the canvas does: the 20-day on, the 200-day off', () => {
		expect(DEFAULT_PREFS.showMean20).toBe(true);
		expect(DEFAULT_PREFS.showMean200).toBe(false);
	});

	it('a document written before they existed reads as the defaults', () => {
		const prefs = prefsFromStore({ chartRange: '1Y', showGreeks: false }, 1);
		expect(prefs.showMean20).toBe(true);
		expect(prefs.showMean200).toBe(false);
		expect(prefsFromStore({ showMean20: false, showMean200: true }, 1)).toMatchObject({
			showMean20: false,
			showMean200: true
		});
		expect(prefsFromStore({ showMean20: 'no', showMean200: 1 }, 1)).toMatchObject({
			showMean20: true,
			showMean200: false
		});
	});

	it('are written with the range, and a non-boolean is refused by name', () => {
		const next = applyPrefsPatch({ ...DEFAULT_PREFS }, { chartRange: '5Y', showMean200: true, showMean20: false });
		expect(next).toMatchObject({ chartRange: '5Y', showMean200: true, showMean20: false });
		try {
			applyPrefsPatch({ ...DEFAULT_PREFS }, { showMean200: 'on' as never });
			expect.unreachable('should have thrown');
		} catch (e) {
			expect((e as { field?: string }).field).toBe('showMean200');
		}
	});

	it('signed out, read back from localStorage defensively', () => {
		expect(chartMeansFromLocal(JSON.stringify({ showMean20: false, showMean200: true }))).toEqual({
			showMean20: false,
			showMean200: true
		});
		for (const raw of [null, undefined, '', '{', '[]', 'null', '"x"', JSON.stringify({ showMean20: 'yes' })]) {
			expect(chartMeansFromLocal(raw)).toEqual({ showMean20: true, showMean200: false });
		}
	});
});

describe('the drawer tab preference', () => {
	const base = () => ({ ...DEFAULT_PREFS });

	/*
	 * The regression: the drawer drew seven tabs from one list while this
	 * validator checked a second list of six, so leaving a stock on Ownership
	 * made every preferences write a 400 — and the range and greeks riding in
	 * the same PATCH were lost with it.
	 */
	it('accepts ownership, alongside the rest of the same write', () => {
		const next = applyPrefsPatch(base(), { drawerTab: 'ownership', chartRange: '1Y' });
		expect(next.drawerTab).toBe('ownership');
		expect(next.chartRange).toBe('1Y');
	});

	it('accepts every tab the drawer draws', () => {
		for (const tab of DRAWER_TABS) {
			expect(applyPrefsPatch(base(), { drawerTab: tab }).drawerTab).toBe(tab);
		}
	});

	it('still rejects a tab that does not exist', () => {
		expect(codeOf(() => applyPrefsPatch(base(), { drawerTab: 'positions' as never }))).toBe(
			'pref_invalid'
		);
	});

	/*
	 * Sentiment was merged into Signals. A browser still on the bundle from
	 * before that deploy keeps sending it, and rejecting it would fail the whole
	 * write — the range and greeks in the same PATCH with it.
	 */
	it('takes the retired sentiment tab as Signals, alongside the rest of the write', () => {
		const next = applyPrefsPatch(base(), { drawerTab: 'sentiment' as never, chartRange: '1Y' });
		expect(next.drawerTab).toBe('signals');
		expect(next.chartRange).toBe('1Y');
	});

	it('is an alias, not a default: other retired-looking ids still reject', () => {
		for (const tab of ['Sentiment', 'sentiment ', 'positions', '']) {
			expect(codeOf(() => applyPrefsPatch(base(), { drawerTab: tab as never }))).toBe('pref_invalid');
		}
	});

	it('is one list, in the order the tab bar reads', () => {
		expect([...DRAWER_TABS]).toEqual([
			'overview',
			'signals',
			'news',
			'earnings',
			'ownership',
			'chain',
			'notes'
		]);
		expect(DRAWER_TABS[0]).toBe(DEFAULT_PREFS.drawerTab);
	});
});

describe('prefsFromStore', () => {
	it('keeps a stored tab the drawer draws', () => {
		expect(prefsFromStore({ drawerTab: 'ownership' }, 0).drawerTab).toBe('ownership');
	});

	it('opens a stored sentiment tab on Signals, where its content went', () => {
		expect(prefsFromStore({ drawerTab: 'sentiment' }, 0).drawerTab).toBe('signals');
	});

	it('falls back to the default for a value this version no longer has', () => {
		const prefs = prefsFromStore({ drawerTab: 'positions', chartRange: '2W', defaultView: 'x' }, 0);
		expect(prefs.drawerTab).toBe(DEFAULT_PREFS.drawerTab);
		expect(prefs.chartRange).toBe(DEFAULT_PREFS.chartRange);
		expect(prefs.defaultView).toBe(DEFAULT_PREFS.defaultView);
	});

	it('fills an empty document with the defaults', () => {
		expect(prefsFromStore(undefined, 7)).toEqual({ ...DEFAULT_PREFS, updatedAt: 7 });
	});
});

describe('seedList', () => {
	it('keeps a browser list as it is, in its order', () => {
		expect(seedList(['TSLA', 'NVDA', 'BRK.B'])).toEqual(['TSLA', 'NVDA', 'BRK.B']);
	});

	it('is empty for an empty list, or for anything that is not a list', () => {
		expect(seedList([])).toEqual([]);
		expect(seedList(undefined)).toEqual([]);
		expect(seedList('NVDA')).toEqual([]);
		expect(seedList({ 0: 'NVDA' })).toEqual([]);
	});

	it('drops malformed entries rather than refusing the list', () => {
		expect(seedList(['NVDA', 'not a ticker', 42, null, 'TOOLONGX', 'AAPL'])).toEqual([
			'NVDA',
			'AAPL'
		]);
		// Only junk is no list, and the server then seeds from the tape.
		expect(seedList(['$$$', 7])).toEqual([]);
	});

	it('trims and upper-cases, and keeps the first of a repeat', () => {
		expect(seedList([' nvda ', 'AAPL', 'NVDA'])).toEqual(['NVDA', 'AAPL']);
	});

	it('stops at the cap', () => {
		const letters = 'ABCDEFGHIJ';
		const many = [...letters].flatMap((a) => [...letters].map((b) => a + b));
		expect(many.length).toBeGreaterThan(MAX_WATCHLIST);
		const seed = seedList(many);
		expect(seed.length).toBe(MAX_WATCHLIST);
		expect(seed).toEqual(many.slice(0, MAX_WATCHLIST));
	});

	it('counts the cap in kept symbols, not in entries read', () => {
		expect(seedList(['bad entry', 'NVDA', 'AAPL', 'MSFT'], 2)).toEqual(['NVDA', 'AAPL']);
	});
});

describe('openingSymbol', () => {
	it('prefers the pinned symbol over the list', () => {
		expect(openingSymbol({ defaultSymbol: 'MSFT' }, ['AAPL', 'NVDA'])).toBe('MSFT');
	});

	it('pins a symbol the list does not hold', () => {
		expect(openingSymbol({ defaultSymbol: 'BRK.B' }, ['AAPL'])).toBe('BRK.B');
	});

	it('falls back to the top of the list', () => {
		expect(openingSymbol({}, ['AAPL', 'NVDA'])).toBe('AAPL');
	});

	it('has no opinion with nothing pinned and an empty list', () => {
		expect(openingSymbol({}, [])).toBeUndefined();
	});

	it('pins a symbol even when the list is empty', () => {
		expect(openingSymbol({ defaultSymbol: 'TSLA' }, [])).toBe('TSLA');
	});
});

describe('re-authentication', () => {
	const at = Date.UTC(2026, 11, 1, 12);

	it('is not due inside ten minutes, and exactly ten is still inside', () => {
		expect(REAUTH_AFTER_MS).toBe(600_000);
		expect(reauthDue(at, at)).toBe(false);
		expect(reauthDue(at, at + 9 * 60_000)).toBe(false);
		expect(reauthDue(at, at + REAUTH_AFTER_MS)).toBe(false);
	});

	it('is due once the sign-in is more than ten minutes old', () => {
		expect(reauthDue(at, at + REAUTH_AFTER_MS + 1)).toBe(true);
		expect(reauthDue(at, at + 5 * 86_400_000)).toBe(true);
	});

	it('is due for a sign-in time it cannot trust', () => {
		expect(reauthDue(0, at)).toBe(true);
		expect(reauthDue(Number.NaN, at)).toBe(true);
		expect(reauthDue(at + 60_000, at)).toBe(true);
	});
});

describe('sessionWasRemembered', () => {
	const DAY = 86_400_000;
	const at = Date.UTC(2026, 11, 1, 12);

	it('reads a five-day session as remembered and a one-day one as not', () => {
		expect(sessionWasRemembered(at, at + 5 * DAY, DAY)).toBe(true);
		expect(sessionWasRemembered(at, at + DAY, DAY)).toBe(false);
		// Minted a moment after the sign-in it measures from.
		expect(sessionWasRemembered(at, at + DAY + 250, DAY)).toBe(false);
		expect(sessionWasRemembered(at, at + 2 * DAY, DAY)).toBe(true);
	});

	it('takes an unknown expiry as the short kind', () => {
		expect(sessionWasRemembered(at, undefined, DAY)).toBe(false);
	});
});

describe('two watchlists (#317)', () => {
	it('caps a free account at FREE_LISTS, two, by default', () => {
		expect(FREE_LISTS).toBe(2);
		expect(PLUS_LISTS).toBe(10);
		expect(canAddList(0)).toBe(true);
		expect(canAddList(1)).toBe(true);
		expect(canAddList(2)).toBe(false);
		expect(() => assertRoomForList(1)).not.toThrow();
		expect(() => assertRoomForList(2)).toThrow(expect.objectContaining({ code: 'lists_full', field: 'lists' }));
		// Plus's figure.
		expect(canAddList(9, PLUS_LISTS)).toBe(true);
		expect(canAddList(10, PLUS_LISTS)).toBe(false);
	});

	it('never deletes the last list', () => {
		expect(canDeleteList(2)).toBe(true);
		expect(canDeleteList(1)).toBe(false);
		expect(canDeleteList(0)).toBe(false);
		expect(() => assertNotLastList(2)).not.toThrow();
		expect(() => assertNotLastList(1)).toThrow(expect.objectContaining({ code: 'list_last', field: 'id' }));
	});

	it('validates a name: collapsed, not blank, at most 40 characters', () => {
		expect(normaliseListName('  Semis\t  long ')).toBe('Semis long');
		expect(normaliseListName('x'.repeat(MAX_LIST_NAME))).toHaveLength(40);
		// Counted in characters, not UTF-16 units.
		expect(normaliseListName('📈'.repeat(MAX_LIST_NAME))).toBe('📈'.repeat(40));
		expect(() => normaliseListName('x'.repeat(41))).toThrow(
			expect.objectContaining({ code: 'list_name_too_long', field: 'name' })
		);
		for (const blank of ['', '   ', undefined, 4]) {
			expect(() => normaliseListName(blank)).toThrow(
				expect.objectContaining({ code: 'list_name_required', field: 'name' })
			);
		}
		expect(() => normaliseListName('a\u0000b')).toThrow(expect.objectContaining({ code: 'list_name_invalid' }));
	});

	it('names a new list after the ones it has', () => {
		expect(nextListName([{ name: 'Watchlist' }])).toBe('List 2');
		expect(nextListName([{ name: 'list 2' }])).toBe('List 3');
	});

	it('says the first list as the common noun, any other by its name', () => {
		expect(listPhrase('Watchlist')).toBe('watchlist');
		expect(listPhrase('Semis')).toBe('Semis');
	});
});

describe('prefs.activeList (#317)', () => {
	const lists = [{ id: 'watchlist' }, { id: 'a1b2c3' }];

	it('opens the remembered list, and the first for an unknown or absent id', () => {
		expect(activeListOf({ activeList: 'a1b2c3' }, lists)?.id).toBe('a1b2c3');
		expect(activeListOf({ activeList: 'deleted' }, lists)?.id).toBe('watchlist');
		expect(activeListOf({}, lists)?.id).toBe('watchlist');
		expect(activeListOf({ activeList: 'a1b2c3' }, [])).toBeUndefined();
	});

	it('reads a remembered list that is locked as the first open one, and leaves the pref alone', () => {
		const prefs = { activeList: 'locked3' };
		const open = [{ id: 'watchlist' }, { id: 'a1b2c3' }];
		expect(activeListOf(prefs, open)?.id).toBe('watchlist');
		expect(prefs.activeList).toBe('locked3');
	});

	it('is patched by shape, and null forgets it', () => {
		const set = applyPrefsPatch(DEFAULT_PREFS, { activeList: 'a1b2c3' });
		expect(set.activeList).toBe('a1b2c3');
		expect(applyPrefsPatch(set, { activeList: null }).activeList).toBeUndefined();
		expect(applyPrefsPatch(set, { chartRange: '1Y' }).activeList).toBe('a1b2c3');
		for (const bad of ['../x', 'UPPER', 'x'.repeat(41), 7]) {
			expect(() => applyPrefsPatch(DEFAULT_PREFS, { activeList: bad as never })).toThrow(
				expect.objectContaining({ code: 'pref_invalid', field: 'activeList' })
			);
		}
	});

	it('is read back from a stored document only when it is list-shaped', () => {
		expect(prefsFromStore({ activeList: 'a1b2c3' }, 0).activeList).toBe('a1b2c3');
		expect(prefsFromStore({ activeList: '../x' }, 0).activeList).toBeUndefined();
		expect(prefsFromStore({}, 0).activeList).toBeUndefined();
	});
});
