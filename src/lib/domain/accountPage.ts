/**
 * The account page's rules, pure (design/account.md §2–§7, §10).
 *
 * Everything the page decides that is not drawing: which section a hash names,
 * the session's "signed in … · ends …" line, what a delete erases, whether the
 * typed email confirms it, the preferences a reset returns to, where a sign-in
 * may send the reader back to, and the ⌘ , shortcut. Kept here, beside
 * `account.ts` rather than in it, because that file's merge and seed code is
 * another task's and this one only reads its defaults.
 */

import type { ApiList, ApiPrefs, ApiPrefsPatch } from '$lib/data/api';
import { DEFAULT_PREFS } from './account';
import { sentimentOf, type NoteTag } from './notes';
import { readerClock } from './format';

/* ---- Sections ------------------------------------------------------------ */

export const ACCOUNT_SECTIONS = [
	{ id: 'profile', label: 'Profile' },
	{ id: 'security', label: 'Security' },
	{ id: 'preferences', label: 'Preferences' },
	{ id: 'lists', label: 'Lists and notes' },
	/* Only while billing is on (#365): the page leaves it out otherwise. */
	{ id: 'billing', label: 'Plan & billing' },
	{ id: 'data', label: 'Your data' }
] as const;

export type AccountSection = (typeof ACCOUNT_SECTIONS)[number]['id'];

/**
 * The sections this build draws: Plan & billing only while billing is on
 * (#365), so with it off the page and its links are exactly as before.
 */
export function accountSections(billable = false): readonly (typeof ACCOUNT_SECTIONS)[number][] {
	return billable ? ACCOUNT_SECTIONS : ACCOUNT_SECTIONS.filter((s) => s.id !== 'billing');
}

/** `#security` → `security`; anything that is not a drawn section is Profile, the first. */
export function sectionFromHash(hash: string | null | undefined, billable = false): AccountSection {
	const id = (hash ?? '').replace(/^#/, '');
	return accountSections(billable).find((s) => s.id === id)?.id ?? 'profile';
}

/* ---- Dates on the reader's clock ----------------------------------------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-11-03` → `Nov 3`, with `, 2026` when asked. */
function dayWords(isoDate: string, withYear: boolean): string {
	const [y, m, d] = isoDate.split('-').map(Number);
	return `${MONTHS[m - 1]} ${d}${withYear ? `, ${y}` : ''}`;
}

/** `21:14` → `9:14 PM`. */
function twelveHour(minutes: number): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Nov 3, 2026": the account's creation, on the reader's calendar. */
export function memberSince(createdAt: number, timeZone?: string): string {
	return dayWords(readerClock(createdAt, timeZone).date, true);
}

/**
 * "Signed in Nov 28, 9:14 PM PST" and "ends Dec 3", from `ApiUser.authAt` and
 * `ApiUser.sessionEndsAt`.
 *
 * The end is the verified cookie's own expiry, never the sign-in plus an
 * assumed lifetime: a sign-in without "Keep me signed in" lasts a day, and
 * the server's lifetime is configurable. Absent, the line says when the
 * session began and nothing about when it ends.
 *
 * Every time is the reader's clock (CLAUDE.md, Provenance). The year is said
 * only when either date is not in the reader's current year.
 */
export function sessionLine(
	authAt: number,
	endsAt: number | undefined,
	now: number = Date.now(),
	timeZone?: string
): { signedIn: string; ends?: string } {
	const at = readerClock(authAt, timeZone);
	const year = readerClock(now, timeZone).date.slice(0, 4);
	const signedIn = `Signed in ${dayWords(at.date, at.date.slice(0, 4) !== year)}, ${twelveHour(at.minutes)} ${at.zone}`;
	if (endsAt === undefined || !Number.isFinite(endsAt)) return { signedIn };
	const end = readerClock(endsAt, timeZone);
	return { signedIn, ends: `ends ${dayWords(end.date, end.date.slice(0, 4) !== year)}` };
}

/* ---- Password ------------------------------------------------------------ */

/**
 * The window around the account's creation in which Identity Platform's
 * `passwordUpdatedAt` is still the password the account was created with.
 *
 * The two are not one stamp. Identity Platform stamps the password when it
 * handles the sign-up; `ApiUser.createdAt` is written by our store after that
 * answer and a second call that names the account have both come back — so
 * the password's time is *before* the creation by those round trips, up to
 * twenty seconds with both at their ten-second timeout. A change can only come
 * after the creation, by at least a sign-up's answer, a page load and a typed
 * password, so two seconds after allows for the two servers' clocks and no
 * more. A symmetric minute was tried first and said "Never changed" about a
 * password changed thirty seconds after sign-up.
 */
export const NEVER_CHANGED_BEFORE_MS = 20_000;
export const NEVER_CHANGED_AFTER_MS = 2_000;

/**
 * The Password row's value line: "Changed Oct 31, 2026" on the reader's
 * calendar, "Never changed" while the password is the one the account was
 * created with, and an em dash when Identity Platform did not say.
 */
export function passwordLine(
	passwordUpdatedAt: number | undefined,
	createdAt: number,
	timeZone?: string
): string {
	if (passwordUpdatedAt === undefined || !Number.isFinite(passwordUpdatedAt)) return '—';
	const offset = passwordUpdatedAt - createdAt;
	if (offset >= -NEVER_CHANGED_BEFORE_MS && offset <= NEVER_CHANGED_AFTER_MS) return 'Never changed';
	return `Changed ${dayWords(readerClock(passwordUpdatedAt, timeZone).date, true)}`;
}

/* ---- Delete -------------------------------------------------------------- */

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What a delete erases, counted from what exists: "1 watchlist, 14 names · your
 * preferences and sign-in". Notes join the line when there is a store for them.
 */
export function erasedLine(lists: readonly Pick<ApiList, 'symbols'>[]): string {
	const names = lists.reduce((sum, list) => sum + list.symbols.length, 0);
	const parts: string[] = [];
	if (lists.length > 0) {
		parts.push(`${count(lists.length, 'watchlist', 'watchlists')}, ${count(names, 'name', 'names')}`);
	}
	parts.push('your preferences and sign-in');
	return parts.join(' · ');
}

/**
 * Whether the typed address confirms a delete (Decision 9): the account's own
 * email, trimmed and in any case. An empty field never matches, even against an
 * empty address.
 */
export function confirmsEmail(typed: string, email: string): boolean {
	const a = typed.trim().toLowerCase();
	return a.length > 0 && a === email.trim().toLowerCase();
}

/* ---- Preferences --------------------------------------------------------- */

/** The four preferences the page shows, as they stand. */
export type ShownPrefs = Pick<ApiPrefs, 'defaultView' | 'chartRange' | 'showMean20' | 'showMean200'>;

/** "Reset to Meridian's defaults": the patch that puts the four back. */
export function defaultsPatch(): Required<Pick<ApiPrefsPatch, keyof ShownPrefs>> {
	return {
		defaultView: DEFAULT_PREFS.defaultView,
		chartRange: DEFAULT_PREFS.chartRange,
		showMean20: DEFAULT_PREFS.showMean20,
		showMean200: DEFAULT_PREFS.showMean200
	};
}

/** True when the four already are the defaults, so the reset has nothing to do. */
export function atDefaults(prefs: ShownPrefs): boolean {
	const d = defaultsPatch();
	return (
		prefs.defaultView === d.defaultView &&
		prefs.chartRange === d.chartRange &&
		prefs.showMean20 === d.showMean20 &&
		prefs.showMean200 === d.showMean200
	);
}

/* ---- Navigation ---------------------------------------------------------- */

/**
 * Where a sign-in may return to: a path on this origin, and nothing else.
 *
 * `//evil.example` and `/\evil.example` are paths to a browser's parser and
 * hosts to its navigation, so both are refused, as is anything with a scheme.
 */
export function safeReturn(next: string | null | undefined): string | undefined {
	if (!next || !next.startsWith('/')) return undefined;
	if (next.startsWith('//') || next.startsWith('/\\')) return undefined;
	if (/[\u0000-\u001f]/.test(next)) return undefined;
	return next;
}

/** The sign-in URL that comes back to `here` after. */
export function signInReturning(here: string): string {
	return `/signin?next=${encodeURIComponent(here)}`;
}

/* ---- ⌘ , ----------------------------------------------------------------- */

/** Whether the platform string reads as a Mac (or an iPad, which takes ⌘). */
export function isApplePlatform(platform: string | undefined): boolean {
	return /mac|iphone|ipad|ipod/i.test(platform ?? '');
}

/** The menu item's hint: "⌘ ," on a Mac, "Ctrl ," elsewhere (Decision 11). */
export function settingsHint(platform: string | undefined): string {
	return isApplePlatform(platform) ? '⌘ ,' : 'Ctrl ,';
}

/**
 * Whether a keydown is the settings shortcut: ⌘ , on a Mac and Ctrl , off one,
 * with no other modifier, so Ctrl-⌘-, or a shifted `<` is not it.
 */
export function isSettingsShortcut(
	event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
	platform: string | undefined
): boolean {
	if (event.key !== ',' || event.altKey || event.shiftKey) return false;
	return isApplePlatform(platform)
		? event.metaKey && !event.ctrlKey
		: event.ctrlKey && !event.metaKey;
}

/* ---- Lists and notes (§6) ------------------------------------------------ */

/** A list's count: "No names", "1 name", "14 names". */
export function namesCount(n: number): string {
	return n === 0 ? 'No names' : count(n, 'name', 'names');
}

/** A name's notes: "1 note", "3 notes". A name in the index has at least one. */
export function notesCount(n: number): string {
	return count(n, 'note', 'notes');
}

/**
 * The notes index row's line: the latest note's first line that has words on
 * it, trimmed, and its counted tag.
 *
 * The tag that counts is the last in the whole note (`sentimentOf`), which may
 * sit on a later line. When it is on the first line the line is drawn as it
 * is, with that tag as its token; when it is not, `tag` names it so the row
 * can draw the token after the line — and the line is then drawn plain,
 * because any tag on it was superseded, and only what is counted is coloured.
 */
export interface NotePreview {
	line: string;
	/** The counted tag when it is not on `line`, to draw after it. */
	tag?: NoteTag;
}

export function notePreview(text: string): NotePreview {
	const lines = text.split(/\r\n|\r|\n/);
	const at = lines.findIndex((l) => l.trim() !== '');
	const line = at === -1 ? '' : lines[at].trim();
	const tag = sentimentOf(text);
	if (!tag) return { line };
	const onLine = sentimentOf(line) !== undefined && lines.slice(at + 1).every((l) => sentimentOf(l) === undefined);
	return onLine ? { line } : { line, tag };
}

/**
 * The day a note was written, on the reader's calendar: "Nov 28", with the
 * year when it is not the reader's current one.
 */
export function writtenDay(writtenAt: number, now: number = Date.now(), timeZone?: string): string {
	const day = readerClock(writtenAt, timeZone).date;
	return dayWords(day, day.slice(0, 4) !== readerClock(now, timeZone).date.slice(0, 4));
}
