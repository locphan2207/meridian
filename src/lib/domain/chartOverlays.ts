import { isPreview, type ApiBar, type ApiEarningsAnswer, type ApiEarningsPrint, type ApiNote, type BarRange, type NoteBasis } from '$lib/data/api';
import { LONG_TREND_DAYS, TREND_DAYS, printFinding } from './checks';
import { easternDate } from './extendedBasis';
import { NONE, monthDay, num } from './format';
import { sentimentOf } from './notes';
import { sma, type DatedClose } from './stats';

/**
 * The evidence the checks read, drawn on the chart (#205).
 *
 * Two of the eleven checks judge the last close against a moving mean
 * (Trend · MA20, Long trend · MA200) and one judges the last earnings print.
 * The chart draws those means and those prints, and every figure here comes
 * from the checks' own code over the checks' own bars, so the picture, the
 * toolbar's chips and the signal board cannot disagree:
 *
 * - a chip's value is `sma` over `bars.daily()`'s closes — the call
 *   `trend` and `longTrend` make, over the bars `checksFor` is given;
 * - the dashed line is that same `sma` at every session, so its last point is
 *   the chip;
 * - an earnings marker's words are `printFinding`, the function the Earnings
 *   check runs on the newest print.
 *
 * Daily ranges only (`1M` to `5Y`). `1D` and `5D` are minutes, and a 20-day
 * mean across them is a line from somewhere else.
 *
 * Absent stays absent: under twenty (or two hundred) sessions there is no such
 * mean — the chip reads an em dash and nothing is drawn — and a window that
 * starts before the mean can be seeded draws the line from where it can.
 */

export type MeanId = 'mean20' | 'mean200';

/** Each overlay's span, in sessions — the checks' own constants. */
export const MEAN_DAYS: Record<MeanId, number> = { mean20: TREND_DAYS, mean200: LONG_TREND_DAYS };

/** The ranges the overlays and markers are drawn on. */
export function drawsOverlays(range: BarRange): boolean {
	return range !== '1D' && range !== '5D';
}

const dayOf = (date: string) => date.slice(0, 10);

/**
 * What a chip shows: the mean the check reads, formatted as the board row
 * formats it, or an em dash where the history is too short for one.
 */
export function meanChip(daily: ApiBar[] | undefined, days: number): string {
	const mean = sma(daily?.map((b) => b.close) ?? [], days);
	return mean === undefined ? NONE : num(mean);
}

/**
 * The closes a mean series is computed over: the checks' daily bars, with
 * older sessions from a longer read (`5Y`) before their first day so a
 * 200-day line can reach the left edge of `1Y`, and nothing after their last
 * day. Where the two overlap, the checks' bars win — so the series' last point
 * is computed over exactly the closes the check reads, whichever read
 * answered last.
 */
export function meanHistory(daily: ApiBar[] | undefined, longer?: ApiBar[]): ApiBar[] {
	if (!daily?.length) return [];
	const first = dayOf(daily[0].date);
	const older = (longer ?? []).filter((b) => dayOf(b.date) < first);
	return older.length ? [...older, ...daily] : daily;
}

/**
 * A simple moving mean at every session it can be seeded for, by date.
 *
 * Each value is `sma` over the `days` closes ending on that session — the
 * check's own call, on the same slice — so the last value is the check's
 * figure to the last bit, not a running sum that drifted from it.
 */
export function meanSeries(history: readonly DatedClose[], days: number): Map<string, number> {
	const out = new Map<string, number>();
	const closes = history.map((c) => c.close);
	for (let i = days - 1; i < closes.length; i++) {
		const value = sma(closes.slice(i + 1 - days, i + 1), days);
		if (value !== undefined) out.set(dayOf(history[i].date), value);
	}
	return out;
}

/** A series read at each drawn point's date; `undefined` where it has no value. */
export function meanAt(
	points: readonly Pick<ApiBar, 'date'>[],
	series: Map<string, number>
): (number | undefined)[] {
	return points.map((p) => series.get(dayOf(p.date)));
}

/**
 * The price span the chart draws, padded so nothing touches the top or bottom
 * edge: the closes, `1D`'s previous close, and every overlay drawn — so turning
 * the 200-day mean on widens the axis to hold it, and turning it off gives
 * back exactly the span the line had.
 */
export function priceDomain(
	closes: readonly number[],
	extras: readonly (number | undefined)[] = []
): { lo: number; hi: number } {
	const values = [...closes, ...extras.filter((v): v is number => v !== undefined && Number.isFinite(v))];
	if (!values.length) return { lo: 0, hi: 1 };
	const lo = Math.min(...values);
	const hi = Math.max(...values);
	const pad = hi > lo ? (hi - lo) * 0.08 : lo * 0.01 || 1;
	return { lo: lo - pad, hi: hi + pad };
}

/**
 * The price ticks whose labels stay clear of the price tag.
 *
 * `clearance` is the distance, in pixels, between a tick's height and the
 * tag's centre below which the label would touch the tag — half the tag plus
 * half a label. Only the label goes: the component still draws every tick's
 * grid line.
 */
export function ticksClearOfTag(
	ticks: readonly number[],
	yOf: (value: number) => number,
	tagY: number,
	clearance: number
): number[] {
	return ticks.filter((t) => Math.abs(yOf(t) - tagY) >= clearance);
}

/** One reported print on the chart: where it sits, and what the Earnings check says of it. */
export interface EarningsMark {
	/** The index into the drawn points of the session the print landed on. */
	index: number;
	/** The print's report date, `YYYY-MM-DD`. */
	reported: string;
	/** "Reported Oct 30". */
	label: string;
	/** `printFinding`'s sentence: "Beat Sep 2026 EPS by 3.5% · −1.8% on the first session". */
	finding: string;
}

/**
 * The prints the chart badges, from whatever the earnings route answered.
 *
 * A whole history is its prints. A free slice (Meridian Plus, #360) carries
 * the newest print whole and the others as `earlier` — exactly the fields
 * `printFinding` reads — so the badges, and the words under each, are the
 * same for every reader: the Earnings check is Signal Read, and Signal Read
 * is free. Nothing answered yet is nothing to badge.
 */
export function chartPrints(answer: ApiEarningsAnswer | undefined): ApiEarningsPrint[] | undefined {
	if (!answer) return undefined;
	return isPreview(answer) ? [...answer.prints, ...answer.earlier] : answer.prints;
}

/**
 * The prints whose report date falls inside the drawn window, oldest first,
 * each on the session it landed on.
 *
 * `reported` is a session date, so it is looked up exactly; a date with no
 * session drawn (the upstream dated a print to a holiday) sits on the next
 * session, and one after the last session drawn is not in the window. The
 * finding is measured over `history` — the checks' daily bars, extended back
 * by the same longer read the means use — so the newest print's words are the
 * board row's.
 */
export function earningsMarks(
	prints: readonly ApiEarningsPrint[] | undefined,
	points: readonly Pick<ApiBar, 'date'>[],
	history: ApiBar[] | undefined,
	hour: string | undefined
): EarningsMark[] {
	if (!prints?.length || !points.length) return [];
	const days = points.map((p) => dayOf(p.date));
	const first = days[0];
	const last = days[days.length - 1];

	const marks: EarningsMark[] = [];
	for (const print of prints) {
		const reported = dayOf(print.reported);
		if (reported < first || reported > last) continue;
		const index = days.findIndex((d) => d >= reported);
		if (index < 0) continue;
		marks.push({
			index,
			reported,
			label: `Reported ${monthDay(reported)}`,
			finding: printFinding(print, history, hour).detail
		});
	}
	return marks.sort((a, b) => a.index - b.index);
}

/**
 * Marks grouped so no two badges are closer than `gap` pixels: a badge takes
 * a press of `--target` (#189), and two whose presses overlapped would split
 * the overlap between them. A group draws one badge, at its newest print, and
 * its tip lists every print in it, newest first; each print keeps its own rule.
 * Matters on `5Y` at a phone's width, where a year of quarters is 60px.
 */
export function groupMarks<T extends { x: number }>(marks: readonly T[], gap: number): T[][] {
	const groups: T[][] = [];
	for (const mark of [...marks].sort((a, b) => a.x - b.x)) {
		const open = groups[groups.length - 1];
		if (open && mark.x - open[open.length - 1].x < gap) open.push(mark);
		else groups.push([mark]);
	}
	return groups;
}

/* ---- Notes on the chart (#319, `design/notes.md` §3) -------------------- */

/**
 * A reader's notes, drawn as pins on the line, on the same x-scale as the
 * earnings marks: each pin is an index into the drawn points, so the chart
 * places it exactly where it places that point.
 *
 * - **Daily ranges** (`1M` to `5Y`, and `5D`'s five daily closes): a note sits
 *   on the session its `about` names — a date with no session drawn (a
 *   holiday) on the next one, as an earnings print does.
 * - **`1D`**: at the minute it was written, when that minute is inside the
 *   day the chart draws and the note is about that day; otherwise it is not
 *   on `1D` at all. A note about Nov 19 written today is Nov 19's, not
 *   today's 11:02.
 * - **`5D` intraday**: at the minute written on the same terms, else at the
 *   last point of the session it is about — that session's close.
 *
 * Height is the note's own `price`; a note saved without one sits on the
 * line's value for its point. Two or more notes on one point stack into one
 * pin with a count (`stackPins` merges pins closer than a press, as
 * `groupMarks` does for the "E"). Every pin is the same ink: sentiment is
 * named in the tip, never coloured (decision 4).
 *
 * Notes about days before the first drawn point are counted, not drawn — the
 * chip on the left edge ("‹ 3 earlier notes"). Notes the chart cannot place
 * for any other reason (about a day after the window; on `1D`, about the day
 * but written outside its hours) are neither.
 */

/** What the pins need of a note: what it is about, when, and at what. */
export type PinNote = Pick<ApiNote, 'id' | 'text' | 'about' | 'writtenAt' | 'price'>;

/** How a range's points are dated: by session (`daily`) or by instant (`intraday`). */
export type PinClock = 'daily' | 'intraday';

/** The clock a range draws on: `1D`, and `5D` when it is five intraday sessions. */
export function pinClock(range: BarRange, fiveDayIntraday: boolean): PinClock {
	return range === '1D' || (range === '5D' && fiveDayIntraday) ? 'intraday' : 'daily';
}

/** One pin: where it sits and the notes in it, oldest first. */
export interface NotePin<N extends PinNote = PinNote> {
	/** The index into the drawn points it sits on. */
	index: number;
	/** The height it sits at: the note's price, else the line's value there. */
	price: number;
	/** The line's value at its point, where a stack sits. */
	line: number;
	/** `YYYY-MM-DD`, the session it is about (the first, for a merged stack). */
	about: string;
	/** Oldest first, by the day they are about and then the minute written. */
	notes: N[];
}

export interface NotePins<N extends PinNote = PinNote> {
	pins: NotePin<N>[];
	/** Notes about a day before the window's first point. */
	earlier: number;
}

/** A point's session date: the day itself on a daily range, New York's day of the instant intraday. */
export function pointDay(date: string, clock: PinClock): string {
	return clock === 'daily' ? dayOf(date) : easternDate(new Date(date));
}

/** Oldest first, as the chart reads left to right: by `about`, then by the minute written. */
export function chronological<N extends PinNote>(a: N, b: N): number {
	return a.about < b.about ? -1 : a.about > b.about ? 1 : a.writtenAt - b.writtenAt;
}

/**
 * The pins for the drawn points, and how many notes fall before them.
 *
 * `range` decides the intraday rule: `1D` drops a note it cannot place at a
 * minute, `5D` puts it on its session's last point.
 */
export function notePins<N extends PinNote>(
	notes: readonly N[] | undefined,
	points: readonly Pick<ApiBar, 'date' | 'close'>[],
	clock: PinClock,
	range: BarRange
): NotePins<N> {
	if (!notes?.length || !points.length) return { pins: [], earlier: 0 };
	const days = points.map((p) => pointDay(p.date, clock));
	const times = clock === 'intraday' ? points.map((p) => Date.parse(p.date)) : [];
	const first = days[0];
	const last = days[days.length - 1];

	let earlier = 0;
	const byIndex = new Map<number, N[]>();
	for (const note of [...notes].sort(chronological)) {
		const index = clock === 'daily' ? dailyIndex(note, days) : intradayIndex(note, days, times, range);
		if (index === undefined) {
			if (note.about < first || (clock === 'intraday' && note.about === first && note.writtenAt < times[0])) {
				earlier += 1;
			}
			continue;
		}
		if (note.about > last) continue;
		const at = byIndex.get(index);
		if (at) at.push(note);
		else byIndex.set(index, [note]);
	}

	const pins = [...byIndex.entries()]
		.sort(([a], [b]) => a - b)
		.map(([index, list]) => ({
			index,
			// A stack sits on the line: its notes may each hold another price.
			price: list.length === 1 && isPrice(list[0].price) ? list[0].price : points[index].close,
			line: points[index].close,
			about: list[0].about,
			notes: list
		}));
	return { pins, earlier };
}

const isPrice = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function dailyIndex(note: PinNote, days: string[]): number | undefined {
	if (note.about < days[0] || note.about > days[days.length - 1]) return undefined;
	const index = days.findIndex((d) => d >= note.about);
	return index < 0 ? undefined : index;
}

/** A bar's span past its own stamp: a written minute inside the last bar still lands on it. */
const LAST_BAR_SLACK_MS = 15 * 60_000;

function intradayIndex(note: PinNote, days: string[], times: number[], range: BarRange): number | undefined {
	const written = note.writtenAt;
	const inside =
		easternDate(new Date(written)) === note.about &&
		written >= times[0] &&
		written <= times[times.length - 1] + LAST_BAR_SLACK_MS;
	if (inside) {
		// The last point at or before the minute written, on the note's own day.
		let best: number | undefined;
		for (let i = 0; i < times.length; i++) {
			if (days[i] !== note.about) continue;
			if (times[i] <= written || best === undefined) best = i;
			if (times[i] > written) break;
		}
		if (best !== undefined) return best;
	}
	if (range === '1D') return undefined;
	const close = days.lastIndexOf(note.about);
	return close < 0 ? undefined : close;
}

/**
 * Pins merged so no two heads are closer than `gap` pixels — a head takes a
 * press (`--target`), and two that overlapped could not both be pressed. On
 * `1Y` a session is three or four pixels, so neighbouring days' notes become
 * one stack, its count the notes in it, held at its newest pin. Each merged
 * pin keeps its notes oldest first.
 */
export function stackPins<N extends PinNote, P extends NotePin<N> & { x: number }>(
	pins: readonly P[],
	gap: number
): P[] {
	const out: P[] = [];
	for (const pin of [...pins].sort((a, b) => a.x - b.x)) {
		const open = out[out.length - 1];
		if (open && pin.x - open.x < gap) {
			const notes = [...open.notes, ...pin.notes].sort(chronological);
			out[out.length - 1] = { ...pin, about: open.about, notes, price: pin.line };
		} else out.push(pin);
	}
	return out;
}

/** "Note · #bullish · Nov 12", or "Note · Nov 12" with no tag. */
export function pinLabel(note: Pick<ApiNote, 'text' | 'about'>): string {
	const tag = sentimentOf(note.text);
	return `Note · ${tag ? `#${tag} · ` : ''}${monthDay(note.about)}`;
}

/** A pin's tooltip and accessible name: its note's label, or "3 notes · Nov 12" ("Nov 10 – Nov 12" across days). */
export function stackLabel(notes: readonly Pick<ApiNote, 'text' | 'about'>[]): string {
	if (notes.length === 1) return pinLabel(notes[0]);
	const first = notes[0].about;
	const last = notes[notes.length - 1].about;
	const when = first === last ? monthDay(first) : `${monthDay(first)} – ${monthDay(last)}`;
	return `${notes.length} notes · ${when}`;
}

/** "‹ 3 earlier notes", "‹ 1 earlier note". */
export function earlierLabel(count: number): string {
	return `‹ ${count} earlier ${count === 1 ? 'note' : 'notes'}`;
}

/**
 * Whether a pin hangs below its point rather than standing above it: when
 * standing would reach into the top edge the earnings "E" holds, so a pin and
 * a badge never share a place. `reach` is the pin's height above its point;
 * `ceiling` the lowest the "E" row reaches.
 */
export function pinHangs(y: number, reach: number, ceiling: number): boolean {
	return y - reach < ceiling;
}

/* ---- Writing from the chart -------------------------------------------- */

/** What a note written on a point saves with: the day, the price drawn there, and what that price is. */
export interface PointNote {
	about: string;
	price: number;
	basis: NoteBasis;
}

/**
 * The record a note written by clicking a point keeps (`design/notes.md` §1).
 *
 * - On a daily range the point is that day's close as the chart draws it,
 *   `close` — save the last point while the market is open, which is the live
 *   price folded into the session's bar and takes the header's basis.
 * - Intraday, it is that minute's price: `pre` or `post` in the extended
 *   hours; in the session the header's basis for the last point, which is the
 *   header's price, else `live` — a traded price inside a session, worded as
 *   the bare figure. A `5D` session's last point is that session's close.
 */
export function pointNote(
	point: Pick<ApiBar, 'date' | 'close' | 'session'>,
	clock: PinClock,
	opts: { last: boolean; sessionEnd?: boolean; headerBasis?: 'live' | 'close' }
): PointNote {
	const about = pointDay(point.date, clock);
	const price = point.close;
	if (clock === 'daily') return { about, price, basis: opts.last ? (opts.headerBasis ?? 'close') : 'close' };
	if (point.session) return { about, price, basis: point.session };
	if (opts.last) return { about, price, basis: opts.headerBasis ?? 'live' };
	return { about, price, basis: opts.sessionEnd ? 'close' : 'live' };
}
