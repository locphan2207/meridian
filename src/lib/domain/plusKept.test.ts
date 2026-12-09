import { describe, expect, it } from 'vitest';
import { FREE_LISTS, PLUS_LISTS } from './account';
import { endedOn, keptNoteLabel, listNames, lockedListLock, NEW_LIST_REASON, newListOffer, notesLock } from './plusKept';

const LA = 'America/Los_Angeles';

describe('newListOffer', () => {
	it('is nothing signed out: one list, the browser’s, and no switcher', () => {
		expect(newListOffer(false, 1, FREE_LISTS)).toBeUndefined();
		expect(newListOffer(false, 1, PLUS_LISTS)).toBeUndefined();
	});

	it('makes a list under the plan’s cap', () => {
		expect(newListOffer(true, 1, FREE_LISTS)).toBe('open');
		expect(newListOffer(true, 9, PLUS_LISTS)).toBe('open');
	});

	it('keeps "New list" behind the PLUS chip once Free has two lists', () => {
		expect(newListOffer(true, 2, FREE_LISTS)).toBe('plus');
	});

	it('counts the lists kept behind the lock, as the server does', () => {
		expect(newListOffer(true, 2 + 3, FREE_LISTS)).toBe('plus');
		expect(newListOffer(true, 2 + 8, FREE_LISTS)).toBe('full');
	});

	it('never draws the chip where the cap is ten — on Plus, and while billing is off', () => {
		expect(newListOffer(true, 10, PLUS_LISTS)).toBe('full');
		expect(newListOffer(true, 2, PLUS_LISTS)).toBe('open');
	});
});

describe('the words', () => {
	it('says the canvas’s reason from the caps themselves', () => {
		expect(NEW_LIST_REASON.title).toBe('Free keeps two lists');
		expect(NEW_LIST_REASON.line).toBe('Plus keeps ten, each up to 50 names. Your two lists stay as they are.');
	});

	it('counts names', () => {
		expect(listNames(1)).toBe('1 name');
		expect(listNames(0)).toBe('0 names');
		expect(listNames(12)).toBe('12 names');
	});

	it('names a locked list and its count, never its symbols', () => {
		const lock = lockedListLock('Dividend', 12);
		expect(lock.question).toBe('Dividend is kept');
		expect(lock.line).toContain('12 names');
		expect(lockedListLock('Dividend', 12, 'Dec 09 2026').line).toContain('Plus ended on Dec 09 2026');
	});

	it('offers a notebook to a reader who never had notes', () => {
		expect(notesLock('NVDA', 0).question).toBe('Keep a notebook on NVDA');
	});

	it('says kept notes are kept, singular and plural', () => {
		expect(notesLock('NVDA', 3).question).toBe('Your 3 notes on NVDA are kept');
		expect(notesLock('NVDA', 1).question).toBe('Your note on NVDA is kept');
		expect(notesLock('NVDA', 3).line).toMatch(/^Saved, not deleted\./);
		expect(notesLock('NVDA', 3, 'Dec 9').line).toContain('Plus ended on Dec 9; renew it');
		expect(notesLock('NVDA', 3).line).not.toContain('ended on');
	});

	it('words the end day only when there is one', () => {
		expect(endedOn(undefined)).toBeUndefined();
		expect(endedOn(Date.UTC(2026, 11, 9, 18), LA)).toBe('Dec 09 2026');
	});

	it('dates a kept note and says nothing else of it', () => {
		expect(keptNoteLabel(Date.UTC(2026, 10, 13, 0, 41), LA)).toBe('Note · Nov 12, 2026 · 4:41 PM');
	});

	it('never ships a bracketed placeholder', () => {
		const all = [NEW_LIST_REASON.title, NEW_LIST_REASON.line, ...Object.values(notesLock('A', 2)), ...Object.values(lockedListLock('L', 2))];
		for (const text of all) expect(text).not.toMatch(/\[|\]/);
	});
});
