/**
 * What counts as a name, an email, a password, a ticker and a preference.
 *
 * Pure TypeScript over plain arguments, like everything else in this folder —
 * no `fetch`, no cookies, no SvelteKit. The account routes are thin because the
 * judgement lives here, and it lives here because these are the parts worth
 * testing by calling a function rather than by making a request.
 *
 * ## The password rule is the form's rule
 *
 * `AuthForm.svelte` renders "At least 10 characters, one of them not a letter"
 * under the field. That sentence is the specification, and it is enforced in
 * three places that must agree: this function, the hint's green state, and
 * Identity Platform's own password policy. A server that quietly wanted a
 * symbol as well would reject a password the form had just marked as
 * acceptable, and the person typing it would have no way to find out why.
 *
 * `[^\p{L}]` rather than `[^a-zA-Z]`: the second calls every character in a
 * non-Latin password a non-letter and waves ten letters straight through.
 */

import { BAR_RANGES, DRAWER_TABS, VIEWS } from '$lib/data/api';
import type { ApiPrefs, ApiPrefsPatch, DrawerTab } from '$lib/data/api';

/**
 * A rejected input, with enough on it to render.
 *
 * Thrown rather than returned because most of these surface two or three calls
 * deep and every caller does the same thing with them. The route layer turns
 * one into a 422 naming `field`; nothing else catches them.
 *
 * `field` is what the form marks. `code` is what a client branches on, so it
 * never has to match against prose that might be reworded.
 */
export class InvalidInput extends Error {
	code: string;
	field: string | undefined;

	constructor(message: string, code: string, field?: string) {
		super(message);
		this.name = 'InvalidInput';
		this.code = code;
		this.field = field;
	}
}

export const MIN_PASSWORD_LENGTH = 10;
/** Identity Platform's own ceiling. */
export const MAX_PASSWORD_LENGTH = 4096;
export const MAX_NAME_LENGTH = 80;
/** The longest an address can be and still be deliverable, per RFC 5321. */
export const MAX_EMAIL_LENGTH = 254;
/**
 * Every symbol on the rail is a row that polls, so the cap is a real cost.
 *
 * Fifty a list on both plans (owner, 4 December 2026): Plus raises the number
 * of lists, never the size of one.
 */
export const MAX_WATCHLIST = 50;

/**
 * Deliberately not the RFC 5322 grammar, which admits quoted strings, comments
 * and nested parentheses. This asks the only question worth asking of a typed
 * address — local part, `@`, dotted domain — and leaves the rest to Identity
 * Platform, which is the thing that will actually try to mail it.
 */
const EMAIL =
	/^[^\s@,;:<>"'()[\]\\]{1,64}@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

/**
 * Letters with at most one dotted or hyphenated class suffix — `BRK.B`,
 * `RDS-A`. The same pattern `server/respond.ts` uses for query symbols, so a
 * ticker the rail will store is a ticker the market routes will price.
 */
export const SYMBOL = /^[A-Z]{1,6}([.-][A-Z]{1,2})?$/;

/**
 * C0 controls and DEL, as a scan rather than a character class: a literal
 * control character in a regex source is invisible in every editor and diff it
 * passes through, including the one reviewing this file.
 */
function hasControlCharacter(text: string): boolean {
	for (const char of text) {
		const code = char.codePointAt(0) ?? 0;
		if (code < 0x20 || code === 0x7f) return true;
	}
	return false;
}

/**
 * Lower-cased for matching, trimmed, and validated.
 *
 * Only case is folded. Gmail treats `a.b@` and `ab@` as one mailbox and most
 * providers do not, so stripping dots would merge two accounts the rest of the
 * world considers separate people.
 */
export function normaliseEmail(raw: unknown): string {
	if (typeof raw !== 'string' || !raw.trim()) {
		throw new InvalidInput('Enter your email address', 'email_required', 'email');
	}

	const email = raw.trim();
	if (email.length > MAX_EMAIL_LENGTH || !EMAIL.test(email)) {
		throw new InvalidInput('That does not look like an email address', 'email_invalid', 'email');
	}

	return email.toLowerCase();
}

/**
 * A display name, or `undefined` for none. Sign-up does not ask for one, so
 * empty and whitespace-only both mean "no name" — stored absent, never `""`.
 * A name that is given still has to pass every rule below.
 */
export function normaliseName(raw: unknown): string | undefined {
	if (raw === undefined || raw === null) return undefined;
	if (typeof raw !== 'string') {
		throw new InvalidInput(
			'That name contains characters we cannot store',
			'name_invalid',
			'fullName'
		);
	}

	// Collapse runs of whitespace: a name pasted out of a spreadsheet arrives
	// with a tab in it more often than you would think. This also removes the
	// newline that would otherwise be the interesting half of a header
	// injection, which is why the control check below is about the rest.
	const name = raw.replace(/\s+/g, ' ').trim();

	if (!name) return undefined;
	if (name.length > MAX_NAME_LENGTH) {
		throw new InvalidInput(
			`Names are limited to ${MAX_NAME_LENGTH} characters`,
			'name_too_long',
			'fullName'
		);
	}
	if (hasControlCharacter(name)) {
		throw new InvalidInput(
			'That name contains characters we cannot store',
			'name_invalid',
			'fullName'
		);
	}

	return name;
}

/** `normaliseName` for the places a name is still required: renaming, naming a list. */
export function requireName(raw: unknown): string {
	const name = normaliseName(raw);
	if (!name) throw new InvalidInput('Enter your name', 'name_required', 'fullName');
	return name;
}

/** Whether a password satisfies the rule the form states. The hint reads this. */
export function passwordMeetsRule(password: string): boolean {
	return password.length >= MIN_PASSWORD_LENGTH && /[^\p{L}]/u.test(password);
}

/** The same rule, as an assertion, for the server side of the same form. */
export function assertPassword(raw: unknown, field = 'password'): string {
	if (typeof raw !== 'string' || !raw) {
		throw new InvalidInput('Enter a password', 'password_required', field);
	}
	if (raw.length > MAX_PASSWORD_LENGTH) {
		throw new InvalidInput('That password is too long', 'password_too_long', field);
	}
	if (!passwordMeetsRule(raw)) {
		throw new InvalidInput(
			'Use at least 10 characters, one of them not a letter',
			'password_weak',
			field
		);
	}
	return raw;
}

/**
 * Two letters for the avatar: `Ada Lovelace` -> `AL`.
 *
 * Derived rather than stored, so it cannot drift out of step with the name.
 * Without a name it is the first letter of the address (`ada.lovelace@desk.com`
 * -> `A`): an address has no first and last name to take two from.
 */
export function initialsOf(name: string | undefined, fallback = ''): string {
	const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
	const first = words[0];
	if (!first) {
		// `[...s][0]` iterates code points, so a letter outside the BMP survives.
		const letter = [...fallback.trim()][0];
		return letter ? letter.toUpperCase() : '?';
	}

	const last = words.length > 1 ? words[words.length - 1] : undefined;
	const head = [...first][0] ?? '';
	const tail = last ? ([...last][0] ?? '') : '';
	return (head + tail).toUpperCase();
}

/** `' brk.b '` -> `'BRK.B'`. */
export function normaliseSymbol(raw: unknown, field = 'symbol'): string {
	const symbol = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
	if (!SYMBOL.test(symbol)) {
		throw new InvalidInput('That is not a ticker we can store', 'symbol_invalid', field);
	}
	return symbol;
}

/**
 * A whole list: deduplicated, order preserved, capped.
 *
 * Deduplication keeps the *first* occurrence, because the array is an ordering
 * and the first position is the one its owner put it in. One malformed entry
 * rejects the whole write rather than being dropped — storing the rest would
 * leave the client believing it wrote something it did not.
 *
 * What this deliberately does not do is check that a symbol is listed. That
 * answer lives upstream at Nasdaq behind a request that can time out, and a
 * watchlist you cannot edit while a data source is down would be a worse
 * product than one that briefly holds a ticker nobody trades.
 */
export function normaliseSymbols(raw: unknown, field = 'symbols', max = MAX_WATCHLIST): string[] {
	if (!Array.isArray(raw)) {
		throw new InvalidInput('Send the list as an array of symbols', 'symbols_invalid', field);
	}
	if (raw.length > max) {
		// The number is in the sentence rather than "your plan's limit", because a
		// limit can differ by caller (a seed, a list) and a message that made
		// the reader go and look it up would be a worse message.
		throw new InvalidInput(`A watchlist holds up to ${max} symbols`, 'watchlist_full', field);
	}

	const seen = new Set<string>();
	for (const entry of raw) seen.add(normaliseSymbol(entry, field));
	return [...seen];
}

/* ---- Preferences -------------------------------------------------------- */

/** The poll interval's bounds. The floor protects upstreams that publish none. */
export const MIN_REFRESH_SECONDS = 10;
export const MAX_REFRESH_SECONDS = 300;

/**
 * What a new account gets.
 *
 * These mirror the app's own initial state — `terminal.range` opens on `3M`,
 * the 20-day mean on, the feed polling every 20 seconds — so signing up changes
 * nothing about how the terminal behaves. The settings a reader first sees are
 * a description of what they already had.
 *
 * `drawerTab` is kept for the stored records and the validators, but nothing
 * reads or writes it: the drawer always opens on Overview, because a refresh
 * starts the reading over at the fundamentals.
 */
export const DEFAULT_PREFS: Omit<ApiPrefs, 'updatedAt'> = {
	defaultView: 'terminal',
	chartRange: '3M',
	drawerTab: 'overview',
	showMean20: true,
	showMean200: false,
	refreshSeconds: 20
};

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
	if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T;
	throw new InvalidInput(`Must be one of: ${allowed.join(', ')}`, 'pref_invalid', field);
}

function flag(value: unknown, field: string): boolean {
	if (typeof value !== 'boolean') {
		throw new InvalidInput('That setting is either true or false', 'pref_invalid', field);
	}
	return value;
}

const number = (value: unknown, fallback: number): number =>
	typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const knownOr = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
	typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

/**
 * Drawer tabs that no longer exist, and the tab their content moved to.
 *
 * Sentiment was merged into Signals, so a document that stored it should open
 * Signals rather than fall back to Overview — that is where its figures went.
 * The patch path needs the same mapping for a different reader: a browser
 * still running the bundle from before the deploy sends `'sentiment'`, and
 * rejecting it would fail that whole `PATCH` as `pref_invalid`, the range
 * riding in it lost too — the bug `DRAWER_TABS` describes.
 *
 * An alias, not a default. Only the ids listed here are rewritten; anything
 * else unknown still falls back on read and still rejects on write.
 */
const LEGACY_DRAWER_TABS: ReadonlyMap<string, DrawerTab> = new Map([['sentiment', 'signals']]);

const drawerTabAlias = (value: unknown): unknown =>
	typeof value === 'string' ? (LEGACY_DRAWER_TABS.get(value) ?? value) : value;

/**
 * A stored preferences document, as `ApiPrefs`.
 *
 * Read defensively rather than cast: these documents outlive deploys, so a
 * field added in a later version is absent in a document written by an earlier
 * one. Falling back to the default is what makes that a non-event instead of an
 * `undefined` reaching the terminal's range chip.
 *
 * The enumerated fields are checked against their lists, not just for
 * presence, for the mirror-image case: a value an earlier version wrote that
 * this one no longer has — a drawer tab renamed or removed, a range dropped.
 * Passed through, it would select nothing on the tab bar and be rejected by
 * `applyPrefsPatch` on the next write, taking the rest of that write with it.
 */
export function prefsFromStore(data: Record<string, unknown> | undefined, at: number): ApiPrefs {
	const stored = data ?? {};
	const prefs: ApiPrefs = {
		defaultView: knownOr(stored.defaultView, VIEWS, DEFAULT_PREFS.defaultView),
		chartRange: knownOr(stored.chartRange, BAR_RANGES, DEFAULT_PREFS.chartRange),
		drawerTab: knownOr(drawerTabAlias(stored.drawerTab), DRAWER_TABS, DEFAULT_PREFS.drawerTab),
		showMean20: typeof stored.showMean20 === 'boolean' ? stored.showMean20 : DEFAULT_PREFS.showMean20,
		showMean200: typeof stored.showMean200 === 'boolean' ? stored.showMean200 : DEFAULT_PREFS.showMean200,
		refreshSeconds: number(stored.refreshSeconds, DEFAULT_PREFS.refreshSeconds),
		updatedAt: number(stored.updatedAt, at)
	};
	if (typeof stored.defaultSymbol === 'string' && stored.defaultSymbol) {
		prefs.defaultSymbol = stored.defaultSymbol;
	}
	if (typeof stored.activeList === 'string' && LIST_ID.test(stored.activeList)) {
		prefs.activeList = stored.activeList;
	}
	return prefs;
}

/** The chart's two mean toggles — the view choices a signed-out reader keeps in `localStorage`. */
export type ChartMeans = Pick<ApiPrefs, 'showMean20' | 'showMean200'>;

/**
 * The mean toggles as a signed-out browser stored them, read as defensively
 * as a stored account document: anything that is not a stored boolean — no
 * entry, a private window, JSON from some other version — is the default for
 * that toggle, never an error and never `undefined` reaching the toolbar.
 */
export function chartMeansFromLocal(raw: string | null | undefined): ChartMeans {
	let stored: Record<string, unknown> = {};
	try {
		const parsed: unknown = raw ? JSON.parse(raw) : {};
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			stored = parsed as Record<string, unknown>;
		}
	} catch {
		// Unreadable is the same as absent.
	}
	return {
		showMean20: typeof stored.showMean20 === 'boolean' ? stored.showMean20 : DEFAULT_PREFS.showMean20,
		showMean200: typeof stored.showMean200 === 'boolean' ? stored.showMean200 : DEFAULT_PREFS.showMean200
	};
}

/**
 * Applies a patch, validating only the keys it carries.
 *
 * The distinction that matters is between a key that is **absent** and one that
 * is explicitly `null`: absent means "leave it", and `null` on `defaultSymbol`
 * means "there is none". Without the second there would be no way to unpin a
 * symbol, since the empty string is not a value this contract admits.
 *
 * A key this contract does not carry is ignored, as it always was. That now
 * includes `showGreeks`, which left with the chain's greeks (26 November
 * 2026): a tab still running the bundle from before the deploy sends it, and
 * rejecting it would lose the range riding in the same `PATCH`.
 */
export function applyPrefsPatch(
	current: Omit<ApiPrefs, 'updatedAt'>,
	patch: ApiPrefsPatch
): Omit<ApiPrefs, 'updatedAt'> {
	const next = { ...current };

	if ('defaultView' in patch) next.defaultView = oneOf(patch.defaultView, VIEWS, 'defaultView');
	if ('chartRange' in patch) next.chartRange = oneOf(patch.chartRange, BAR_RANGES, 'chartRange');
	if ('drawerTab' in patch) {
		next.drawerTab = oneOf(drawerTabAlias(patch.drawerTab), DRAWER_TABS, 'drawerTab');
	}
	if ('showMean20' in patch) next.showMean20 = flag(patch.showMean20, 'showMean20');
	if ('showMean200' in patch) next.showMean200 = flag(patch.showMean200, 'showMean200');

	if ('defaultSymbol' in patch) {
		const raw = patch.defaultSymbol;
		if (raw === null || raw === '') delete next.defaultSymbol;
		else next.defaultSymbol = normaliseSymbol(raw, 'defaultSymbol');
	}

	if ('activeList' in patch) {
		// Shape only: whether the list still exists is answered on read, by
		// `activeListOf`, since another tab can delete it after this is stored.
		const raw = patch.activeList;
		if (raw === null || raw === '') delete next.activeList;
		else if (typeof raw === 'string' && LIST_ID.test(raw)) next.activeList = raw;
		else throw new InvalidInput('That is not a list id', 'pref_invalid', 'activeList');
	}

	if ('refreshSeconds' in patch) {
		const seconds = patch.refreshSeconds;
		if (
			typeof seconds !== 'number' ||
			!Number.isInteger(seconds) ||
			seconds < MIN_REFRESH_SECONDS ||
			seconds > MAX_REFRESH_SECONDS
		) {
			// Clamping silently would be the friendlier-looking choice and the
			// wrong one: the screen would show 10 after someone typed 2, with no
			// account of what became of their number.
			throw new InvalidInput(
				`Refresh every ${MIN_REFRESH_SECONDS}–${MAX_REFRESH_SECONDS} seconds`,
				'pref_invalid',
				'refreshSeconds'
			);
		}
		next.refreshSeconds = seconds;
	}

	return next;
}

/**
 * The watchlist a new account starts from, out of this browser's list.
 *
 * Accounts are not merged (owner, 30 November 2026): signing in shows the
 * account's own list and leaves the browser's alone. The one moment the
 * browser's list crosses over is sign-up, where it becomes the new account's
 * first list — curating names before making an account should not be lost
 * by making one.
 *
 * Unlike `normaliseSymbols`, nothing here rejects: the list comes from
 * `localStorage`, which a reader can hand-edit, and a sign-up must not fail
 * over one stale entry. A malformed entry is dropped, the first occurrence of
 * a repeat is kept (the array is an order), and the list is cut at `max`.
 * Anything that is not an array is no list at all — `[]`, which the server
 * reads as "seed from the tape".
 */
export function seedList(raw: unknown, max = MAX_WATCHLIST): string[] {
	if (!Array.isArray(raw)) return [];
	const seen = new Set<string>();
	for (const entry of raw) {
		if (seen.size >= max) break;
		if (typeof entry !== 'string') continue;
		const symbol = entry.trim().toUpperCase();
		if (SYMBOL.test(symbol)) seen.add(symbol);
	}
	return [...seen];
}

/**
 * The symbol a signed-in account opens the terminal on, or nothing when the
 * account has no opinion.
 *
 * The whole precedence, of which this is the account's half:
 *
 * 1. A symbol in the URL, or one the reader picked in this page load. Neither
 *    reaches this function — `selection.chosen` is what keeps them out of its
 *    way.
 * 2. `prefs.defaultSymbol`, the pinned choice `ApiPrefs` documents.
 * 3. The first symbol on the account's watchlist.
 * 4. Nothing — an empty list, or no account — and the terminal keeps the
 *    symbol it already holds.
 *
 * `undefined` rather than a fallback ticker, so the caller cannot mistake
 * "this account has no opinion" for "this account chose NVDA".
 */
export function openingSymbol(
	prefs: Pick<ApiPrefs, 'defaultSymbol'>,
	list: readonly string[]
): string | undefined {
	return prefs.defaultSymbol || list[0] || undefined;
}

/* ---- Re-authentication (Decision 7) -------------------------------------- */

/**
 * How old a session's sign-in may be before a sensitive change — the
 * password (#327), the email (#328) — asks for the current password again:
 * ten minutes, the owner's choice of 1 December 2026.
 *
 * One constant for both changes, so they cannot drift apart. A sign-in this
 * recent is a reader who just typed the password; one older is a browser
 * someone may have walked away from.
 */
export const REAUTH_AFTER_MS = 10 * 60_000;

/**
 * Whether a change must first prove the current password: the session's
 * sign-in (`Session.authAt`, epoch ms) is more than `REAUTH_AFTER_MS` old.
 * Exactly ten minutes is still inside. A sign-in time that is not a number,
 * or is in the future by a clock's disagreement, is never trusted to skip it.
 */
export function reauthDue(authAt: number, now: number): boolean {
	if (!Number.isFinite(authAt) || authAt <= 0 || authAt > now) return true;
	return now - authAt > REAUTH_AFTER_MS;
}

/**
 * Slack in reading a session's lifetime: its expiry is stamped when the
 * cookie is minted, a moment after the sign-in it measures from, so a one-day
 * session measures a day and a few milliseconds. Lifetimes are whole days
 * (`SESSION_DAYS`), so an hour tells them apart with room.
 */
const LIFETIME_SLACK_MS = 60 * 60_000;

/**
 * Whether a session was minted as a "Keep me signed in" one, read from its
 * own lifetime: from its sign-in to its expiry, longer than the short
 * session's. A password change re-mints this browser's session and keeps the
 * reader's choice; a session whose expiry is unknown is taken as the short
 * kind, the one that forgets sooner.
 */
export function sessionWasRemembered(
	authAt: number,
	endsAt: number | undefined,
	shortSessionMs: number
): boolean {
	if (endsAt === undefined || !Number.isFinite(endsAt)) return false;
	return endsAt - authAt > shortSessionMs + LIFETIME_SLACK_MS;
}

/* ---- Lists (#317) --------------------------------------------------------- */

/**
 * How many watchlists an account may keep open: two on Free, ten on Plus
 * (owner, 4 December 2026; `entitlements` in `domain/billing.ts` reads both).
 *
 * Enforced by the store inside its write, against the plan's figure, and
 * mirrored by the rail's switcher ("New list · 2 of 2"). Lists past the
 * plan's cap that an account kept from Plus are not deleted — they are
 * locked (`openLists`).
 */
export const FREE_LISTS = 2;
export const PLUS_LISTS = 10;

/** The rename field's limit, as the design draws it ("40 characters"). */
export const MAX_LIST_NAME = 40;

/**
 * A list id as the server sets it: the first list's `watchlist`, or a short
 * random token. Lower-case letters, digits and hyphens, so an id is safe in a
 * path segment and a Firestore document name without escaping.
 */
export const LIST_ID = /^[a-z0-9-]{1,40}$/;

/** A list's name: whitespace collapsed, not blank, at most `MAX_LIST_NAME`. */
export function normaliseListName(raw: unknown, field = 'name'): string {
	const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
	if (!name) throw new InvalidInput('Name the list', 'list_name_required', field);
	if ([...name].length > MAX_LIST_NAME) {
		throw new InvalidInput(
			`List names are limited to ${MAX_LIST_NAME} characters`,
			'list_name_too_long',
			field
		);
	}
	if (hasControlCharacter(name)) {
		throw new InvalidInput('That name contains characters we cannot store', 'list_name_invalid', field);
	}
	return name;
}

/** Whether one more list fits. The switcher's "New list" reads this. */
export function canAddList(count: number, max = FREE_LISTS): boolean {
	return count < max;
}

/**
 * Refuses a create past the cap. Thrown by the stores inside their write, so
 * two tabs creating at once cannot both pass on a stale count.
 */
export function assertRoomForList(count: number, max = FREE_LISTS): void {
	if (!canAddList(count, max)) {
		throw new InvalidInput(`You can keep up to ${max} watchlists`, 'lists_full', 'lists');
	}
}

/**
 * An account always has a list to add to, so the last one is never deleted —
 * the rail draws no delete icon on it, and the server refuses it the same way.
 */
export function canDeleteList(count: number): boolean {
	return count > 1;
}

export function assertNotLastList(count: number): void {
	if (!canDeleteList(count)) {
		throw new InvalidInput('Your last watchlist cannot be deleted', 'list_last', 'id');
	}
}

/**
 * The list the rail shows: `prefs.activeList` when the account still has it,
 * else the first. `undefined` only for an account with no lists, which the
 * store never writes.
 *
 * Callers pass the **open** lists (`openLists`), so a `prefs.activeList`
 * naming a list locked after Plus ended reads as the first open one — and
 * `prefs.activeList` is not rewritten, so renewing returns the reader to it.
 */
export function activeListOf<L extends { id: string }>(
	prefs: Pick<ApiPrefs, 'activeList'>,
	lists: readonly L[]
): L | undefined {
	return lists.find((list) => list.id === prefs.activeList) ?? lists[0];
}

/**
 * A new list's first name, before its owner types one: "List 2", or the next
 * number no list is already called. The switcher opens it straight into the
 * rename field.
 */
export function nextListName(lists: readonly { name: string }[]): string {
	const taken = new Set(lists.map((list) => list.name.toLowerCase()));
	let n = lists.length + 1;
	while (taken.has(`list ${n}`)) n++;
	return `List ${n}`;
}

/**
 * How the rail's adds name a list: "Keep on Semis". The first list's stored
 * name, "Watchlist", reads as the common noun it was before there were two.
 */
export function listPhrase(name: string): string {
	return name === 'Watchlist' ? 'watchlist' : name;
}
