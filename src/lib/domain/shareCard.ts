import type { ApiBar, BarRange } from '$lib/data/api';
import { chartWindow, closeBefore, closeOn, intradayDay, rangeSummary } from './chart';
import { NONE } from './format';
import { readingTime } from './priceStamp';
import type { PerformanceRow } from './quote';
import type { Read } from './theRead';

/**
 * The company share card (#269, revised for the feed by #291): which range
 * it draws, which Performance rows it keeps, the caption over its chart, the
 * line at its foot and its link — the card's decisions, none of its figures.
 * The pieces every card shares (#290) are here too: the type floor, the
 * stance line and scale's position, the stamp and the link.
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
 * the five ranges a Performance row also measures — `1D`, `1M`, `3M`, `6M`,
 * `1Y` — and marks that row. On those the card follows the toolbar. `1D`
 * marks "Today" (owner, 23 November 2026): it was drawn as a year while the
 * header carried a day pill, and since #291 cut the pill the day's row is the
 * only place the card states the day. `5D` and `5Y` still draw `1Y`, the
 * default (owner, 18 November 2026): #291 cut the 5-session row, so `5D`
 * has no row to mark, and `5Y` never had one.
 *
 * The caption's change and the marked row are then the same window measured
 * twice — the chart's bars from the window's first close, the record's
 * return over the same sessions — which is what #267 made true: each range
 * is exactly 21, 63, 126 or 252 sessions on both sides. That holds at or
 * after a close. While the market is open the chart folds the live bar in,
 * so its window ends a session after the row's and the two differ by that
 * session (accepted, #267); the caption names its own first close, so the
 * card says which window its figure is.
 *
 * ## The day
 *
 * `1D` is the regular session alone, as `/api/bars?range=1D` answers it with
 * the page's live fold (`withLatest`), measured from the previous session's
 * close (`closeBefore`), on the clock from 09:30 to 16:00 (`intradayDay`,
 * `positions`): no grey extended line, no means and no earnings badges, which
 * are daily evidence. Its caption is "Today" and the toolbar's `1D` readout
 * (`rangeSummary`), which is the header's day move and the "Today" row —
 * both the snapshot's price over the previous close.
 *
 * Outside the session the line's last point is the session's official close
 * from the daily bars (`closeOn`), not the feed's 15:59 minute — the rule `5D`
 * already draws each finished session by (`domain/fiveDay.ts`) — because the
 * header's figure is that close, and the feed's last minute missed it by a few
 * cents (NVDA 214.125 against 214.13, 16 October 2026), which would put a
 * second figure under the label "Today". In the session the line ends on the
 * live price, which is the header's; the two can differ only for the seconds
 * when the snapshot is older than the bar the chart read, by that bar's move.
 */

/** The ranges the card draws. */
export type CardRange = '1D' | '1M' | '3M' | '6M' | '1Y';

/** The range the card draws for the toolbar's: the toolbar's where it has a row, else a year. */
export function cardRange(range: BarRange): CardRange {
	return range === '1D' || range === '1M' || range === '3M' || range === '6M' ? range : '1Y';
}

/**
 * The Performance row each card range is, by the row's own label in
 * `performance()` (`domain/quote.ts`) — the label is the key the card marks
 * the row by, so the two cannot drift apart without this table failing its
 * test.
 */
export const MATCHED_ROW: Record<CardRange, string> = {
	'1D': 'Today',
	'1M': '1 month',
	'3M': '3 months',
	'6M': '6 months',
	'1Y': '1 year'
};

/** The Performance row the card marks, for the toolbar's range. */
export function matchedRow(range: BarRange): string {
	return MATCHED_ROW[cardRange(range)];
}

/* ---- Feed size (#290) ---------------------------------------------- */

/**
 * The smallest text on any share card, in the card's own pixels (owner, 22
 * November 2026). X draws a 1600 × 900 image about 390px wide in a phone's
 * feed, a quarter of its size, so 28px lands near 7px there — the least that
 * reads. Only the map's tile labels go under it (#293). `check:ui`'s
 * `shareCards` suite measures every card's text against this number.
 */
export const CARD_TYPE_MIN = 28;

/**
 * The card type ramp (#290): the floor, the one size above it for lines and
 * figures, the stance line, the ticker and the price. Pixels of a fixed-size
 * image, as `meterCell`'s scales are, not the UI's responsive ramp.
 */
export const CARD_TYPE = {
	floor: CARD_TYPE_MIN,
	line: 32,
	stance: 50,
	ticker: 74,
	price: 78
} as const;

/**
 * The card's frame, from the boards: 64px either side, the header's top at
 * 46 and the footer's baseline at 851.
 */
export const CARD_FRAME = { x0: 64, x1: 1536, top: 46, footBaseline: 851 } as const;

/* ---- The header ---------------------------------------------------- */

/**
 * The line under the ticker: "Apple Inc. · Mkt cap 5.18T · P/E 39.7", the
 * figures as Overview's tiles print them (`statistics`), so an absent one is
 * already an em dash. The name is left out when there is none.
 */
export function identityLine(name: string | undefined, cap: string, pe: string): string {
	return [name?.trim() || undefined, `Mkt cap ${cap}`, `P/E ${pe}`].filter(Boolean).join(' · ');
}

/** The move under the price: "+0.39% · +1.39", or one dash when neither is known. */
export function moveLine(pct: string, change: string): string {
	if (pct === NONE && change === NONE) return NONE;
	return `${pct} · ${change}`;
}

/* ---- The stance ---------------------------------------------------- */

export interface StanceLine {
	/** "Signals". */
	lead: string;
	/** The read's own stance, with a verb: "lean bullish", "are neutral". */
	stance: string;
	tone: 'bull' | 'bear' | 'ink';
}

/**
 * "Signals *lean bullish*": the read's stance after the word for what it
 * describes, as the sentence's stance is set — italic, in its side's tone,
 * which is the stance part's own (`read.parts`). The stances carry their verb
 * ("lean", "are"), so they read after "Signals"; the one that does not, a read
 * with nothing answered yet, takes "are".
 */
export function stanceLine(read: Pick<Read, 'stance' | 'parts'>): StanceLine {
	const part = read.parts.find((p) => p.kind === 'stance');
	const tone = part?.kind === 'stance' ? part.tone : 'ink';
	const stance = read.stance === 'not yet readable' ? 'are not yet readable' : read.stance;
	return { lead: 'Signals', stance, tone };
}

/**
 * Where the stance scale's mark sits, 0 at the bearish end to 1 at the
 * bullish, as the terminal's scale places it (#200, `TheRead.svelte`).
 * Undefined without a step — "are neutral" and "not yet readable" are not on
 * the scale, and no scale is drawn for them.
 */
export function stanceAt(step: number | undefined): number | undefined {
	if (step === undefined || !Number.isFinite(step)) return undefined;
	return (Math.max(-3, Math.min(3, step)) + 3) / 6;
}

/* ---- Performance ----------------------------------------------------- */

/**
 * The five Performance rows the card keeps, by `performance()`'s labels:
 * the day and the four rows a card range marks. 5 sessions and vs S&P are
 * not on it (#291).
 */
export const CARD_ROWS = ['Today', '1 month', '3 months', '6 months', '1 year'] as const;

/** `performance().horizons` cut to the card's rows, in its order. */
export function cardRows(horizons: readonly PerformanceRow[]): PerformanceRow[] {
	return CARD_ROWS.map((k) => horizons.find((r) => r.k === k)).filter((r): r is PerformanceRow => !!r);
}

/* ---- The chart ------------------------------------------------------ */

export interface CardCaption {
	/** The matched row's own label: "1 year". */
	label: string;
	/** The toolbar's readout over the window: "+30.28%", or a dash. */
	pct: string;
	dir?: 'up' | 'down';
}

/**
 * "1 year +30.28%": the chart's window, from its first close to its last, as
 * the toolbar's readout measures it (`rangeSummary` over the bars the page
 * folded the live price into), which is the marked row's window. On `1D`,
 * "Today" from `prevClose`, the toolbar's `1D` readout. Undefined with no
 * bars.
 */
export function cardCaption(range: CardRange, bars: ApiBar[] | undefined, prevClose?: number): CardCaption | undefined {
	const window = chartWindow(bars, range);
	const summary = rangeSummary({ range, bars, prevClose });
	if (!window.length || !summary) return undefined;
	return { label: MATCHED_ROW[range], pct: summary.pct, dir: summary.dir };
}

export interface CardDay {
	/** The regular session's bars, ending on the official close once the session is over. */
	bars: ApiBar[];
	/** The previous session's close, which the day is measured from. */
	prevClose?: number;
}

/**
 * The card's `1D`: the session's bars (`intradayDay`'s regular, so never the
 * extended hours), measured from the close before them (`closeBefore`), and —
 * once the session is `closed` — ending on its official close from the daily
 * bars (`closeOn`), the figure the header shows. See "## The day" above.
 * `bars` is the page's `1D` read with the live price folded in; `daily` the
 * daily closes the checks read.
 */
export function cardDay(bars: ApiBar[] | undefined, daily: ApiBar[] | undefined, closed: boolean): CardDay {
	const session = intradayDay(bars, undefined).regular;
	const prevClose = closeBefore(daily, session);
	const official = closed ? closeOn(daily, session) : undefined;
	const last = session[session.length - 1];
	if (!last || official === undefined || !(official > 0)) return { bars: session, prevClose };
	const end = { ...last, close: official, high: Math.max(last.high, official), low: Math.min(last.low, official) };
	return { bars: [...session.slice(0, -1), end], prevClose };
}

/** The steps a card's price axis may take, in price units before scaling by a power of ten. */
const STEPS = [1, 2.5, 5, 10];

/**
 * The card's price axis: the finest round step whose labels, at 28px, stand
 * at least `minGap` card pixels apart. On AAPL's year that is every $50 and
 * on its shorter ranges every $25, as the boards draw them (#291); a $12
 * name gets $1 or $2.50, a $4,000 one $250. `pxPerUnit` is the plot's height
 * over its price span.
 */
export function cardTickStep(pxPerUnit: number, minGap = 44): number | undefined {
	if (!(pxPerUnit > 0) || !Number.isFinite(pxPerUnit)) return undefined;
	const raw = minGap / pxPerUnit;
	const power = 10 ** Math.floor(Math.log10(raw));
	for (const k of [...STEPS, 25, 50].map((m) => m * power)) if (k >= raw - 1e-9) return k;
	return 10 * power;
}

/**
 * The card's price axis on `1D`: `cardTickStep`'s rule — the finest round
 * step whose 28px labels stand `minGap` apart — over steps a price prints in
 * cents. A day moves a name a few dollars or a few cents, so the step runs
 * below a dollar, and there `cardTickStep`'s 0.025 or 0.0025 would need a
 * third or fourth decimal; here the steps are 1, 2, 2.5 and 5 of a power of
 * ten and never under a cent. AAPL's day of $4 is every $2; RIVN's of 30¢
 * every 10¢.
 */
export function cardDayTickStep(pxPerUnit: number, minGap = 44): number | undefined {
	if (!(pxPerUnit > 0) || !Number.isFinite(pxPerUnit)) return undefined;
	const raw = Math.max(minGap / pxPerUnit, 0.01);
	const power = 10 ** Math.floor(Math.log10(raw));
	for (const m of [1, 2, 2.5, 5, 10]) {
		const k = Number((m * power).toPrecision(12));
		if (k < 0.01 || (m === 2.5 && power < 0.1)) continue;
		if (k >= raw - 1e-9) return k;
	}
	return Number((10 * power).toPrecision(12));
}

/** The decimals a tick's label is printed with: none on whole-dollar steps, cents under them. */
export function cardTickDecimals(step: number | undefined): number {
	return step === undefined || Number.isInteger(step) ? 0 : 2;
}

/** The multiples of `step` inside `lo`–`hi`, rounded to the step's own precision. */
export function cardTicks(lo: number, hi: number, step: number | undefined): number[] {
	if (!step || !(hi > lo)) return [];
	const decimals = Math.max(0, 2 - Math.floor(Math.log10(step)));
	const out: number[] = [];
	for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(Number((k * step).toFixed(decimals)));
	return out;
}

/* ---- The foot ------------------------------------------------------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
 * When the card's figures are from, on the right of its foot, so a
 * screenshot stays true after they move.
 *
 * Outside the session the headline is a close, so the card names the session:
 * "At the close · Nov 13 2026" — a market date, not converted to the reader's
 * zone, as the header's "Close · <date>" is not. In the session it is the
 * reading's time on the reader's clock, the header's as-of line without its
 * cadence: "As of 2:32 PM PST" (`readingTime`). With neither there is no time
 * to state, and nothing is said rather than something guessed.
 */
export function cardStamp(input: CardStampInput): string | undefined {
	const { basis, closeDate, at, now, timeZone, locale } = input;
	if (basis === 'close' && closeDate) {
		const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(closeDate);
		if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return undefined;
		return `At the close · ${MONTHS[Number(m[2]) - 1]} ${Number(m[3])} ${m[1]}`;
	}
	if (at === undefined || !Number.isFinite(at)) return undefined;
	return `As of ${readingTime(at, now, { seconds: false, timeZone, locale })}`;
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
