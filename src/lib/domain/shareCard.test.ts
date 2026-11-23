import { describe, expect, it } from 'vitest';

import type { ApiBar, BarRange } from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { rangeSummary, withLatest } from './chart';
import { performance, quoteView } from './quote';
import {
	CARD_ROWS,
	CARD_TYPE,
	CARD_TYPE_MIN,
	MATCHED_ROW,
	cardCaption,
	cardDay,
	cardDayTickStep,
	cardRange,
	cardRows,
	cardStamp,
	cardTickDecimals,
	cardTickStep,
	cardTicks,
	identityLine,
	matchedRow,
	moveLine,
	printedUrl,
	stanceAt,
	stanceLine,
	terminalUrl,
	wrapRuns,
	type CardRange
} from './shareCard';
import { trailingReturn } from './stats';
import type { Check } from './checks';
import { read as readOf, type ReadPart } from './theRead';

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
		for (const r of ['1D', '1M', '3M', '6M', '1Y'] as const) expect(cardRange(r)).toBe(r);
	});

	it('draws a year on 5D and 5Y, which have no row', () => {
		for (const r of ['5D', '5Y'] as BarRange[]) expect(cardRange(r)).toBe('1Y');
	});
});

describe('matchedRow — the Performance row the card marks', () => {
	it('is the row for the card range, a year on 5D and 5Y', () => {
		expect(matchedRow('1D')).toBe('Today');
		expect(matchedRow('1M')).toBe('1 month');
		expect(matchedRow('3M')).toBe('3 months');
		expect(matchedRow('6M')).toBe('6 months');
		expect(matchedRow('1Y')).toBe('1 year');
		for (const r of ['5D', '5Y'] as BarRange[]) expect(matchedRow(r)).toBe('1 year');
	});

	it('names rows performance() draws, so the mark always lands on one', () => {
		const rows = performance(undefined).horizons.map((r) => r.k);
		for (const label of Object.values(MATCHED_ROW)) expect(rows).toContain(label);
	});
});

describe('cardCaption — the chart caption', () => {
	it('is the range and the toolbar readout over the same window', () => {
		const bars = year();
		const caption = cardCaption('3M', bars)!;
		expect(caption).toEqual({ label: '3 months', pct: rangeSummary({ range: '3M', bars })!.pct, dir: 'up' });
		expect(Object.keys(caption)).not.toContain('since');
	});

	it('is nothing without bars, and a dash with one', () => {
		expect(cardCaption('1Y', undefined)).toBeUndefined();
		expect(cardCaption('1Y', year().slice(-1))!.pct).toBe('—');
	});
});

/*
 * #291's acceptance: the marked row's figure is the caption's change. The
 * row is the server's `trailingReturn` over the record's closes (21, 63, 126,
 * 252 sessions, `server/market.ts`); the caption is the toolbar's readout
 * over the card range's bars. Same closes, same window, same figure.
 */
describe('the marked row equals the caption on every card range', () => {
	const SESSIONS: Record<Exclude<CardRange, '1D'>, number> = { '1M': 21, '3M': 63, '6M': 126, '1Y': 252 };
	const KEY: Record<Exclude<CardRange, '1D'>, 'm1' | 'm3' | 'm6' | 'y1'> = { '1M': 'm1', '3M': 'm3', '6M': 'm6', '1Y': 'y1' };

	for (const range of ['1M', '3M', '6M', '1Y'] as const) {
		it(range, () => {
			// A walk, so no two windows share a return by accident.
			const bars = year().map((b, i) => ({ ...b, close: 100 + 20 * Math.sin(i / 17) + i * 0.1 }));
			const closes = bars.map((b) => b.close);
			const view = {
				symbol: 'AAPL',
				pending: false,
				stale: false,
				company: { returns: { [KEY[range]]: trailingReturn(closes, SESSIONS[range]) } }
			} as unknown as SymbolView;
			const row = cardRows(performance(view).horizons).find((r) => r.k === matchedRow(range))!;
			expect(row.v).not.toBe('—');
			expect(row.v).toBe(cardCaption(range, bars)!.pct);
		});
	}
});

/*
 * The same acceptance on 1D: the caption over "Today" is the "Today" row's
 * figure and the header's day move, all three the snapshot's price over the
 * previous close.
 */
describe('1D — the caption is the Today row and the header move', () => {
	/** An ISO instant for an Eastern wall-clock time in November (EST, UTC−5). */
	const et = (date: string, hm: string) => new Date(`${date}T${hm}:00-05:00`).toISOString();
	const bar = (date: string, close: number, extra: Partial<ApiBar> = {}): ApiBar => ({
		date,
		open: close,
		high: close,
		low: close,
		close,
		...extra
	});
	/** Friday's close 271.49, Monday's official close 274.61. */
	const daily = [bar('2026-11-19', 268.5), bar('2026-11-20', 271.49), bar('2026-11-23', 274.61)];
	/** Monday's session as the `1D` read answers it: five-minute bars, the last at 15:55 on the feed's 15:59 minute. */
	const session = [
		bar(et('2026-11-23', '09:30'), 270.1),
		bar(et('2026-11-23', '12:00'), 273.2),
		bar(et('2026-11-23', '15:55'), 274.585)
	];
	const viewOf = (px: number, prevClose: number, basis: 'live' | 'close') =>
		({
			symbol: 'AAPL',
			pending: false,
			stale: false,
			px,
			prevClose,
			pct: ((px - prevClose) / prevClose) * 100,
			change: px - prevClose,
			basis
		}) as unknown as SymbolView;
	const today = (view: SymbolView) => cardRows(performance(view).horizons).find((r) => r.k === matchedRow('1D'))!;

	it('at the close: the line ends on the official close, so all three agree exactly', () => {
		const view = viewOf(274.61, 271.49, 'close');
		const day = cardDay(session, daily, true);
		expect(day.prevClose).toBe(271.49);
		expect(day.bars.at(-1)!.close).toBe(274.61);
		const caption = cardCaption('1D', day.bars, day.prevClose)!;
		expect(caption.label).toBe('Today');
		expect(caption.pct).toBe('+1.15%');
		expect(today(view).v).toBe(caption.pct);
		expect(quoteView(view).changePct).toBe(caption.pct);
	});

	it('at the close, the feed’s last minute alone would not be the header’s figure', () => {
		// 274.585 from 271.49 is +1.14%: the reason the official close ends the line.
		expect(cardCaption('1D', session, 271.49)!.pct).toBe('+1.14%');
	});

	it('in the session: the live fold ends the line on the header’s price', () => {
		const morning = session.slice(0, 2);
		const view = viewOf(273.95, 271.49, 'live');
		const folded = withLatest(morning, { px: 273.95, at: Date.parse(et('2026-11-23', '12:03')) }, '1D', true);
		const day = cardDay(folded, daily.slice(0, 2), false);
		expect(day.bars.at(-1)!.close).toBe(273.95);
		const caption = cardCaption('1D', day.bars, day.prevClose)!;
		expect(caption.pct).toBe('+0.91%');
		expect(today(view).v).toBe(caption.pct);
		expect(quoteView(view).changePct).toBe(caption.pct);
	});

	it('in the session, the daily bars’ partial today does not end the line', () => {
		const day = cardDay(session.slice(0, 2), daily, false);
		expect(day.bars.at(-1)!.close).toBe(273.2);
	});

	it('draws the regular session only, never the extended hours', () => {
		const post = bar(et('2026-11-23', '16:30'), 280, { session: 'post' });
		const pre = bar(et('2026-11-23', '08:00'), 260, { session: 'pre' });
		const day = cardDay([pre, ...session, post], daily, true);
		expect(day.bars.map((b) => b.session)).toEqual([undefined, undefined, undefined]);
		expect(day.bars).toHaveLength(3);
	});

	it('over a weekend, draws the last session from the close before it', () => {
		// Read on Sunday: the 1D read is still Friday's session.
		const friday = [bar(et('2026-11-20', '09:30'), 269), bar(et('2026-11-20', '15:55'), 271.4)];
		const day = cardDay(friday, daily.slice(0, 2), true);
		expect(day.prevClose).toBe(268.5);
		expect(day.bars.at(-1)!.close).toBe(271.49);
	});

	it('without the daily bars, keeps the feed’s line and has no previous close', () => {
		const day = cardDay(session, undefined, true);
		expect(day.prevClose).toBeUndefined();
		expect(day.bars.at(-1)!.close).toBe(274.585);
		expect(cardDay(undefined, daily, true)).toEqual({ bars: [], prevClose: undefined });
	});
});

describe('the type floor', () => {
	it('is 28px, and every size on the ramp is at or over it', () => {
		expect(CARD_TYPE_MIN).toBe(28);
		for (const px of Object.values(CARD_TYPE)) expect(px).toBeGreaterThanOrEqual(CARD_TYPE_MIN);
	});
});

describe('the header lines', () => {
	it('names the company and its cap and P/E as Overview prints them', () => {
		expect(identityLine('Apple Inc.', '5.18T', '39.7')).toBe('Apple Inc. · Mkt cap 5.18T · P/E 39.7');
		expect(identityLine('SPDR S&P 500 ETF Trust', '—', '—')).toBe('SPDR S&P 500 ETF Trust · Mkt cap — · P/E —');
		expect(identityLine(undefined, '—', '—')).toBe('Mkt cap — · P/E —');
	});

	it('sets the move as percent then change, one dash when neither is known', () => {
		expect(moveLine('+0.39%', '+1.39')).toBe('+0.39% · +1.39');
		expect(moveLine('—', '—')).toBe('—');
	});
});

describe('the stance', () => {
	const read = (stance: string, tone?: 'bull' | 'bear' | 'ink') => ({
		stance,
		parts: (tone ? [{ kind: 'stance', text: stance, tone }] : [{ kind: 'text', text: 'x' }]) as ReadPart[]
	});

	it('is "Signals" and the read’s own stance, in the stance part’s tone', () => {
		expect(stanceLine(read('lean bullish', 'bull'))).toEqual({ lead: 'Signals', stance: 'lean bullish', tone: 'bull' });
		expect(stanceLine(read('are strongly bearish', 'bear')).tone).toBe('bear');
		expect(stanceLine(read('are neutral', 'ink')).tone).toBe('ink');
		expect(stanceLine(read('not yet readable')).stance).toBe('are not yet readable');
	});

	it('puts the mark on the read’s step, and nowhere without one', () => {
		expect(stanceAt(-3)).toBe(0);
		expect(stanceAt(0)).toBe(0.5);
		expect(stanceAt(2)).toBeCloseTo(5 / 6);
		expect(stanceAt(3)).toBe(1);
		expect(stanceAt(undefined)).toBeUndefined();
	});

	it('follows theRead: a sided read has a step and a mark, a neutral one neither', () => {
		const check = (name: string, verdict: Check['verdict']) => ({ name, verdict, detail: '', value: '' }) as Check;
		const aapl = { symbol: 'AAPL' } as SymbolView;
		const sided = readOf([check('trend', 'BULLISH'), check('macd', 'BULLISH'), check('rsi', 'NEUTRAL')], aapl);
		expect(sided.step).toBeDefined();
		expect(stanceAt(sided.step)).toBe((sided.step! + 3) / 6);
		expect(stanceLine(sided).stance).toBe(sided.stance);
		const flat = readOf([check('rsi', 'NEUTRAL')], aapl);
		expect(flat.step).toBeUndefined();
		expect(stanceAt(flat.step)).toBeUndefined();
	});
});

describe('cardRows — the five Performance rows', () => {
	it('keeps Today and the four card ranges, in order, and drops 5 sessions and vs S&P', () => {
		const rows = cardRows(performance(undefined).horizons).map((r) => r.k);
		expect(rows).toEqual([...CARD_ROWS]);
		expect(rows).not.toContain('5 sessions');
		for (const label of Object.values(MATCHED_ROW)) expect(rows).toContain(label);
	});
});

describe('the price axis', () => {
	it('steps every $50 on AAPL’s year and every $25 on its quarter, as the boards draw', () => {
		// The boards: $50 is 60.4px on 1Y; $25 is 52.5px on 3M.
		expect(cardTickStep(60.4 / 50)).toBe(50);
		expect(cardTickStep(52.5 / 25)).toBe(25);
	});

	it('keeps 28px labels apart on any price', () => {
		for (const ppu of [0.05, 0.3, 1, 4, 17, 120]) {
			const step = cardTickStep(ppu)!;
			expect(step * ppu).toBeGreaterThanOrEqual(44);
		}
		expect(cardTickStep(0)).toBeUndefined();
	});

	it('lists the multiples inside the span', () => {
		expect(cardTicks(232, 371, 50)).toEqual([250, 300, 350]);
		expect(cardTicks(10.1, 14.9, 2.5)).toEqual([12.5]);
		expect(cardTicks(1, 0, 5)).toEqual([]);
	});
});

describe('the price axis on 1D', () => {
	/** The plot's 180px over a span with priceDomain's 8% either side. */
	const ppu = (span: number) => 180 / (span * 1.16);

	it('steps in round cents a day moves by, keeping 28px labels apart', () => {
		expect(cardDayTickStep(ppu(4))).toBe(2); // AAPL's $4 day: 271, 273, 275
		expect(cardDayTickStep(ppu(1.2))).toBe(0.5);
		expect(cardDayTickStep(ppu(0.3))).toBe(0.1); // RIVN's 30¢ day
		expect(cardDayTickStep(ppu(0.04))).toBe(0.02);
		expect(cardDayTickStep(ppu(0.02))).toBe(0.01);
		for (const span of [0.002, 0.03, 0.3, 0.9, 2, 4, 11, 60, 300]) {
			const step = cardDayTickStep(ppu(span))!;
			expect(step * ppu(span)).toBeGreaterThanOrEqual(44 - 1e-9);
			// Never a third decimal, never under a cent.
			expect(step).toBeGreaterThanOrEqual(0.01);
			expect(Number(step.toFixed(2))).toBe(step);
		}
		expect(cardDayTickStep(0)).toBeUndefined();
		expect(cardDayTickStep(Infinity)).toBeUndefined();
	});

	it('prints whole dollars on whole steps and cents under them', () => {
		expect(cardTickDecimals(2)).toBe(0);
		expect(cardTickDecimals(0.25)).toBe(2);
		expect(cardTickDecimals(2.5)).toBe(2);
		expect(cardTickDecimals(undefined)).toBe(0);
		expect(cardTicks(12.02, 12.31, 0.1)).toEqual([12.1, 12.2, 12.3]);
	});
});

describe('cardStamp — the foot', () => {
	const now = Date.parse('2026-11-14T15:00:00Z');

	it('names the close it shows outside the session, as a market date', () => {
		expect(cardStamp({ basis: 'close', closeDate: '2026-11-13', at: now, now, timeZone: 'Asia/Tokyo' })).toBe(
			'At the close · Nov 13 2026'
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

// The matched row is read off the same record the Overview tab draws.
describe('the marked row is a Performance row with a value', () => {
	it('finds the year row on a record', () => {
		const view = { symbol: 'AAPL', pending: false, stale: false, company: { returns: { y1: 30.28 } } } as unknown as SymbolView;
		const row = performance(view).horizons.find((r) => r.k === matchedRow('5Y'));
		expect(row?.v).toBe('+30.28%');
	});
});
