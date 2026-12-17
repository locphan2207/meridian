import { describe, expect, it } from 'vitest';
import { InvalidInput } from './account';
import { easternDate } from './extendedBasis';
import { newNoteBody } from './notesTab';
import {
	NOTE_MAX_CHARS,
	NOTES_PER_SYMBOL,
	assertNoteAbout,
	assertNoteBasis,
	assertNoteText,
	assertRoomForNote,
	insertTag,
	moveSince,
	newestFirst,
	noteFromStore,
	noteIndexRow,
	parseNoteCreate,
	parseNotePatch,
	removeTag,
	sentimentOf,
	sortNoteIndex,
	tagCounts,
	tagSpans,
	withNote,
	withoutNote
} from './notes';
import type { ApiNote } from '$lib/data/api';

/** The field an `InvalidInput` names, or a failure if nothing was thrown. */
function fieldOf(run: () => unknown): string | undefined {
	try {
		run();
	} catch (e) {
		expect(e).toBeInstanceOf(InvalidInput);
		return (e as InvalidInput).field;
	}
	throw new Error('expected InvalidInput');
}

describe('sentimentOf', () => {
	it('reads each of the three tags', () => {
		expect(sentimentOf('Strong quarter #bullish')).toBe('bullish');
		expect(sentimentOf('#neutral until the print')).toBe('neutral');
		expect(sentimentOf('guide cut #bearish')).toBe('bearish');
	});

	it('is none for untagged and empty text', () => {
		expect(sentimentOf('no view yet')).toBeUndefined();
		expect(sentimentOf('')).toBeUndefined();
	});

	it('takes any letter case', () => {
		expect(sentimentOf('#BULLISH')).toBe('bullish');
		expect(sentimentOf('#BeArIsH')).toBe('bearish');
	});

	it('counts the last of two tags', () => {
		expect(sentimentOf('#bullish at first, now #bearish')).toBe('bearish');
		expect(sentimentOf('#bearish then #Neutral')).toBe('neutral');
	});

	it('takes whole words only', () => {
		expect(sentimentOf('#bullishness everywhere')).toBeUndefined();
		expect(sentimentOf('#bullish_case')).toBeUndefined();
		expect(sentimentOf('#bearish2')).toBeUndefined();
		expect(sentimentOf('foo#bullish')).toBeUndefined();
		expect(sentimentOf('bullish')).toBeUndefined();
	});

	it('ends a tag at punctuation', () => {
		expect(sentimentOf('Done. #bearish.')).toBe('bearish');
		expect(sentimentOf('(#neutral)')).toBe('neutral');
		expect(sentimentOf('#bullish,\nmore')).toBe('bullish');
	});

	it('a later non-tag does not supersede a tag', () => {
		expect(sentimentOf('#bearish, not #bullishness')).toBe('bearish');
	});
});

describe('tagCounts', () => {
	it('counts each note by its last tag and leaves untagged notes out', () => {
		const notes = [
			{ text: '#bullish' },
			{ text: '#BULLISH again' },
			{ text: '#bullish then #bearish' },
			{ text: 'no view' },
			{ text: '' }
		];
		expect(tagCounts(notes)).toEqual({ bullish: 2, neutral: 0, bearish: 1 });
	});

	it('is three zeros for no notes', () => {
		expect(tagCounts([])).toEqual({ bullish: 0, neutral: 0, bearish: 0 });
	});
});

describe('insertTag', () => {
	it('appends after a space, leaving the cursor where it was', () => {
		expect(insertTag('Good print', 'bullish', 4)).toEqual({
			text: 'Good print #bullish',
			cursor: 4
		});
	});

	it('adds no space to empty text or text ending in whitespace', () => {
		expect(insertTag('', 'neutral')).toEqual({ text: '#neutral', cursor: 0 });
		expect(insertTag('Line\n', 'bearish')).toEqual({
			text: 'Line\n#bearish',
			cursor: 5
		});
	});

	it('defaults the cursor to the end of the text as it was', () => {
		expect(insertTag('Hold', 'neutral')).toEqual({
			text: 'Hold #neutral',
			cursor: 4
		});
	});

	it('replaces the counted tag in place, shifting a cursor after it', () => {
		expect(insertTag('#neutral because margins', 'bearish', 20)).toEqual({
			text: '#bearish because margins',
			cursor: 20
		});
		// A removal shifts a cursor after it back by what was taken.
		expect(removeTag('a #bearish b', 12).cursor).toBe(3);
	});

	it('keeps a cursor before the replaced tag where it is', () => {
		expect(insertTag('Up big #BULLISH', 'neutral', 2)).toEqual({
			text: 'Up big #neutral',
			cursor: 2
		});
	});

	it('clamps a cursor inside the replaced tag to the new one', () => {
		expect(insertTag('x #bullish', 'neutral', 5)).toEqual({
			text: 'x #neutral',
			cursor: 5
		});
	});

	it('replaces only the counted (last) tag, leaving the superseded one as text', () => {
		expect(insertTag('#bullish then #bearish', 'neutral').text).toBe('#bullish then #neutral');
	});

	it('does not treat a non-tag as a tag to replace', () => {
		expect(insertTag('#bullishness', 'bearish').text).toBe('#bullishness #bearish');
	});
});

describe('removeTag', () => {
	it('takes the tag and the space before it', () => {
		expect(removeTag('Good print #bullish')).toEqual({
			text: 'Good print',
			cursor: 10
		});
	});

	it('takes the space after a leading tag', () => {
		expect(removeTag('#bearish on margins', 12)).toEqual({
			text: 'on margins',
			cursor: 3
		});
	});

	it('removes a tag in the middle without doubling a space', () => {
		expect(removeTag('a #neutral b', 0)).toEqual({ text: 'a b', cursor: 0 });
	});

	it('leaves untagged and empty text alone', () => {
		expect(removeTag('no view')).toEqual({ text: 'no view', cursor: 7 });
		expect(removeTag('')).toEqual({ text: '', cursor: 0 });
	});

	it('removes only the counted tag, so the earlier one counts again', () => {
		const { text } = removeTag('#bullish then #bearish');
		expect(text).toBe('#bullish then');
		expect(sentimentOf(text)).toBe('bullish');
	});
});

describe('tagSpans', () => {
	it('is no spans for empty text', () => {
		expect(tagSpans('')).toEqual([]);
	});

	it('is one plain span for untagged text', () => {
		expect(tagSpans('plain')).toEqual([{ start: 0, end: 5, text: 'plain' }]);
	});

	it('draws the counted tag as a token, keeping its letter case', () => {
		expect(tagSpans('Up #BULLISH now')).toEqual([
			{ start: 0, end: 3, text: 'Up ' },
			{ start: 3, end: 11, text: '#BULLISH', tag: 'bullish' },
			{ start: 11, end: 15, text: ' now' }
		]);
	});

	it('draws a superseded tag as plain text, so what is coloured is what is counted', () => {
		const spans = tagSpans('#bullish then #bearish');
		expect(spans.filter((s) => s.tag)).toEqual([{ start: 14, end: 22, text: '#bearish', tag: 'bearish' }]);
		expect(spans.map((s) => s.text).join('')).toBe('#bullish then #bearish');
	});

	it('a tag alone is one token', () => {
		expect(tagSpans('#neutral')).toEqual([{ start: 0, end: 8, text: '#neutral', tag: 'neutral' }]);
	});
});

describe('moveSince', () => {
	it('measures from the note price to the headline, in percent', () => {
		expect(moveSince({ price: 200 }, 210)).toEqual({ change: 10, pct: 5 });
		expect(moveSince({ price: 200 }, 190)).toEqual({ change: -10, pct: -5 });
	});

	it('an unchanged price is a zero, never a negative zero', () => {
		const move = moveSince({ price: 100 }, 100);
		expect(move).toEqual({ change: 0, pct: 0 });
		expect(Object.is(move?.pct, -0)).toBe(false);
	});

	it('is absent when either price is absent', () => {
		expect(moveSince({}, 210)).toBeUndefined();
		expect(moveSince({ price: 200 }, undefined)).toBeUndefined();
		expect(moveSince({}, undefined)).toBeUndefined();
	});

	it('is absent for a price that cannot be measured from', () => {
		expect(moveSince({ price: 0 }, 10)).toBeUndefined();
		expect(moveSince({ price: 10 }, Number.NaN)).toBeUndefined();
	});
});

describe('assertNoteText', () => {
	it('keeps the text as written', () => {
		expect(assertNoteText('  spaced  ')).toBe('  spaced  ');
	});

	it('refuses empty and blank text', () => {
		expect(fieldOf(() => assertNoteText(''))).toBe('text');
		expect(fieldOf(() => assertNoteText(' \n\t'))).toBe('text');
	});

	it('takes exactly the limit and refuses one more', () => {
		expect(assertNoteText('x'.repeat(NOTE_MAX_CHARS))).toHaveLength(2_000);
		expect(fieldOf(() => assertNoteText('x'.repeat(NOTE_MAX_CHARS + 1)))).toBe('text');
	});

	it('refuses a non-string', () => {
		expect(fieldOf(() => assertNoteText(42))).toBe('text');
	});
});

describe('a note dated by the client is accepted by the server, at any hour', () => {
	// What the editor sends (`newNoteBody`) against what the server holds it to
	// (`parseNoteCreate` with `easternDate`). The UTC date is a day ahead of New
	// York's from 00:00 UTC until its midnight, which a check dating notes with
	// `toISOString()` hit as `note_about_future`.
	const accepted = (instant: string) => {
		const at = new Date(instant);
		return parseNoteCreate(newNoteBody('x', {}, undefined, at.getTime()), easternDate(at)).about;
	};

	it('at 01:00 UTC, the evening before in New York', () => {
		expect(accepted('2026-12-17T01:00:00Z')).toBe('2026-12-16');
		// the UTC date is the one the server refuses
		expect(fieldOf(() => assertNoteAbout('2026-12-17', easternDate(new Date('2026-12-17T01:00:00Z'))))).toBe('about');
	});

	it('at 08:00 in Tokyo, which is the evening before in New York', () => {
		expect(accepted('2026-12-16T23:00:00Z')).toBe('2026-12-16');
	});

	it('across the lag: 04:59 UTC in winter and 03:59 UTC in summer are still yesterday', () => {
		expect(accepted('2026-12-17T04:59:00Z')).toBe('2026-12-16');
		expect(accepted('2026-12-17T05:00:00Z')).toBe('2026-12-17');
		expect(accepted('2026-07-17T03:59:00Z')).toBe('2026-07-16');
		expect(accepted('2026-07-17T04:00:00Z')).toBe('2026-07-17');
	});
});

describe('assertNoteAbout', () => {
	const TODAY = '2026-12-01';

	it('takes today and a past date', () => {
		expect(assertNoteAbout('2026-12-01', TODAY)).toBe('2026-12-01');
		expect(assertNoteAbout('2026-11-19', TODAY)).toBe('2026-11-19');
	});

	it('refuses a future date', () => {
		expect(fieldOf(() => assertNoteAbout('2026-12-02', TODAY))).toBe('about');
	});

	it('refuses a date not on the calendar', () => {
		expect(fieldOf(() => assertNoteAbout('2026-02-30', TODAY))).toBe('about');
		expect(fieldOf(() => assertNoteAbout('2026-13-01', TODAY))).toBe('about');
	});

	it('refuses anything not YYYY-MM-DD', () => {
		expect(fieldOf(() => assertNoteAbout('2026-1-5', TODAY))).toBe('about');
		expect(fieldOf(() => assertNoteAbout('11/19/2026', TODAY))).toBe('about');
		expect(fieldOf(() => assertNoteAbout(undefined, TODAY))).toBe('about');
	});

	it('takes a leap day only in a leap year', () => {
		expect(assertNoteAbout('2024-02-29', TODAY)).toBe('2024-02-29');
		expect(fieldOf(() => assertNoteAbout('2025-02-29', TODAY))).toBe('about');
	});
});

describe('assertNoteBasis', () => {
	it('takes the four', () => {
		for (const basis of ['live', 'close', 'pre', 'post']) expect(assertNoteBasis(basis)).toBe(basis);
	});

	it('refuses anything else, including another case', () => {
		expect(fieldOf(() => assertNoteBasis('Close'))).toBe('basis');
		expect(fieldOf(() => assertNoteBasis('extended'))).toBe('basis');
	});
});

describe('assertRoomForNote', () => {
	it(`allows up to ${NOTES_PER_SYMBOL} notes a name`, () => {
		expect(() => assertRoomForNote(NOTES_PER_SYMBOL - 1)).not.toThrow();
		expect(fieldOf(() => assertRoomForNote(NOTES_PER_SYMBOL))).toBe('notes');
	});
});

describe('parseNoteCreate', () => {
	const TODAY = '2026-12-01';

	it('takes a full body', () => {
		expect(
			parseNoteCreate(
				{
					text: 'Strong #bullish',
					about: '2026-11-28',
					price: 355.58,
					basis: 'close',
					meridian: 'lean bullish'
				},
				TODAY
			)
		).toEqual({
			text: 'Strong #bullish',
			about: '2026-11-28',
			price: 355.58,
			basis: 'close',
			meridian: 'lean bullish'
		});
	});

	it('leaves absent optionals absent', () => {
		const note = parseNoteCreate({ text: 'x', about: TODAY }, TODAY);
		expect(note).toEqual({ text: 'x', about: TODAY });
		expect('price' in note).toBe(false);
	});

	it('names the field it refuses', () => {
		expect(fieldOf(() => parseNoteCreate({ text: '', about: TODAY }, TODAY))).toBe('text');
		expect(fieldOf(() => parseNoteCreate({ text: 'x', about: '2027-01-01' }, TODAY))).toBe('about');
		expect(fieldOf(() => parseNoteCreate({ text: 'x', about: TODAY, price: 0 }, TODAY))).toBe('price');
		expect(fieldOf(() => parseNoteCreate({ text: 'x', about: TODAY, price: null }, TODAY))).toBe('price');
		expect(fieldOf(() => parseNoteCreate({ text: 'x', about: TODAY, price: 1, basis: 'pm' }, TODAY))).toBe('basis');
		expect(fieldOf(() => parseNoteCreate({ text: 'x', about: TODAY, meridian: '' }, TODAY))).toBe('meridian');
	});

	it('refuses a basis with no price to describe', () => {
		expect(fieldOf(() => parseNoteCreate({ text: 'x', about: TODAY, basis: 'live' }, TODAY))).toBe('basis');
	});

	it('refuses a field a note does not have, and the server-set ones', () => {
		expect(fieldOf(() => parseNoteCreate({ text: 'x', about: TODAY, sentiment: 'bullish' }, TODAY))).toBe('sentiment');
		expect(fieldOf(() => parseNoteCreate({ text: 'x', about: TODAY, writtenAt: 1 }, TODAY))).toBe('writtenAt');
	});

	it('refuses a body that is not an object', () => {
		expect(fieldOf(() => parseNoteCreate(null, TODAY))).toBe('body');
		expect(fieldOf(() => parseNoteCreate(['x'], TODAY))).toBe('body');
	});
});

describe('parseNotePatch', () => {
	it('takes the text alone', () => {
		expect(parseNotePatch({ text: 'now #bearish' })).toEqual({
			text: 'now #bearish'
		});
	});

	it('refuses any other field, naming it', () => {
		expect(fieldOf(() => parseNotePatch({ text: 'x', price: 1 }))).toBe('price');
		expect(fieldOf(() => parseNotePatch({ about: '2026-11-01' }))).toBe('about');
	});

	it('refuses empty text', () => {
		expect(fieldOf(() => parseNotePatch({ text: '   ' }))).toBe('text');
		expect(fieldOf(() => parseNotePatch({}))).toBe('text');
	});
});

describe('one name’s notes, as stored', () => {
	const note = (id: string, writtenAt: number): ApiNote => ({ id, text: id, writtenAt, about: '2026-11-28' });

	it('orders newest first by writtenAt, without touching the input', () => {
		const input = [note('a', 1), note('c', 3), note('b', 2)];
		expect(newestFirst(input).map((n) => n.id)).toEqual(['c', 'b', 'a']);
		expect(input.map((n) => n.id)).toEqual(['a', 'c', 'b']);
	});

	it('adds a new note in order, and refuses a 101st or a repeated id', () => {
		expect(withNote([note('a', 1), note('c', 3)], note('b', 2), 'new')?.map((n) => n.id)).toEqual(['c', 'b', 'a']);
		const full = Array.from({ length: NOTES_PER_SYMBOL }, (_, i) => note(`n${i}`, i));
		expect(fieldOf(() => withNote(full, note('x', 999), 'new'))).toBe('notes');
		expect(() => withNote([note('a', 1)], note('a', 2), 'new')).toThrow();
	});

	it('replaces an existing note in place, and answers null for one that is gone', () => {
		const edited = { ...note('a', 1), text: 'new', editedAt: 9 };
		expect(withNote([note('b', 2), note('a', 1)], edited, 'existing')).toEqual([note('b', 2), edited]);
		expect(withNote([note('b', 2)], edited, 'existing')).toBeNull();
	});

	it('removes by id, answers null for an unknown id, and empties', () => {
		expect(withoutNote([note('a', 1), note('b', 2)], 'a')).toEqual([note('b', 2)]);
		expect(withoutNote([note('a', 1)], 'z')).toBeNull();
		expect(withoutNote([note('a', 1)], 'a')).toEqual([]);
	});

	it('makes an index row from the newest note, and none for no notes', () => {
		expect(noteIndexRow('AAPL', [note('a', 1), note('b', 2)])).toEqual({ symbol: 'AAPL', count: 2, latest: note('b', 2) });
		expect(noteIndexRow('AAPL', [])).toBeUndefined();
		const rows = [
			{ symbol: 'MSFT', count: 1, latest: note('m', 1) },
			{ symbol: 'AAPL', count: 1, latest: note('a', 5) }
		];
		expect(sortNoteIndex(rows).map((r) => r.symbol)).toEqual(['AAPL', 'MSFT']);
	});

	it('reads a stored note back, leaving absent fields absent and refusing what is not a note', () => {
		const stored = { id: 'a', text: 't', writtenAt: 1, about: '2026-11-28', price: 10, basis: 'close', meridian: 'lean bullish', editedAt: 2 };
		expect(noteFromStore(stored)).toEqual(stored);
		expect(noteFromStore({ id: 'a', text: 't', writtenAt: 1, about: '2026-11-28', price: null, basis: null })).toEqual({
			id: 'a',
			text: 't',
			writtenAt: 1,
			about: '2026-11-28'
		});
		expect(noteFromStore({ ...stored, basis: 'later' })?.basis).toBeUndefined();
		expect(noteFromStore({ ...stored, writtenAt: '1' })).toBeUndefined();
		expect(noteFromStore({ ...stored, about: 'Nov 28' })).toBeUndefined();
		expect(noteFromStore(null)).toBeUndefined();
	});
});
