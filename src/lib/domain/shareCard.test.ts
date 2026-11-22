import { describe, expect, it } from 'vitest';

import type { ApiBar, BarRange } from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { rangeSummary } from './chart';
import { performance } from './quote';
import {
	MATCHED_ROW,
	cardCaption,
	cardFooter,
	cardRange,
	cardStamp,
	matchedRow,
	printedUrl,
	spaceBetween,
	terminalUrl,
	wrapRuns
} from './shareCard';

/** A year of weekday sessions ending on Friday 13 November 2026, rising a cent a session. */
function year(): ApiBar[] {
	const out: ApiBar[] = [];
	const d = new Date(Date.UTC(2025, 10, 10));
	let close = 100;
	while (d <= new Date(Date.UTC(2026, 10, 13))) {
		const wd = d.getUTCDay();
		if (wd !== 0 && wd !== 6) {
			out.push({ date: d.toISOString().slice(0, 10), open: close, high: close, low: close, close, volume: 1 });
			close += 0.25;
		}
		d.setUTCDate(d.getUTCDate() + 1);
	}
	return out;
}

describe('cardRange — the range the card draws', () => {
	it('follows the toolbar where a Performance row measures the same window', () => {
		for (const r of ['1M', '3M', '6M', '1Y'] as const) expect(cardRange(r)).toBe(r);
	});

	it('draws a year on 1D, 5D and 5Y', () => {
		for (const r of ['1D', '5D', '5Y'] as BarRange[]) expect(cardRange(r)).toBe('1Y');
	});
});

describe('matchedRow — the Performance row the card marks', () => {
	it('is the row for the card range, a year on 1D, 5D and 5Y', () => {
		expect(matchedRow('1M')).toBe('1 month');
		expect(matchedRow('3M')).toBe('3 months');
		expect(matchedRow('6M')).toBe('6 months');
		expect(matchedRow('1Y')).toBe('1 year');
		for (const r of ['1D', '5D', '5Y'] as BarRange[]) expect(matchedRow(r)).toBe('1 year');
	});

	it('names rows performance() draws, so the mark always lands on one', () => {
		const rows = performance(undefined).horizons.map((r) => r.k);
		for (const label of Object.values(MATCHED_ROW)) expect(rows).toContain(label);
	});
});

describe('cardCaption — the chart caption', () => {
	it('is the toolbar readout over the same window, from its first session', () => {
		const bars = year();
		const caption = cardCaption('3M', bars)!;
		expect(caption.label).toBe('3 months');
		expect(caption.pct).toBe(rangeSummary({ range: '3M', bars })!.pct);
		expect(caption.since).toBe('Aug 18'); // 64 sessions back: the 63 the row measures, from the close before them
		expect(caption.dir).toBe('up');
	});

	it('gives the year when the window starts in another one', () => {
		expect(cardCaption('1Y', year())!.since).toBe('Nov 26, 2025');
	});

	it('is nothing without bars, and a dash with one', () => {
		expect(cardCaption('1Y', undefined)).toBeUndefined();
		expect(cardCaption('1Y', year().slice(-1))!.pct).toBe('—');
	});
});

describe('cardStamp — the foot', () => {
	const now = Date.parse('2026-11-14T15:00:00Z');

	it('names the close it shows outside the session, as a market date', () => {
		expect(cardStamp({ basis: 'close', closeDate: '2026-11-13', at: now, now, timeZone: 'Asia/Tokyo' })).toBe(
			'At the close, Fri Nov 13 2026'
		);
	});

	it('is the reading time on the reader’s clock in the session', () => {
		const at = Date.parse('2026-11-14T14:32:05Z');
		expect(cardStamp({ basis: 'live', at, now, timeZone: 'America/Los_Angeles', locale: 'en-US' })).toBe(
			'As of 6:32 AM PST'
		);
	});

	it('says nothing it cannot date', () => {
		expect(cardStamp({ now })).toBeUndefined();
		expect(cardStamp({ basis: 'close', closeDate: '13/11/2026', now })).toBeUndefined();
		expect(cardFooter(undefined)).toBe('Nasdaq, Cboe · vs S&P is against SPY');
		expect(cardFooter('At the close, Fri Nov 13 2026')).toBe(
			'At the close, Fri Nov 13 2026 · Nasdaq, Cboe · vs S&P is against SPY'
		);
	});
});

describe('the link', () => {
	it('is the terminal’s address for the name', () => {
		expect(terminalUrl('aapl')).toBe('https://meridianstock.app/terminal/AAPL');
		expect(terminalUrl('BRK.B')).toBe('https://meridianstock.app/terminal/BRK.B');
		expect(printedUrl(terminalUrl('AAPL'))).toBe('meridianstock.app/terminal/AAPL');
	});
});

describe('wrapRuns — setting a sentence in SVG lines', () => {
	// One unit a character, so widths are lengths.
	const measure = (t: string) => t.length;

	it('breaks at spaces, keeping each word’s style and the space before it', () => {
		const lines = wrapRuns(
			[
				{ text: 'AAPL’s signals ', style: 'text' },
				{ text: 'lean bullish', style: 'stance' },
				{ text: ' — trend is bullish', style: 'text' }
			],
			20,
			measure
		);
		expect(lines.map((l) => l.map((p) => p.text).join('|'))).toEqual([
			'AAPL’s| signals| lean',
			'bullish| —| trend| is',
			'bullish'
		]);
		expect(lines[0][2]).toEqual({ text: ' lean', style: 'stance' });
		// A line's first word carries no space, so the line starts at the column's edge.
		expect(lines[1][0]).toEqual({ text: 'bullish', style: 'stance' });
	});

	it('keeps a run that starts mid-word with the word before it', () => {
		const lines = wrapRuns(
			[
				{ text: 'the end (on 10 of 11 checks)', style: 'basis' },
				{ text: '.', style: 'text' }
			],
			10,
			measure
		);
		const last = lines[lines.length - 1];
		expect(last.map((p) => p.text)).toEqual(['checks)', '.']);
	});

	it('never leaves a line empty for a word wider than the measure', () => {
		expect(wrapRuns([{ text: 'supercalifragilistic', style: 0 }], 5, measure)).toEqual([
			[{ text: 'supercalifragilistic', style: 0 }]
		]);
	});

	it('places no word: a line is its runs in order, and its text is the sentence’s', () => {
		const sentence = 'NVDA’s signals tilt bearish — trend, MACD and two more are bearish; RSI, analysts and one more are bullish (on 10 of 11 checks).';
		const lines = wrapRuns(
			[
				{ text: 'NVDA’s signals ', style: 'text' },
				{ text: 'tilt bearish', style: 'stance' },
				{ text: ' — trend, MACD and two more are bearish; RSI, analysts and one more are bullish ', style: 'text' },
				{ text: '(on 10 of 11 checks)', style: 'basis' },
				{ text: '.', style: 'text' }
			],
			60,
			measure
		);
		for (const line of lines) {
			for (const p of line) expect(Object.keys(p).sort()).toEqual(['style', 'text']);
			expect(line[0].text.startsWith(' ')).toBe(false);
			expect(line.map((p) => p.text).join('').length).toBeLessThanOrEqual(60);
		}
		expect(lines.map((l) => l.map((p) => p.text).join('')).join(' ')).toBe(sentence);
	});
});

describe('spaceBetween', () => {
	it('puts the first at the start, the last at the end, the middle between', () => {
		expect(spaceBetween([10, 20, 10], 100)).toEqual([0, 40, 90]);
		expect(spaceBetween([10], 100)).toEqual([0]);
	});
});

// The matched row is read off the same record the Overview tab draws.
describe('the marked row is a Performance row with a value', () => {
	it('finds the year row on a record', () => {
		const view = { symbol: 'AAPL', pending: false, stale: false, company: { returns: { y1: 30.28 } } } as unknown as SymbolView;
		const row = performance(view).horizons.find((r) => r.k === matchedRow('5Y'));
		expect(row?.v).toBe('+30.28%');
	});
});
