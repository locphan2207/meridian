import { DRAWER_TABS, type BarRange, type DrawerTab } from '$lib/data/api';

/** The wire's list, re-exported rather than restated — see `DRAWER_TABS`. */
export const TABS = DRAWER_TABS;
export type TabId = DrawerTab;

export const TAB_LABELS: Record<TabId, string> = {
	overview: 'Overview',
	news: 'News',
	signals: 'Signals',
	earnings: 'Earnings',
	ownership: 'Ownership',
	chain: 'Option chain'
};

/** Right-aligned contextual hint in the drawer's tab bar. */
export const TAB_HINTS: Record<TabId, string> = {
	overview: 'Fundamentals',
	news: 'Newest first',
	signals: 'Seven checks and the evidence behind them',
	// No count in the wording, deliberately: how many quarters the upstream
	// carries is a property of the symbol, and a hint that said "four" would be
	// wrong for a name that has only reported twice.
	earnings: 'Recent prints, and how the tape took them',
	// The other half of "who is positioned": Signals reads it from what people
	// say and trade, this from what they filed.
	ownership: 'Who owns it, and who has been trading it',
	chain: 'Strikes, quotes and greeks by expiry'
};

class TerminalState {
	range = $state<BarRange>('3M');
	tab = $state<TabId>('overview');

	/**
	 * The selected expiry as `YYYY-MM-DD`, or nothing for "the nearest".
	 *
	 * It was the literal string `'Aug 21'` — one of a fixed list of display
	 * labels the simulated chain was built around. Real expiries are dates that
	 * change every week, so the selection has to be a date the chain can be
	 * asked for, and "none yet" has to be representable: the tab opens before
	 * anything knows which expiries this symbol lists.
	 */
	expiry = $state<string | undefined>(undefined);
	newsIndex = $state(0);

	/** Design tweak: hides the option chain's greek columns. */
	showGreeks = $state(true);

	/**
	 * Which way the Earnings tab draws its history — the same reported quarters
	 * as a table of columns, or as one bar card per print.
	 *
	 * Bars by default. The tab's question is how the tape took the print, and
	 * that is a shape before it is a figure: four cards left to right are a
	 * direction you read at a glance, where the same twenty numbers in a grid
	 * have to be compared one at a time. The table is still a click away and
	 * still the only view that carries the accounting columns, so nothing is
	 * lost by opening on the reading rather than on the record.
	 *
	 * A view choice rather than a per-symbol one, so it is not reset by
	 * `resetFor()`: someone who reads reactions as bars wants the next symbol as
	 * bars too, the same reasoning that keeps the range chip across a switch.
	 *
	 * Not persisted. `ApiPrefs` carries the choices that decide what the terminal
	 * opens as, and adding a field to the account record is a change to a stored
	 * contract — worth it for the tab you land on, not for which of two renderings
	 * of one panel you last looked at.
	 */
	earningsView = $state<'table' | 'bars'>('bars');

	/**
	 * The Ownership tab's register: insider Form 4s, or the institutional 13F table.
	 *
	 * Held here for the reason `earningsView` is: the drawer mounts tabs with
	 * `{#if}`, so a choice kept in the component dies when the reader leaves the
	 * tab. Not reset by `resetFor()` and not persisted, for the same reasons.
	 */
	ownershipView = $state<'insider' | 'institutional'>('insider');

	/** Insider register only: hide scheduled-plan and non-market rows. Same lifetime as the view. */
	ownershipOpenMarketOnly = $state(false);

	selectTab(tab: TabId): void {
		this.tab = tab;
	}

	/**
	 * Drops the view positions that belong to the symbol being left.
	 *
	 * Called by `selection.select()`, which is the single point every symbol
	 * change passes through. What stays is what the user chose about the *view*
	 * — the range chip and the open tab survive a switch, because someone
	 * reading 1Y charts wants the next symbol on 1Y too.
	 *
	 * What goes is what only made sense for the old symbol:
	 *
	 * `expiry` is a literal `YYYY-MM-DD`, and which dates are listed is a
	 * property of the symbol — AAPL lists weeklies that a thinner name does not.
	 * Carrying the date across meant asking for an expiry the new symbol does
	 * not list. The server falls back to the nearest one, so the rows were
	 * right, but `ContextStrip` highlights the chip matching
	 * `terminal.expiry ?? data.expiry` — and with the stale date held, no chip
	 * matched and the strip drew with nothing selected. `undefined` means "the
	 * nearest", which is what the fallback was returning anyway.
	 *
	 * `newsIndex` goes because with up to forty real items per symbol, carrying
	 * index 30 across a switch lands you in the middle of a list you have not
	 * seen. It was guarded rather than reset back when every symbol had four
	 * hand-written items.
	 */
	resetFor(): void {
		this.expiry = undefined;
		this.newsIndex = 0;
	}
}

export const terminal = new TerminalState();
