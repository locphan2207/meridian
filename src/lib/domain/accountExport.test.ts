import { describe, expect, it } from 'vitest';
import {
	doneLine,
	exportFileName,
	fileDate,
	listCsv,
	listCsvName,
	noteCount
} from './accountExport';

const list = (id: string, symbols: string[]) => ({ id, name: id, symbols, updatedAt: 0 });
const note = (j: number) => ({ id: `n${j}`, text: '', writtenAt: 0, about: '2026-11-29' });
const notes = (...counts: number[]) =>
	counts.map((n, i) => ({ symbol: `S${i}`, notes: Array.from({ length: n }, (_, j) => note(j)) }));

describe('the file names', () => {
	it('dates the JSON', () => {
		expect(exportFileName('2026-11-29')).toBe('meridian-account-2026-11-29.json');
	});

	it('dates an instant on the given zone’s calendar', () => {
		// 03:30 UTC on 30 November is still the 29th in New York and Los Angeles.
		const at = Date.UTC(2026, 10, 30, 3, 30);
		expect(fileDate(at, 'America/New_York')).toBe('2026-11-29');
		expect(fileDate(at, 'America/Los_Angeles')).toBe('2026-11-29');
		expect(fileDate(at, 'Asia/Tokyo')).toBe('2026-11-30');
	});

	it('names a list’s CSV by its id, made safe for a file name', () => {
		expect(listCsvName({ id: 'watchlist' }, '2026-11-29')).toBe('meridian-watchlist-2026-11-29.csv');
		expect(listCsvName({ id: '../Long Ideas!' }, '2026-11-29')).toBe(
			'meridian-long-ideas-2026-11-29.csv'
		);
		expect(listCsvName({ id: '///' }, '2026-11-29')).toBe('meridian-list-2026-11-29.csv');
	});
});

describe('a list as CSV', () => {
	it('is a header, then a symbol a line, in the list’s order', () => {
		expect(listCsv({ symbols: ['NVDA', 'AAPL', 'BRK.B'] })).toBe('symbol\r\nNVDA\r\nAAPL\r\nBRK.B\r\n');
	});

	it('is the header alone for an empty list', () => {
		expect(listCsv({ symbols: [] })).toBe('symbol\r\n');
	});

	it('quotes a field that would break a row', () => {
		expect(listCsv({ symbols: ['A,B', 'C"D'] })).toBe('symbol\r\n"A,B"\r\n"C""D"\r\n');
	});
});

describe('the done line', () => {
	const file = 'meridian-account-2026-11-29.json';

	it('reads as the design’s example', () => {
		expect(doneLine(file, { lists: [list('a', []), list('b', [])], notes: notes(3, 4) })).toBe(
			'meridian-account-2026-11-29.json · your profile, preferences, 2 lists and 7 notes'
		);
	});

	it('says one in the singular', () => {
		expect(doneLine(file, { lists: [list('a', [])], notes: notes(1) })).toBe(
			`${file} · your profile, preferences, 1 list and 1 note`
		);
	});

	it('leaves the notes out when there are none', () => {
		expect(doneLine(file, { lists: [list('a', ['AAPL'])], notes: [] })).toBe(
			`${file} · your profile, preferences and 1 list`
		);
		expect(doneLine(file, { lists: [list('a', [])], notes: notes(0) })).toBe(
			`${file} · your profile, preferences and 1 list`
		);
	});

	it('leaves the lists out when there are none', () => {
		expect(doneLine(file, { lists: [], notes: [] })).toBe(`${file} · your profile and preferences`);
		expect(doneLine(file, { lists: [], notes: notes(2) })).toBe(
			`${file} · your profile, preferences and 2 notes`
		);
	});

	it('counts notes across every name', () => {
		expect(noteCount({ notes: notes(2, 0, 5) })).toBe(7);
	});
});
