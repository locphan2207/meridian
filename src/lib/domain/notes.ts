/**
 * Notes: what a reader writes on a name, and the few judgements made about it.
 *
 * Pure TypeScript over plain arguments — no Svelte, no `fetch`, no clock. The
 * routes call the validators, the components call the tag functions, and both
 * are tested by calling them. The design is `design/notes.md`.
 *
 * ## Sentiment is a tag in the text, and only the last one counts
 *
 * `#bullish`, `#neutral` and `#bearish`, in any letter case, are the only
 * sentiment a note has; it is not a stored field, because a field beside the
 * text could disagree with it. A note that holds two tags counts the **last**,
 * and `tagSpans` draws only that one as a token — an earlier, superseded tag is
 * plain text — so what is coloured is always what is counted.
 *
 * A tag is a whole word: `#bullishness`, `#bullish_case` and `#bullish2` are
 * not tags, and neither is one glued to a word before it (`foo#bullish`).
 * Punctuation after it ends it, so `#bearish.` and `(#neutral)` are tags.
 *
 * ## Design rules this module serves
 *
 * The tags are the only colour sentiment gets anywhere: pins and timeline dots
 * are one ink for every note, so nothing here hands a component a colour — it
 * hands it a tag, and the token decides. No new motion; Phosphor icons only;
 * cyan for controls, never for direction; confirms in place, never a dialog;
 * every surface drawn at 390px. And the accounts rule: no answer may tell an
 * address with an account from one without — notes live under `/api/me`, which
 * answers 401 to anyone signed out, whoever they are.
 */

import {
	NOTE_BASES,
	type ApiNote,
	type ApiNoteCreate,
	type ApiNoteIndexRow,
	type ApiNotePatch,
	type NoteBasis
} from '$lib/data/api';
import { InvalidInput } from './account';

/** The longest a note's text may be, in UTF-16 code units — what a textarea's `maxlength` counts. */
export const NOTE_MAX_CHARS = 2_000;
/** How many notes one account may keep on one name. */
export const NOTES_PER_SYMBOL = 100;
/** Meridian's stance words are short (`lean bullish`, `evenly split`); this only bounds garbage. */
export const NOTE_MERIDIAN_MAX_CHARS = 40;

export type NoteTag = 'bullish' | 'neutral' | 'bearish';
/** In the order the buttons are drawn. */
export const NOTE_TAGS = ['bullish', 'neutral', 'bearish'] as const satisfies readonly NoteTag[];

/**
 * A tag, as a whole word. The look-behind keeps `foo#bullish` out; the
 * look-ahead keeps `#bullishness` out. `u` so a letter in any script is a
 * letter on both sides.
 */
const TAG = /(?<![\p{L}\p{N}_])#(bullish|neutral|bearish)(?![\p{L}\p{N}_])/giu;

interface TagMatch {
	start: number;
	end: number;
	tag: NoteTag;
}

/** Every tag in the text, in order. */
function tagsIn(text: string): TagMatch[] {
	const found: TagMatch[] = [];
	for (const m of text.matchAll(TAG)) {
		const start = m.index ?? 0;
		found.push({
			start,
			end: start + m[0].length,
			tag: m[1].toLowerCase() as NoteTag
		});
	}
	return found;
}

/** The tag that counts: the last one. */
function countedTag(text: string): TagMatch | undefined {
	const all = tagsIn(text);
	return all[all.length - 1];
}

/** The note's sentiment: the last of the three tags, any letter case, or `undefined`. */
export function sentimentOf(text: string): NoteTag | undefined {
	return countedTag(text)?.tag;
}

/** How many notes carry each tag. An untagged note is not counted anywhere. */
export function tagCounts(notes: readonly Pick<ApiNote, 'text'>[]): Record<NoteTag, number> {
	const counts: Record<NoteTag, number> = {
		bullish: 0,
		neutral: 0,
		bearish: 0
	};
	for (const note of notes) {
		const tag = sentimentOf(note.text);
		if (tag) counts[tag] += 1;
	}
	return counts;
}

/** Text after an edit, and where the caret goes so it stays where it was. */
export interface TagEdit {
	text: string;
	cursor: number;
}

/**
 * Where a caret ends up after `[start, end)` is replaced by `length` characters.
 * Before the range it does not move; after it, it shifts by the difference;
 * inside it, it stays at the same offset, clamped to the replacement.
 */
function moveCursor(cursor: number, start: number, end: number, length: number): number {
	if (cursor <= start) return cursor;
	if (cursor >= end) return cursor + length - (end - start);
	return start + Math.min(cursor - start, length);
}

/**
 * What a tag button writes.
 *
 * With a counted tag present it is replaced in place — one sentiment a note —
 * and an earlier, superseded tag is left as the plain text it already is.
 * Without one the tag goes at the end, after a space unless the text is empty
 * or already ends in whitespace. `cursor` (default: the end) comes back where
 * it was relative to the words around it, so the caller can restore the caret.
 * Clicking the selected tag again is `removeTag`, which is the caller's call.
 */
export function insertTag(text: string, tag: NoteTag, cursor = text.length): TagEdit {
	const token = `#${tag}`;
	const counted = countedTag(text);
	if (counted) {
		return {
			text: text.slice(0, counted.start) + token + text.slice(counted.end),
			cursor: moveCursor(cursor, counted.start, counted.end, token.length)
		};
	}
	const gap = text.length === 0 || /\s$/.test(text) ? '' : ' ';
	return { text: text + gap + token, cursor: Math.min(cursor, text.length) };
}

/**
 * Takes the counted tag out, with one space beside it so no double space or
 * trailing space is left behind. If an earlier tag was superseded by it, that
 * one counts now — what is coloured is still what is counted.
 */
export function removeTag(text: string, cursor = text.length): TagEdit {
	const counted = countedTag(text);
	if (!counted) return { text, cursor: Math.min(cursor, text.length) };

	let { start, end } = counted;
	if (start > 0 && text[start - 1] === ' ') start -= 1;
	else if (text[end] === ' ') end += 1;

	return {
		text: text.slice(0, start) + text.slice(end),
		cursor: moveCursor(cursor, start, end, 0)
	};
}

/** A run of a note's text: plain, or the counted tag drawn as a token. */
export interface TagSpan {
	start: number;
	end: number;
	text: string;
	tag?: NoteTag;
}

/**
 * The text cut into the runs a component draws, covering all of it, in order.
 * At most one run is a token — the counted tag — so an earlier, superseded tag
 * is plain text. Empty text is no runs.
 */
export function tagSpans(text: string): TagSpan[] {
	if (!text) return [];
	const counted = countedTag(text);
	if (!counted) return [{ start: 0, end: text.length, text }];

	const spans: TagSpan[] = [];
	if (counted.start > 0)
		spans.push({
			start: 0,
			end: counted.start,
			text: text.slice(0, counted.start)
		});
	spans.push({
		start: counted.start,
		end: counted.end,
		text: text.slice(counted.start, counted.end),
		tag: counted.tag
	});
	if (counted.end < text.length)
		spans.push({
			start: counted.end,
			end: text.length,
			text: text.slice(counted.end)
		});
	return spans;
}

/** The move from a note's price to the headline now. `pct` is in percent, as `ApiSnapshot`'s. */
export interface MoveSince {
	change: number;
	pct: number;
}

/**
 * How far the price has moved since the note was written, computed on the
 * client and never stored. Absent when either price is absent — a note saved
 * with no price on screen, or a header with none yet — and never a zero in
 * their place.
 */
export function moveSince(note: Pick<ApiNote, 'price'>, headline: number | undefined): MoveSince | undefined {
	const from = note.price;
	if (!isPrice(from) || !isPrice(headline)) return undefined;
	const change = headline - from;
	const pct = (change / from) * 100;
	// `+ 0` turns a negative zero into a zero, so an unchanged price never reads "−0.00%".
	return { change: change + 0, pct: pct + 0 };
}

const isPrice = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/* ---- Validation the routes call -----------------------------------------
 *
 * Each throws `InvalidInput` naming the field, which the account routes
 * already turn into a 422. Reject, don't default: nothing here trims a note to
 * length, rounds a price or moves a date to today.
 * ----------------------------------------------------------------------- */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A note's text: a string, not blank once trimmed, at most `NOTE_MAX_CHARS`. Kept as written. */
export function assertNoteText(raw: unknown, field = 'text'): string {
	if (typeof raw !== 'string') throw new InvalidInput('Write the note as text', 'note_text_invalid', field);
	if (!raw.trim()) throw new InvalidInput('Write something first', 'note_text_empty', field);
	if (raw.length > NOTE_MAX_CHARS) {
		throw new InvalidInput(
			`A note holds up to ${NOTE_MAX_CHARS.toLocaleString('en-US')} characters`,
			'note_text_too_long',
			field
		);
	}
	return raw;
}

/**
 * The day a note is about: a real `YYYY-MM-DD` calendar date, not after
 * `today` — New York's date, passed in (`domain/extendedBasis.ts`
 * `easternDate`) so the rule is testable. Weekends and holidays are not
 * refused: the server keeps no holiday calendar, and refusing one but not the
 * other would be half a rule. The client sends a session's date.
 */
export function assertNoteAbout(raw: unknown, today: string, field = 'about'): string {
	const m = typeof raw === 'string' ? ISO_DATE.exec(raw) : null;
	if (!m) throw new InvalidInput('Send the date as YYYY-MM-DD', 'note_about_invalid', field);
	const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const date = new Date(Date.UTC(year, month - 1, day));
	if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
		throw new InvalidInput('That is not a date on the calendar', 'note_about_invalid', field);
	}
	const about = m[0];
	if (about > today)
		throw new InvalidInput('A note cannot be about a day that has not happened', 'note_about_future', field);
	return about;
}

/** One of the four bases, exactly. */
export function assertNoteBasis(raw: unknown, field = 'basis'): NoteBasis {
	if (typeof raw === 'string' && (NOTE_BASES as readonly string[]).includes(raw)) return raw as NoteBasis;
	throw new InvalidInput(`Must be one of: ${NOTE_BASES.join(', ')}`, 'note_basis_invalid', field);
}

/** Whether another note fits on a name that already holds `count`. */
export function assertRoomForNote(count: number, field = 'notes'): void {
	if (count >= NOTES_PER_SYMBOL) {
		throw new InvalidInput(`A name holds up to ${NOTES_PER_SYMBOL} notes`, 'notes_full', field);
	}
}

const CREATE_FIELDS = new Set(['text', 'about', 'price', 'basis', 'meridian']);

/**
 * A `POST /api/me/notes/{SYMBOL}` body, checked whole. An unknown field is
 * refused rather than ignored — reject, don't default — and so is a `basis`
 * without a `price`, which would label a figure that is not there. Absent
 * optionals stay absent: `null` is refused, never read as "none".
 */
export function parseNoteCreate(body: unknown, today: string): ApiNoteCreate {
	const input = asObject(body);
	refuseUnknown(input, CREATE_FIELDS);

	const note: ApiNoteCreate = {
		text: assertNoteText(input.text),
		about: assertNoteAbout(input.about, today)
	};

	if (input.price !== undefined) {
		if (!isPrice(input.price)) throw new InvalidInput('A price is a positive number', 'note_price_invalid', 'price');
		note.price = input.price;
	}
	if (input.basis !== undefined) {
		if (note.price === undefined) {
			throw new InvalidInput('A basis describes a price, and none was sent', 'note_basis_without_price', 'basis');
		}
		note.basis = assertNoteBasis(input.basis);
	}
	if (input.meridian !== undefined) {
		const word = typeof input.meridian === 'string' ? input.meridian.trim() : '';
		if (!word || word.length > NOTE_MERIDIAN_MAX_CHARS) {
			throw new InvalidInput("That is not Meridian's stance", 'note_meridian_invalid', 'meridian');
		}
		note.meridian = word;
	}
	return note;
}

/**
 * A `PATCH /api/me/notes/{SYMBOL}/{id}` body: `{ text }` and nothing else.
 * What a note records about its moment — when, which day, the price, the basis,
 * Meridian's stance — is kept as saved, so any of those is a 422 naming it.
 */
export function parseNotePatch(body: unknown): ApiNotePatch {
	const input = asObject(body);
	for (const key of Object.keys(input)) {
		if (key !== 'text') throw new InvalidInput('Only the text of a note can be edited', 'note_field_fixed', key);
	}
	return { text: assertNoteText(input.text) };
}

function asObject(body: unknown): Record<string, unknown> {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		throw new InvalidInput('Send the note as a JSON object', 'note_invalid', 'body');
	}
	return body as Record<string, unknown>;
}

function refuseUnknown(input: Record<string, unknown>, allowed: Set<string>): void {
	for (const key of Object.keys(input)) {
		if (!allowed.has(key)) throw new InvalidInput('That is not a field a note has', 'note_field_unknown', key);
	}
}

/* ---- One name's notes, as stored ----------------------------------------
 *
 * Both account stores keep a name's notes as one array (`design/notes.md`,
 * section 9) and change it with these, so the memory driver and Firestore
 * cannot disagree about the order, the cap or what deleting the last note
 * leaves behind.
 * ----------------------------------------------------------------------- */

/** Newest first by `writtenAt`; an edit does not move a note. A copy, never in place. */
export function newestFirst<T extends Pick<ApiNote, 'writtenAt'>>(notes: readonly T[]): T[] {
	return [...notes].sort((a, b) => b.writtenAt - a.writtenAt);
}

/**
 * A name's notes with `note` added (`expect: 'new'`) or put in place of the
 * one with its id (`'existing'`). `null` when an edit's note is not there —
 * deleted meanwhile — so an edit never brings a deleted note back. Adding
 * past `NOTES_PER_SYMBOL` throws `assertRoomForNote`'s 422.
 */
export function withNote(notes: readonly ApiNote[], note: ApiNote, expect: 'new' | 'existing'): ApiNote[] | null {
	const at = notes.findIndex((n) => n.id === note.id);
	if (expect === 'existing') {
		if (at < 0) return null;
		return newestFirst(notes.map((n, i) => (i === at ? note : n)));
	}
	if (at >= 0) throw new Error(`note ${note.id} already exists`);
	assertRoomForNote(notes.length);
	return newestFirst([note, ...notes]);
}

/** A name's notes without the one with `id`, or `null` when it is not there. Empty means the name has none left. */
export function withoutNote(notes: readonly ApiNote[], id: string): ApiNote[] | null {
	const kept = notes.filter((n) => n.id !== id);
	return kept.length === notes.length ? null : kept;
}

/** A name's row in the notes index: how many, and the newest. `undefined` for none — a name with no notes has no row. */
export function noteIndexRow(symbol: string, notes: readonly ApiNote[]): ApiNoteIndexRow | undefined {
	const latest = newestFirst(notes)[0];
	return latest ? { symbol, count: notes.length, latest } : undefined;
}

/** The index, the name with the newest note first. */
export function sortNoteIndex(rows: readonly ApiNoteIndexRow[]): ApiNoteIndexRow[] {
	return [...rows].sort((a, b) => b.latest.writtenAt - a.latest.writtenAt || a.symbol.localeCompare(b.symbol));
}

/**
 * A stored note read back, or `undefined` for one that is not a note. The
 * Firestore driver reads documents through this so a field written by a later
 * version, or a damaged one, cannot reach the wire; absent optionals stay
 * absent rather than coming back as `null`.
 */
export function noteFromStore(raw: unknown): ApiNote | undefined {
	if (typeof raw !== 'object' || raw === null) return undefined;
	const r = raw as Record<string, unknown>;
	if (typeof r.id !== 'string' || !r.id || typeof r.text !== 'string') return undefined;
	if (typeof r.writtenAt !== 'number' || !Number.isFinite(r.writtenAt)) return undefined;
	if (typeof r.about !== 'string' || !ISO_DATE.test(r.about)) return undefined;

	const note: ApiNote = { id: r.id, text: r.text, writtenAt: r.writtenAt, about: r.about };
	if (isPrice(r.price)) note.price = r.price;
	if (note.price !== undefined && typeof r.basis === 'string' && (NOTE_BASES as readonly string[]).includes(r.basis)) {
		note.basis = r.basis as NoteBasis;
	}
	if (typeof r.meridian === 'string' && r.meridian) note.meridian = r.meridian;
	if (typeof r.editedAt === 'number' && Number.isFinite(r.editedAt)) note.editedAt = r.editedAt;
	return note;
}

/**
 * Where a name opens on its Notes tab: `/terminal/AAPL/notes`, the address
 * form `/terminal/AAPL/earnings` and `/terminal/AAPL/signals` already use for
 * their tabs — a route that selects the tab and hands over to the terminal's
 * own address. One function so the account page's index, the Notes tab (#318)
 * and search's "Your notes" (#320) cannot spell it three ways.
 */
export function notesHref(symbol: string): string {
	return `/terminal/${encodeURIComponent(symbol.trim().toUpperCase())}/notes`;
}
