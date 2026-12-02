import { describe, expect, it, vi } from 'vitest';
import type { ApiNote } from '$lib/data/api';
import {
	NOTE_LIMIT,
	matchNotes,
	noteDateLabel,
	noteSnippet,
	searchModel,
	type NotesData,
	type RemoteData
} from './search';
import { notesHref } from './notesLink';

// `search.ts` reads live prices from runes state, which Vitest does not compile.
vi.mock('$lib/state/live.svelte', () => ({ live: { get: () => undefined } }));

const remote: RemoteData = { symbols: [], query: '', headlines: [], loading: false, available: false };

let n = 0;
const note = (text: string, writtenAt: number): ApiNote => ({
	id: `n${++n}`,
	text,
	writtenAt,
	about: '2026-11-30'
});
const entry = (symbol: string, ...notes: ApiNote[]) => ({ symbol, notes });
const data = (...entries: NotesData['entries'][number][]): NotesData => ({ entries });
const model = (q: string, d?: NotesData) => searchModel(q, [], remote, [], d);
const group = (q: string, d?: NotesData) => model(q, d).groups.find((g) => g.label === 'Your notes');

describe('matchNotes', () => {
	const d = data(entry('AAPL', note('Margins hold up. #bullish', 3)), entry('TSLA', note('Waiting for the margin call', 2)));

	it('matches a substring of the text, in any letter case', () => {
		expect(matchNotes('MARGIN', d).map((h) => h.symbol)).toEqual(['AAPL', 'TSLA']);
		expect(matchNotes('hold up', d).map((h) => h.symbol)).toEqual(['AAPL']);
	});

	it('needs two characters', () => {
		expect(matchNotes('m', d)).toEqual([]);
		expect(matchNotes(' m ', d)).toEqual([]);
		expect(matchNotes('ma', d)).toHaveLength(2);
	});

	it('matches tags: #bull finds #bullish, and so does bull', () => {
		expect(matchNotes('#bull', d).map((h) => h.symbol)).toEqual(['AAPL']);
		expect(matchNotes('bull', d).map((h) => h.symbol)).toEqual(['AAPL']);
		expect(matchNotes('#bear', d)).toEqual([]);
	});

	it('finds nothing for a query nobody wrote', () => {
		expect(matchNotes('zzz', d)).toEqual([]);
	});

	it('ranks a word-start match first, then newest first', () => {
		const ranked = matchNotes(
			'ar',
			data(
				entry('AAA', note('arrow first', 10)), // word start
				entry('BBB', note('mid-word: quarter', 30)), // newer, but inside a word
				entry('CCC', note('arc second', 20)), // word start
				entry('DDD', note('#bullish ar', 5)) // word start, oldest
			)
		);
		expect(ranked.map((h) => h.symbol)).toEqual(['CCC', 'AAA', 'DDD', 'BBB']);
		expect(ranked.map((h) => h.atWordStart)).toEqual([true, true, true, false]);
	});

	it('treats a match after # or punctuation as a word start', () => {
		expect(matchNotes('bull', data(entry('X', note('#bullish', 1))))[0].atWordStart).toBe(true);
		expect(matchNotes('ull', data(entry('X', note('#bullish', 1))))[0].atWordStart).toBe(false);
	});

	it('returns every matching note of a name, not only its latest', () => {
		const hits = matchNotes('rev', data(entry('NVDA', note('rev up', 1), note('rev down', 2), note('other', 3))));
		expect(hits.map((h) => h.note.text)).toEqual(['rev down', 'rev up']);
	});

	it('lists the newest note of each name for the Try row’s word', () => {
		const hits = matchNotes(
			'Notes',
			data(entry('AAPL', note('old', 1), note('new', 5)), entry('TSLA', note('mid', 3)), entry('EMPTY'))
		);
		expect(hits.map((h) => [h.symbol, h.note.text])).toEqual([
			['AAPL', 'new'],
			['TSLA', 'mid']
		]);
	});
});

describe('the Your notes group', () => {
	const many = data(...Array.from({ length: 8 }, (_, i) => entry(`S${i}`, note(`thesis ${i}`, 100 + i))));

	it('caps at five rows and says how many more', () => {
		const g = group('thesis', many)!;
		expect(g.items).toHaveLength(NOTE_LIMIT + 1);
		expect(g.items.slice(0, NOTE_LIMIT).every((r) => r.kind === 'note')).toBe(true);
		expect(g.items[NOTE_LIMIT]).toMatchObject({ kind: 'more', lead: '3 more in your notes' });
		expect(g.items[NOTE_LIMIT].action).toBeUndefined();
		// newest first
		expect(g.items[0].lead).toBe('S7');
	});

	it('draws no “more” row at five or fewer', () => {
		expect(group('thesis', data(...many.entries.slice(0, 5)))!.items).toHaveLength(5);
	});

	it('a row has the symbol, the marked text, the date and an action to that note', () => {
		const g = group('THESIS', data(entry('NVDA', note('My thesis stands', Date.UTC(2026, 10, 30, 15)))))!;
		const [row] = g.items;
		expect(row.lead).toBe('NVDA');
		expect(row.note).toEqual({ text: 'My thesis stands', highlight: 'THESIS' });
		expect(row.meta).toMatch(/^Nov (29|30)$|^Dec 01$/);
		expect(row.action).toEqual({ to: 'note', symbol: 'NVDA', id: expect.any(String) });
	});

	it('comes after the symbol results', () => {
		const rows = [{ sym: 'THES', name: 'Thesis Corp', sector: 'Tech', cap: 1 }] as never;
		const m = searchModel('thes', [], remote, rows, data(entry('A', note('thesis', 1))));
		expect(m.groups.map((g) => g.label)).toEqual(['Symbols', 'Your notes']);
	});

	it('is absent with no notes data (signed out, index failed or still out)', () => {
		expect(group('thesis', undefined)).toBeUndefined();
		expect(model('', undefined).groups.flatMap((g) => g.items).some((r) => r.key === 't:notes')).toBe(false);
	});

	it('is absent for a query that matches nothing, and for a one-letter query', () => {
		expect(group('zzzz', many)).toBeUndefined();
		expect(group('t', many)).toBeUndefined();
	});

	it('the Try row says what it is and fills the box with its word', () => {
		const try_ = model('', many).groups.find((g) => g.label === 'Try')!.items.at(-1)!;
		expect(try_).toMatchObject({ lead: 'notes', sub: 'Every name you have written about', action: { to: 'query', query: 'notes' } });
	});

	it('the Try row’s word shows the newest note of each name, nothing marked', () => {
		const g = group('notes', many)!;
		expect(g.items.filter((r) => r.kind === 'note')).toHaveLength(NOTE_LIMIT);
		expect(g.items[0].note?.highlight).toBe('');
		expect(g.items[NOTE_LIMIT].lead).toBe('3 more in your notes');
	});

	it('keeps the group’s rows in the flat list the keyboard walks', () => {
		const m = model('thesis', many);
		expect(m.flat.filter((r) => r.kind === 'note')).toHaveLength(NOTE_LIMIT);
	});
});

describe('noteSnippet', () => {
	it('takes the line with the match, and brings a deep match into view', () => {
		expect(noteSnippet('first\nsecond has it', 'has')).toBe('second has it');
		const long = `${'x'.repeat(80)} needle here`;
		expect(noteSnippet(long, 'needle')).toBe(`…${long.slice(long.indexOf('needle') - 24)}`);
		expect(noteSnippet('\nonly line', '')).toBe('only line');
	});
});

describe('noteDateLabel', () => {
	const now = Date.UTC(2026, 11, 1, 12);
	it('is the day on the reader’s clock', () => {
		// 03:00 UTC on Nov 30 is still Nov 29 in Los Angeles.
		const at = Date.UTC(2026, 10, 30, 3);
		expect(noteDateLabel(at, now, 'America/Los_Angeles')).toBe('Nov 29');
		expect(noteDateLabel(at, now, 'UTC')).toBe('Nov 30');
	});
	it('carries the year only when it is not this one', () => {
		expect(noteDateLabel(Date.UTC(2025, 5, 3, 12), now, 'UTC')).toBe('Jun 03 2025');
	});
});

describe('notesHref', () => {
	it('is the Notes tab, with the note when given', () => {
		expect(notesHref('aapl')).toBe('/terminal/AAPL?tab=notes');
		expect(notesHref('BRK.B', 'abc')).toBe('/terminal/BRK.B?tab=notes&note=abc');
	});
});
