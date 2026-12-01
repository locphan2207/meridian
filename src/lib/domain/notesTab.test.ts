import { describe, expect, it } from 'vitest';
import { editedLabel, newNoteBody, noteContext, noteStance, sentimentSubtitle, tabCount, writtenLabel } from './notesTab';

const LA = 'America/Los_Angeles';

describe('noteStance', () => {
	it('keeps the stance without its verb', () => {
		expect(noteStance('lean bullish', false)).toBe('lean bullish');
		expect(noteStance('are evenly split', false)).toBe('evenly split');
		expect(noteStance('are strongly bearish', false)).toBe('strongly bearish');
		expect(noteStance('are neutral', false)).toBe('neutral');
	});
	it('is absent while the read is pending, and for a read that is not readable', () => {
		expect(noteStance('lean bullish', true)).toBeUndefined();
		expect(noteStance('not yet readable', false)).toBeUndefined();
		expect(noteStance(undefined, false)).toBeUndefined();
	});
});

describe('noteContext', () => {
	it('names a close and its session', () => {
		expect(noteContext({ price: 355.58, basis: 'close', closeDate: '2026-11-28' }, 'lean bullish')).toEqual({
			saves: 'Saves with 355.58 · Nov 28 close',
			meridian: 'Meridian now: lean bullish'
		});
	});
	it('takes no word for a live price, and a bare "close" without its date', () => {
		expect(noteContext({ price: 1234.5, basis: 'live' }, undefined)).toEqual({ saves: 'Saves with 1,234.50' });
		expect(noteContext({ price: 10, basis: 'close' }, undefined).saves).toBe('Saves with 10.00 close');
	});
	it('says "no price" when the header has none, and leaves an absent stance out', () => {
		expect(noteContext({}, undefined)).toEqual({ saves: 'Saves with no price' });
		expect(noteContext({ price: 0, basis: 'live' }, 'tilt bearish')).toEqual({
			saves: 'Saves with no price',
			meridian: 'Meridian now: tilt bearish'
		});
	});
});

describe('newNoteBody', () => {
	// 02:00 UTC on 29 November is still the 28th in New York.
	const now = Date.UTC(2026, 10, 29, 2, 0);

	it('is about New York’s today, with the price, basis and stance', () => {
		expect(newNoteBody('Holding. #bullish', { price: 355.58, basis: 'close', closeDate: '2026-11-28' }, 'lean bullish', now)).toEqual({
			text: 'Holding. #bullish',
			about: '2026-11-28',
			price: 355.58,
			basis: 'close',
			meridian: 'lean bullish'
		});
	});
	it('sends nothing it does not have — no basis without a price', () => {
		expect(newNoteBody('x', { basis: 'live' }, undefined, now)).toEqual({ text: 'x', about: '2026-11-28' });
		expect(newNoteBody('x', { price: Number.NaN, basis: 'live' }, undefined, now)).toEqual({ text: 'x', about: '2026-11-28' });
	});
});

describe('writtenLabel and editedLabel', () => {
	it('words the instant on the reader’s clock', () => {
		const at = Date.UTC(2026, 10, 13, 0, 41); // 16:41 on the 12th in Los Angeles
		expect(writtenLabel(at, LA)).toBe('Nov 12, 2026 · 4:41 PM');
		expect(writtenLabel(Date.UTC(2026, 10, 12, 8, 5), LA)).toBe('Nov 12, 2026 · 12:05 AM');
		expect(writtenLabel(Date.UTC(2026, 10, 12, 20, 0), LA)).toBe('Nov 12, 2026 · 12:00 PM');
	});
	it('says the edit’s day, and nothing for a note never edited', () => {
		expect(editedLabel(Date.UTC(2026, 10, 30, 18, 0), LA)).toBe('edited Nov 30');
		expect(editedLabel(undefined, LA)).toBeUndefined();
	});
});

describe('sentimentSubtitle and tabCount', () => {
	it('counts notes in words', () => {
		expect(sentimentSubtitle('AAPL', 3)).toBe('on AAPL · 3 notes');
		expect(sentimentSubtitle('AAPL', 1)).toBe('on AAPL · 1 note');
		expect(sentimentSubtitle('AAPL', 0)).toBe('on AAPL · 0 notes');
	});
	it('draws a count only when one is known and above zero', () => {
		expect(tabCount(3)).toBe(3);
		expect(tabCount(0)).toBeUndefined();
		expect(tabCount(undefined)).toBeUndefined();
	});
});
