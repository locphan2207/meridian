import type { ApiBar, BarRange } from '$lib/data/api';
import { chartWindow, rangeSummary } from './chart';
import { NONE } from './format';
import { readingTime } from './priceStamp';

/**
 * The company share card (#269): which range it draws, which Performance row
 * that range is, the caption under its chart, the line at its foot and its
 * link — the card's decisions, none of its figures.
 *
 * Every figure on the card is one the terminal already shows, from the
 * function that shows it: the caption's change is `rangeSummary`'s, the
 * toolbar's readout, over the same window `chartWindow` cuts; the rows are
 * `performance`'s; the stamp's time is `readingTime`, the header's as-of
 * line. What is here is only how the card picks among them.
 *
 * ## The range
 *
 * The card is a picture of a name to post, at one size, so it draws one of
 * the four ranges a Performance row also measures — `1M`, `3M`, `6M`, `1Y`
 * — and marks that row. On those the card follows the toolbar. `1D` and `5D`
 * are minutes and a day's move already has its pill in the header; `5Y` has
 * no row. Each of the three draws `1Y`, the default (owner, 18 November 2026).
 *
 * The caption's change and the marked row are then the same window measured
 * twice — the chart's bars from the window's first close, the record's
 * return over the same sessions — which is what #267 made true: each range
 * is exactly 21, 63, 126 or 252 sessions on both sides. That holds at or
 * after a close. While the market is open the chart folds the live bar in,
 * so its window ends a session after the row's and the two differ by that
 * session (accepted, #267); the caption names its own first close, so the
 * card says which window its figure is.
 */

/** The ranges the card draws. */
export type CardRange = '1M' | '3M' | '6M' | '1Y';

/** The range the card draws for the toolbar's: the toolbar's where it has a row, else a year. */
export function cardRange(range: BarRange): CardRange {
	return range === '1M' || range === '3M' || range === '6M' ? range : '1Y';
}

/**
 * The Performance row each card range is, by the row's own label in
 * `performance()` (`domain/quote.ts`) — the label is the key the card marks
 * the row by, so the two cannot drift apart without this table failing its
 * test.
 */
export const MATCHED_ROW: Record<CardRange, string> = {
	'1M': '1 month',
	'3M': '3 months',
	'6M': '6 months',
	'1Y': '1 year'
};

/** The Performance row the card marks, for the toolbar's range. */
export function matchedRow(range: BarRange): string {
	return MATCHED_ROW[cardRange(range)];
}

export interface CardCaption {
	/** The matched row's own label: "1 year". */
	label: string;
	/** The window's first session: "Nov 12, 2025", the year shown when it is not the last session's. */
	since: string;
	/** The toolbar's readout over the window: "+30.28%", or a dash. */
	pct: string;
	dir?: 'up' | 'down';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2025-11-12` -> `Nov 12, 2025`; the year left off when it is `year`'s. Split, never parsed. */
function captionDate(iso: string, year: string): string {
	const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
	if (!y || !m || !d || m < 1 || m > 12) return NONE;
	const day = `${MONTHS[m - 1]} ${d}`;
	return String(y) === year ? day : `${day}, ${y}`;
}

/**
 * "1 year · from the Nov 12, 2025 close +30.28%": the chart's window, from
 * its first close to its last, as the toolbar's readout measures it
 * (`rangeSummary` over the bars the page folded the live price into).
 * Undefined with no bars.
 */
export function cardCaption(range: CardRange, bars: ApiBar[] | undefined): CardCaption | undefined {
	const window = chartWindow(bars, range);
	const summary = rangeSummary({ range, bars });
	if (!window.length || !summary) return undefined;
	const first = window[0].date;
	const last = window[window.length - 1].date;
	return {
		label: MATCHED_ROW[range],
		since: captionDate(first, last.slice(0, 4)),
		pct: summary.pct,
		dir: summary.dir
	};
}

/** The sources every company card names, and what its relative row is against. */
export const CARD_SOURCES = 'Nasdaq, Cboe · vs S&P is against SPY';

export interface CardStampInput {
	/** `live` in the session; `close` for the last regular close (`ApiSnapshot.basis`). */
	basis?: 'live' | 'close';
	/** For `close`, the session's date, `YYYY-MM-DD`. */
	closeDate?: string;
	/** When the price was read, epoch ms. */
	at?: number;
	/** The reader's now, epoch ms. */
	now: number;
	/** IANA zone; omitted in the app, so the reader's own. */
	timeZone?: string;
	locale?: string;
}

/**
 * When the card's figures are from, at its foot, so a screenshot stays true
 * after they move.
 *
 * Outside the session the headline is a close, so the card names the session:
 * "At the close, Fri Nov 13 2026" — a market date, not converted to the
 * reader's zone, as the header's "Close · <date>" is not. In the session it is
 * the reading's time on the reader's clock, the header's as-of line without
 * its cadence: "As of 2:32 PM PST" (`readingTime`). With neither there is no
 * time to state, and nothing is said rather than something guessed.
 */
export function cardStamp(input: CardStampInput): string | undefined {
	const { basis, closeDate, at, now, timeZone, locale } = input;
	if (basis === 'close' && closeDate) {
		const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(closeDate);
		if (!m) return undefined;
		// Noon UTC, formatted in UTC: a calendar date, which no zone may move.
		const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
		const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(d);
		return `At the close, ${weekday} ${MONTHS[Number(m[2]) - 1]} ${Number(m[3])} ${m[1]}`;
	}
	if (at === undefined || !Number.isFinite(at)) return undefined;
	return `As of ${readingTime(at, now, { seconds: false, timeZone, locale })}`;
}

/** The card's foot: the stamp, then the sources. */
export function cardFooter(stamp: string | undefined): string {
	return stamp ? `${stamp} · ${CARD_SOURCES}` : CARD_SOURCES;
}

/** The site every card links to. */
export const SITE = 'https://meridianstock.app';

/** The terminal's address for a name, as Copy link copies it. */
export function terminalUrl(symbol: string): string {
	return `${SITE}/terminal/${encodeURIComponent(symbol.toUpperCase())}`;
}

/** The same address as the card prints it, without the scheme. */
export function printedUrl(url: string): string {
	return url.replace(/^https?:\/\//, '');
}

/* ---- Setting text in SVG ------------------------------------------------ */

/**
 * A run of text in one style, and the lines it is set in.
 *
 * SVG text does not wrap, so a card sets its own lines: the runs are cut at
 * spaces into words that keep their run's style, and words are laid onto a
 * line until the next would pass `width`. `measure` is the browser's
 * (`share/text.svelte.ts`, a canvas over the loaded faces); here it is any
 * function, so the cutting can be tested.
 *
 * Measurement decides **where a line breaks and nothing else**. Within a line
 * the words are not placed at measured x's: each line is one `<text>` at the
 * column's edge and its runs follow one another as the renderer sets them,
 * the space before a word carried in that word's own text. A card is drawn
 * twice — once by the page, once as an SVG image into a canvas — and the
 * second need not set a face at the widths the first measured (iOS Safari
 * drew the words of one shared sentence wider than the gaps measured for
 * them, and they ran into one another). Flowed runs cannot collide whatever
 * the measurement said; a line that sets a little wider than measured runs a
 * little long, which is what the card's slack under `width` is for.
 */
export interface Run<S = unknown> {
	text: string;
	style: S;
}

export interface Placed<S = unknown> {
	/** The run's text, with the space before it when one belongs there (" bearish"); a line's first never has one. */
	text: string;
	style: S;
}

export function wrapRuns<S>(
	runs: readonly Run<S>[],
	width: number,
	measure: (text: string, style: S) => number
): Placed<S>[][] {
	// Words with the space before them, so a run that starts mid-word ("’s")
	// joins the word before it rather than starting one.
	const pieces: { text: string; style: S; space: boolean }[] = [];
	for (const run of runs) {
		const parts = run.text.split(/( +)/);
		let space = false;
		for (const part of parts) {
			if (!part) continue;
			if (/^ +$/.test(part)) {
				space = true;
				continue;
			}
			pieces.push({ text: part, style: run.style, space });
			space = false;
		}
		// A run ending in a space hands it to the next run's first word.
		if (space) pieces.push({ text: '', style: run.style, space: true });
	}

	const lines: Placed<S>[][] = [];
	let line: Placed<S>[] = [];
	let x = 0;
	let pendingSpace = false;
	// A word is the pieces between spaces; it moves to a new line whole.
	let i = 0;
	while (i < pieces.length) {
		let j = i;
		const word: { text: string; style: S }[] = [];
		let lead: boolean = pieces[i].space || pendingSpace;
		pendingSpace = false;
		do {
			if (pieces[j].text) word.push({ text: pieces[j].text, style: pieces[j].style });
			j++;
		} while (j < pieces.length && !pieces[j].space);
		if (!word.length) {
			pendingSpace = lead;
			i = j;
			continue;
		}
		const spaceW = lead && line.length ? measure(' ', word[0].style) : 0;
		const wordW = word.reduce((w, p) => w + measure(p.text, p.style), 0);
		if (line.length && x + spaceW + wordW > width) {
			lines.push(line);
			line = [];
			x = 0;
			lead = false;
		}
		const spaced = lead && line.length > 0;
		word.forEach((p, k) => line.push({ text: k === 0 && spaced ? ` ${p.text}` : p.text, style: p.style }));
		x += (spaced ? spaceW : 0) + wordW;
		i = j;
	}
	if (line.length) lines.push(line);
	return lines;
}

/**
 * Where three labels sit across a span, as `justify-content: space-between`
 * would put them: the first at the start, the last ending at the end, the
 * middle one with equal room either side. Left edges, from the span's start.
 */
export function spaceBetween(widths: readonly number[], span: number): number[] {
	if (!widths.length) return [];
	if (widths.length === 1) return [0];
	const free = span - widths.reduce((a, b) => a + b, 0);
	const gap = free / (widths.length - 1);
	const out: number[] = [];
	let x = 0;
	for (const w of widths) {
		out.push(x);
		x += w + gap;
	}
	return out;
}
