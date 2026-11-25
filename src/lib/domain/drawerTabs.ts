/**
 * Which drawer tabs are drawn, and which one is showing.
 *
 * The Option Chain tab is hidden while the chain read for the open name's
 * nearest expiry has failed — feed down, or a refusal — because a tab that can
 * only say "unavailable" is a place to go for nothing (owner, November 2026).
 *
 * - **Only a failure hides it.** Pending shows it, data shows it, and "no
 *   listed options" (a 404, settled empty, no failure) shows it: that one is
 *   an answer about the name, and the sentence stays inside the tab.
 * - **Data in hand wins**, as in `outcome()`: a refresh that failed behind a
 *   chain already drawn does not hide it.
 * - **A retry in flight does not bring it back.** `pending` is deliberately not
 *   read once there is a failure, or the tab would flicker in at every TTL
 *   reload of a feed that is still down; it returns when a read succeeds.
 * - **Only the nearest expiry decides.** A dated read the reader chose later
 *   failing leaves the tab, since the reader is already inside it; the caller
 *   passes `chain.failure(symbol)` with no expiry.
 *
 * `displayed` is derived, never written back: the reader's chosen tab (and so
 * the saved preference) is left alone when one name's chain fails, and the
 * next name with a working chain lands on Option Chain again.
 */
import { outcome, type Failure } from './failure';

export interface DrawerTabInputs<T extends string> {
	tabs: readonly T[];
	/** The reader's chosen tab — `terminal.tab`. */
	selected: T;
	/** Does the nearest-expiry chain read hold a chain. */
	hasChain: boolean;
	/** `chain.failure(symbol)`, nearest expiry. */
	chainFailure: Failure | undefined;
	/** The tab that stands in when the selected one is hidden. */
	fallback: T;
}

export function chainHidden(hasChain: boolean, failure: Failure | undefined): boolean {
	const o = outcome(hasChain, false, failure);
	return o === 'failed' || o === 'refused';
}

export function visibleTabs<T extends string>(
	tabs: readonly T[],
	hasChain: boolean,
	chainFailure: Failure | undefined
): T[] {
	return chainHidden(hasChain, chainFailure) ? tabs.filter((t) => t !== 'chain') : [...tabs];
}

export function displayedTab<T extends string>(i: DrawerTabInputs<T>): T {
	const visible = visibleTabs(i.tabs, i.hasChain, i.chainFailure);
	return visible.includes(i.selected) ? i.selected : i.fallback;
}
