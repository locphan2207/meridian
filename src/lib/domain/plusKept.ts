/**
 * The Notes and watchlist locks (#362; `design/plus.md` §6, canvas screen 6),
 * as pure decisions: which "New list" the switcher offers, and the words of
 * the notes lock in its two states.
 *
 * **Nothing here decides access.** The server trims and refuses
 * (`/api/me/notes` answers 402 or a locked index, `/api/me` answers locked lists);
 * the client draws what came back. The one input that is the plan's rather
 * than a response's is `cap` — `ApiEntitlements.lists`, which is ten while
 * billing is off — so a build that sells nothing never draws a PLUS chip on
 * "New list".
 *
 * **Kept, never deleted.** Lists 3–10 and every note stay in the store when
 * Plus ends (owner, 7 December 2026: "Just keep them. But we will show UI
 * locks"); a locked list is drawn as its name and count, a locked notebook
 * as the lock alone — never a blurred or invented figure.
 */

import { FREE_LISTS, MAX_WATCHLIST, PLUS_LISTS } from './account';
import { dayOf } from './plan';

/* ---- Lists ---------------------------------------------------------------- */

/**
 * What the switcher's "New list" is:
 *
 * - `open` — under the plan's cap: it makes a list.
 * - `plus` — at Free's cap, with room on Plus: it keeps its place with a PLUS
 *   chip, and choosing it opens the reason under it (`NEW_LIST_REASON`).
 * - `full` — at the most any plan keeps: disabled, "10 of 10".
 *
 * `undefined` signed out: there is one list, the browser's, and no switcher.
 * `total` counts the locked lists too, as the server's own cap does.
 */
export type NewListOffer = 'open' | 'plus' | 'full';

export function newListOffer(signedIn: boolean, total: number, cap: number): NewListOffer | undefined {
	if (!signedIn) return undefined;
	if (total < cap) return 'open';
	if (cap < PLUS_LISTS && total < PLUS_LISTS) return 'plus';
	return 'full';
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n: number) => WORDS[n] ?? String(n);

/** The reason under "New list" at Free's cap: the canvas's words, from the caps themselves. */
export const NEW_LIST_REASON = {
	title: `Free keeps ${word(FREE_LISTS)} lists`,
	line: `Plus keeps ${word(PLUS_LISTS)}, each up to ${MAX_WATCHLIST} names. Your ${word(FREE_LISTS)} lists stay as they are.`
} as const;

/** "12 names", "1 name" — a locked list's count, the one thing of it that is shown. */
export function listNames(count: number): string {
	return `${count} ${count === 1 ? 'name' : 'names'}`;
}

/**
 * The lock card a locked list opens: its name and count, never its symbols.
 * `endedOn`, as for `notesLock`, only when the subscription says.
 */
export function lockedListLock(name: string, count: number, endedOn?: string): { question: string; line: string } {
	return {
		question: `${name} is kept`,
		line: endedOn
			? `Saved, not deleted — ${listNames(count)}. Plus ended on ${endedOn}; renew it and the list comes back as it was.`
			: `Saved, not deleted — ${listNames(count)}. Free keeps ${word(FREE_LISTS)} lists; renew Plus and it comes back as it was.`
	};
}

/* ---- Notes ---------------------------------------------------------------- */

/**
 * The notes lock's words — the same for every reader without Plus, whether
 * or not they keep notes on the name (owner, 10 December 2026: the whole
 * feature is locked, so the lock says what Plus holds and nothing of what
 * is kept; the account page lists kept names to delete).
 */
export function notesLock(symbol: string): { question: string; line: string } {
	return {
		question: `Keep a notebook on ${symbol}`,
		line: 'Why you bought, what would change your mind. A private timeline per name, stamped with the price when you wrote it.'
	};
}

/** The day Plus ended, worded as the account page words it, or `undefined` when not known. */
export function endedOn(endedAt: number | undefined, timeZone?: string): string | undefined {
	return endedAt !== undefined && Number.isFinite(endedAt) ? dayOf(endedAt, timeZone) : undefined;
}
