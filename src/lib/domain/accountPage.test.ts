import { describe, expect, it } from 'vitest';
import {
	atDefaults,
	confirmsEmail,
	defaultsPatch,
	erasedLine,
	isSettingsShortcut,
	memberSince,
	namesCount,
	NEVER_CHANGED_AFTER_MS,
	NEVER_CHANGED_BEFORE_MS,
	notePreview,
	notesCount,
	passwordLine,
	safeReturn,
	accountSections,
	sectionFromHash,
	sessionLine,
	settingsHint,
	signInReturning,
	writtenDay
} from './accountPage';

const LA = 'America/Los_Angeles';

describe('sectionFromHash', () => {
	it('reads each section', () => {
		expect(sectionFromHash('#security')).toBe('security');
		expect(sectionFromHash('#preferences')).toBe('preferences');
		expect(sectionFromHash('#lists')).toBe('lists');
		expect(sectionFromHash('#data')).toBe('data');
	});
	it('falls back to Profile', () => {
		expect(sectionFromHash('')).toBe('profile');
		expect(sectionFromHash('#billing')).toBe('profile');
		expect(sectionFromHash(undefined)).toBe('profile');
		// Plan & billing is a section only while billing is on (#365).
		expect(sectionFromHash('#billing', true)).toBe('billing');
	});
});

describe('confirmsEmail', () => {
	it('matches trimmed and in any case', () => {
		expect(confirmsEmail('  Ada@Desk.com ', 'ada@desk.com')).toBe(true);
	});
	it('refuses another address and a prefix', () => {
		expect(confirmsEmail('ada@desk.co', 'ada@desk.com')).toBe(false);
		expect(confirmsEmail('bob@desk.com', 'ada@desk.com')).toBe(false);
	});
	it('never matches empty', () => {
		expect(confirmsEmail('', '')).toBe(false);
		expect(confirmsEmail('   ', 'ada@desk.com')).toBe(false);
	});
});

describe('memberSince', () => {
	it('is the reader’s calendar day', () => {
		// 2026-11-04 03:00 UTC is still Nov 3 in Los Angeles.
		const at = Date.UTC(2026, 10, 4, 3);
		expect(memberSince(at, LA)).toBe('Nov 3, 2026');
		expect(memberSince(at, 'UTC')).toBe('Nov 4, 2026');
	});
});

describe('sessionLine', () => {
	const DAY = 86_400_000;

	it('says the sign-in on the reader’s clock and the cookie’s own end', () => {
		const authAt = Date.UTC(2026, 10, 29, 5, 14); // Nov 28 9:14 PM PST
		const now = Date.UTC(2026, 10, 30);
		expect(sessionLine(authAt, authAt + 5 * DAY, now, LA)).toEqual({
			signedIn: 'Signed in Nov 28, 9:14 PM PST',
			ends: 'ends Dec 3'
		});
	});
	it('ends a day later for a session that was not kept', () => {
		const authAt = Date.UTC(2026, 10, 29, 5, 14);
		expect(sessionLine(authAt, authAt + DAY, authAt, LA).ends).toBe('ends Nov 29');
	});
	it('leaves the end out when the session’s expiry is not known', () => {
		const authAt = Date.UTC(2026, 10, 29, 5, 14);
		expect(sessionLine(authAt, undefined, authAt, LA)).toEqual({
			signedIn: 'Signed in Nov 28, 9:14 PM PST'
		});
	});
	it('names the year only when it is not this one', () => {
		const authAt = Date.UTC(2026, 11, 30, 12);
		const now = Date.UTC(2026, 11, 31);
		expect(sessionLine(authAt, authAt + 5 * DAY, now, 'UTC')).toEqual({
			signedIn: 'Signed in Dec 30, 12:00 PM UTC',
			ends: 'ends Jan 4, 2027'
		});
	});
	it('midnight is 12 AM', () => {
		const authAt = Date.UTC(2026, 10, 2, 0, 5);
		expect(sessionLine(authAt, undefined, authAt, 'UTC').signedIn).toBe('Signed in Nov 2, 12:05 AM UTC');
	});
});

describe('passwordLine', () => {
	const created = Date.UTC(2026, 9, 1, 15);

	it('says when it was changed, on the reader’s calendar', () => {
		// 2026-11-01 03:00 UTC is still Oct 31 in Los Angeles.
		expect(passwordLine(Date.UTC(2026, 10, 1, 3), created, LA)).toBe('Changed Oct 31, 2026');
		expect(passwordLine(Date.UTC(2026, 10, 1, 3), created, 'UTC')).toBe('Changed Nov 1, 2026');
	});
	it('is never changed at the creation time, and in the window that stamp can trail it', () => {
		expect(passwordLine(created, created, 'UTC')).toBe('Never changed');
		expect(passwordLine(created - 1_500, created, 'UTC')).toBe('Never changed');
		expect(passwordLine(created - NEVER_CHANGED_BEFORE_MS, created, 'UTC')).toBe('Never changed');
		expect(passwordLine(created + NEVER_CHANGED_AFTER_MS, created, 'UTC')).toBe('Never changed');
	});
	it('is changed just past either edge, so a change soon after sign-up says so', () => {
		expect(passwordLine(created + NEVER_CHANGED_AFTER_MS + 1, created, 'UTC')).toBe('Changed Oct 1, 2026');
		expect(passwordLine(created + 30_000, created, 'UTC')).toBe('Changed Oct 1, 2026');
		// Set well before the store's creation: a profile repaired at a later
		// sign-in, whose password is older than its record.
		expect(passwordLine(created - NEVER_CHANGED_BEFORE_MS - 1, created, 'UTC')).toBe('Changed Oct 1, 2026');
	});
	it('is a dash when Identity Platform did not say, never a made-up date', () => {
		expect(passwordLine(undefined, created, 'UTC')).toBe('—');
		expect(passwordLine(Number.NaN, created, 'UTC')).toBe('—');
	});
});

describe('erasedLine', () => {
	it('counts lists and names', () => {
		expect(erasedLine([{ symbols: ['A', 'B'] }, { symbols: ['C'] }])).toBe(
			'2 watchlists, 3 names · your preferences and sign-in'
		);
	});
	it('is singular for one', () => {
		expect(erasedLine([{ symbols: ['A'] }])).toBe('1 watchlist, 1 name · your preferences and sign-in');
	});
	it('says no list when there is none', () => {
		expect(erasedLine([])).toBe('your preferences and sign-in');
	});
});

describe('preferences reset', () => {
	it('returns the four to Meridian’s defaults', () => {
		expect(defaultsPatch()).toEqual({
			defaultView: 'terminal',
			chartRange: '3M',
			showMean20: true,
			showMean200: false
		});
	});
	it('knows when there is nothing to reset', () => {
		expect(atDefaults(defaultsPatch())).toBe(true);
		expect(atDefaults({ ...defaultsPatch(), chartRange: '1Y' })).toBe(false);
		expect(atDefaults({ ...defaultsPatch(), showMean200: true })).toBe(false);
	});
});

describe('safeReturn', () => {
	it('keeps a path on this origin', () => {
		expect(safeReturn('/account#security')).toBe('/account#security');
	});
	it('refuses anything that leaves it', () => {
		expect(safeReturn('//evil.example')).toBeUndefined();
		expect(safeReturn('/\\evil.example')).toBeUndefined();
		expect(safeReturn('https://evil.example')).toBeUndefined();
		expect(safeReturn('javascript:alert(1)')).toBeUndefined();
		expect(safeReturn('/a\nb')).toBeUndefined();
		expect(safeReturn(null)).toBeUndefined();
	});
	it('round-trips through the sign-in URL', () => {
		const url = new URL(signInReturning('/account#data'), 'https://x.test');
		expect(url.pathname).toBe('/signin');
		expect(safeReturn(url.searchParams.get('next'))).toBe('/account#data');
	});
});

describe('⌘ ,', () => {
	const key = (over: Partial<KeyboardEvent>) => ({
		key: ',',
		metaKey: false,
		ctrlKey: false,
		altKey: false,
		shiftKey: false,
		...over
	});
	it('is ⌘ on a Mac and Ctrl elsewhere', () => {
		expect(isSettingsShortcut(key({ metaKey: true }), 'MacIntel')).toBe(true);
		expect(isSettingsShortcut(key({ ctrlKey: true }), 'MacIntel')).toBe(false);
		expect(isSettingsShortcut(key({ ctrlKey: true }), 'Win32')).toBe(true);
		expect(isSettingsShortcut(key({ metaKey: true }), 'Linux x86_64')).toBe(false);
	});
	it('refuses other modifiers and other keys', () => {
		expect(isSettingsShortcut(key({ metaKey: true, shiftKey: true }), 'MacIntel')).toBe(false);
		expect(isSettingsShortcut(key({ metaKey: true, altKey: true }), 'MacIntel')).toBe(false);
		expect(isSettingsShortcut(key({ key: '.', metaKey: true }), 'MacIntel')).toBe(false);
		expect(isSettingsShortcut(key({}), 'MacIntel')).toBe(false);
	});
	it('labels the hint for the platform', () => {
		expect(settingsHint('MacIntel')).toBe('⌘ ,');
		expect(settingsHint('Win32')).toBe('Ctrl ,');
	});
});

describe('namesCount and notesCount', () => {
	it('says an empty list in words', () => {
		expect(namesCount(0)).toBe('No names');
	});
	it('gets the plural right', () => {
		expect(namesCount(1)).toBe('1 name');
		expect(namesCount(6)).toBe('6 names');
		expect(notesCount(1)).toBe('1 note');
		expect(notesCount(3)).toBe('3 notes');
	});
});

describe('notePreview', () => {
	it('is the first line with words, trimmed', () => {
		expect(notePreview('  Margins held  \nsecond line')).toEqual({ line: 'Margins held' });
		expect(notePreview('\n\n  \nAfter blanks\r\nmore')).toEqual({ line: 'After blanks' });
		expect(notePreview('one line')).toEqual({ line: 'one line' });
	});
	it('keeps a counted tag on the first line in the line', () => {
		expect(notePreview('Services beat #bullish\nmore')).toEqual({ line: 'Services beat #bullish' });
	});
	it('names a counted tag from a later line, to draw after the line', () => {
		expect(notePreview('Guidance cut\nwait for it #bearish')).toEqual({ line: 'Guidance cut', tag: 'bearish' });
	});
	it('treats a first-line tag a later one supersedes as plain, and names the later one', () => {
		expect(notePreview('Was #bullish\nnow #neutral')).toEqual({ line: 'Was #bullish', tag: 'neutral' });
	});
	it('has no tag when the note has none', () => {
		expect(notePreview('no tag here\n#bullishness is not one')).toEqual({ line: 'no tag here' });
	});
});

describe('writtenDay', () => {
	const now = Date.UTC(2026, 11, 1, 18);
	it('is the day on the reader\'s calendar', () => {
		// 03:30 UTC on Nov 29 is still Nov 28 in Los Angeles.
		expect(writtenDay(Date.UTC(2026, 10, 29, 3, 30), now, LA)).toBe('Nov 28');
		expect(writtenDay(Date.UTC(2026, 10, 29, 3, 30), now, 'UTC')).toBe('Nov 29');
	});
	it('says the year only when it is not this one', () => {
		expect(writtenDay(Date.UTC(2025, 11, 31, 20), now, LA)).toBe('Dec 31, 2025');
	});
});

describe('accountSections', () => {
	it('draws Plan & billing before Your data only while billing is on (#365)', () => {
		expect(accountSections(false).map((s) => s.id)).toEqual(['profile', 'security', 'preferences', 'lists', 'data']);
		expect(accountSections(true).map((s) => s.id)).toEqual([
			'profile',
			'security',
			'preferences',
			'lists',
			'billing',
			'data'
		]);
	});
});
