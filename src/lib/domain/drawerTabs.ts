/**
 * Which drawer tabs are drawn, and which one is showing.
 *
 * The Option Chain tab is shown only while the chain read for the open name's
 * nearest expiry is pending, or once it has returned a chain. A read that
 * settled with none — the feed down, a refusal, or the route's 404 for a name
 * with no listed options — hides it, because a tab that can only say
 * "unavailable" or "no listed options" is a place to go for nothing (owner,
 * 25 November 2026; the 404 was added to the failures the same day).
 *
 * - **Settled with nothing is hidden, whatever the reason.** The caller needs
 *   no failure and no "no options" distinction: both leave `settled` true and
 *   no chain, and that is the whole test.
 * - **Data in hand wins**: a refresh that failed behind a chain already drawn
 *   does not hide it.
 * - **A retry in flight does not bring it back.** `pending` is deliberately not
 *   an input: the tab would flicker in at every TTL reload of a feed that is
 *   still down. It returns when a read succeeds. A name not asked about yet is
 *   not settled, so it is shown until its first answer.
 * - **Only the nearest expiry decides.** A dated read the reader chose later
 *   failing leaves the tab, since the reader is already inside it; the caller
 *   passes `chain.get/settled(symbol)` with no expiry.
 *
 * `displayed` is derived, never written back: the reader's chosen tab (and so
 * the saved preference) is left alone when one name's chain is absent, and the
 * next name with a chain lands on Option Chain again.
 */

export interface DrawerTabInputs<T extends string> {
	tabs: readonly T[];
	/** The reader's chosen tab — `terminal.tab`. */
	selected: T;
	/** Does the nearest-expiry chain read hold a chain. */
	hasChain: boolean;
	/** Has that read settled — answered, failed or refused. */
	settled: boolean;
	/** The tab that stands in when the selected one is hidden. */
	fallback: T;
}

export function chainHidden(hasChain: boolean, settled: boolean): boolean {
	return !hasChain && settled;
}

export function visibleTabs<T extends string>(
	tabs: readonly T[],
	hasChain: boolean,
	settled: boolean
): T[] {
	return chainHidden(hasChain, settled) ? tabs.filter((t) => t !== 'chain') : [...tabs];
}

export function displayedTab<T extends string>(i: DrawerTabInputs<T>): T {
	const visible = visibleTabs(i.tabs, i.hasChain, i.settled);
	return visible.includes(i.selected) ? i.selected : i.fallback;
}

/*
 * ---- The Notes tab's link ------------------------------------------------
 *
 * `notesHref` (`domain/notesLink.ts`) writes `/terminal/AAPL?tab=notes`, with
 * `&note=<id>` to highlight one note — from search's "Your notes" group, the
 * account page's index and a pin's "Open in Notes". The terminal reads it here
 * once, selects the tab, and then takes the two parameters back out of the
 * address (`withoutNotesLink`), so a reload does not land highlighted again.
 *
 * Only `tab=notes` is a link: the other tabs have no address, and a `tab` this
 * does not know is left in the URL untouched rather than read as anything.
 */

/** What `?tab=notes&note=<id>` asks for. `note` is absent when none, or none well-formed, is named. */
export interface NotesLink {
	note?: string;
}

/** A note id as the server writes them (a UUID), bounded so a pasted URL cannot carry anything else. */
const NOTE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The Notes tab's link in a query string, or `undefined` when the URL is not one. */
export function notesLinkOf(search: URLSearchParams | string): NotesLink | undefined {
	const query = typeof search === 'string' ? new URLSearchParams(search) : search;
	if (query.get('tab') !== 'notes') return undefined;
	const note = query.get('note') ?? '';
	return NOTE_ID.test(note) ? { note } : {};
}

/**
 * The address with the link's two parameters taken out — `tab` and `note` —
 * and everything else kept, hash included: the path the reader is on, as
 * `replaceState` takes it.
 */
export function withoutNotesLink(url: URL): string {
	const query = new URLSearchParams(url.search);
	query.delete('tab');
	query.delete('note');
	const rest = query.toString();
	return `${url.pathname}${rest ? `?${rest}` : ''}${url.hash}`;
}
