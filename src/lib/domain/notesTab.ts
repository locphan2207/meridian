/**
 * What the drawer's Notes tab decides, as pure functions: what a new note
 * saves with and how the box says so, the date line on each timeline entry,
 * and the side card's sentence (`design/notes.md`, sections 1, 2 and 6).
 *
 * The tab is wiring around these and the shared components in `lib/notes/`;
 * `domain/notes.ts` holds what a note *is*, `domain/noteView.ts` how its meta
 * line is drawn.
 *
 * ## A new note saves the page's own figures
 *
 * The price is the header's headline at that moment, with the header's basis
 * — the regular session's price (`live`) or its last close (`close`); the
 * extended print is never the headline, so it is never what a note from the
 * tab saves. Meridian's stance is the band's, as it reads at that moment. Both
 * are passed in by the page, never re-read here. Absent means absent: no price
 * on screen and the note saves none, and its move-since is a dash for good; no
 * readable stance and it saves none.
 *
 * `about` is New York's date, the session's calendar, never the reader's: a
 * reader in Tokyo on Saturday morning is still writing about Friday's market,
 * and the server refuses an `about` after its own New York today.
 */

import type { ApiNoteCreate, NoteBasis } from '$lib/data/api';
import { monthDay, num, readerClock } from './format';
import { marketToday } from './intraday';

/** The header's headline, as a note would save it. */
export interface NoteHeadline {
	price?: number;
	/** The header's basis: the session's live price, or the last regular close. */
	basis?: 'live' | 'close';
	/** For `close`, the session it closed. */
	closeDate?: string;
}

/**
 * Meridian's stance word, as a note keeps it: the band's verb phrase without
 * its "are" — "lean bullish", "evenly split", "strongly bearish", "neutral".
 * `undefined` while the read is pending, and for "not yet readable", which is
 * not a stance: a note saves no stance rather than that.
 */
export function noteStance(stance: string | undefined, pending: boolean): string | undefined {
	if (pending || !stance) return undefined;
	const word = stance.replace(/^are /, '').trim();
	if (!word || word === 'not yet readable') return undefined;
	return word;
}

const isPrice = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * The box's context, two lines: "Saves with 355.58 · Nov 28 close" and
 * "Meridian now: lean bullish". A live price takes no word ("Saves with
 * 355.58"), as the timeline's "at 352.40" takes none; a close names its
 * session when the header has it. With no price, "Saves with no price"; with
 * no stance, no second line.
 */
export function noteContext(headline: NoteHeadline, stance: string | undefined): { saves: string; meridian?: string } {
	let saves = 'Saves with no price';
	if (isPrice(headline.price)) {
		saves = `Saves with ${num(headline.price)}`;
		if (headline.basis === 'close') {
			saves += headline.closeDate && /^\d{4}-\d{2}-\d{2}$/.test(headline.closeDate)
				? ` · ${monthDay(headline.closeDate)} close`
				: ' close';
		}
	}
	return stance ? { saves, meridian: `Meridian now: ${stance}` } : { saves };
}

/**
 * The body `POST /api/me/notes/{SYMBOL}` takes for a note written in the tab:
 * the text as written, `about` New York's today, and the price, its basis and
 * the stance only when each is there. A basis without a price is not sent.
 */
export function newNoteBody(text: string, headline: NoteHeadline, stance: string | undefined, now: number): ApiNoteCreate {
	const body: ApiNoteCreate = { text, about: marketToday(now) };
	if (isPrice(headline.price)) {
		body.price = headline.price;
		const basis: NoteBasis | undefined = headline.basis;
		if (basis) body.basis = basis;
	}
	if (stance) body.meridian = stance;
	return body;
}

/** "4:41 PM" from the reader clock's `HH:MM`. */
function twelveHour(time: string): string {
	const [h, m] = time.split(':').map(Number);
	const suffix = h < 12 ? 'AM' : 'PM';
	return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** When a note was written, on the reader's clock: "Nov 12, 2026 · 4:41 PM". */
export function writtenLabel(writtenAt: number, timeZone?: string): string {
	const clock = readerClock(writtenAt, timeZone);
	return `${monthDay(clock.date)}, ${clock.date.slice(0, 4)} · ${twelveHour(clock.time)}`;
}

/** The latest edit, on the reader's calendar: "edited Nov 30". `undefined` for a note never edited. */
export function editedLabel(editedAt: number | undefined, timeZone?: string): string | undefined {
	if (typeof editedAt !== 'number' || !Number.isFinite(editedAt)) return undefined;
	return `edited ${monthDay(readerClock(editedAt, timeZone).date)}`;
}

/** The side card's subtitle: "on AAPL · 3 notes", "on AAPL · 1 note". */
export function sentimentSubtitle(symbol: string, count: number): string {
	return `on ${symbol} · ${count} ${count === 1 ? 'note' : 'notes'}`;
}

/** The tab's count beside "Notes": only a known count above zero is drawn. */
export function tabCount(count: number | undefined): number | undefined {
	return typeof count === 'number' && count > 0 ? count : undefined;
}
