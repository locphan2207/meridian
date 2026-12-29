import { DRAWER_TABS, type BarRange, type DrawerTab } from '$lib/data/api';
import { DEFAULT_PREFS } from '$lib/domain/account';
import { rangeMetricFor, tabMetricFor } from '$lib/domain/metricsClient';
import { metrics } from './metrics.svelte';

/** The wire's list, re-exported rather than restated — see `DRAWER_TABS`. */
export const TABS = DRAWER_TABS;
export type TabId = DrawerTab;

export const TAB_LABELS: Record<TabId, string> = {
	overview: 'Overview',
	signals: 'Signals',
	news: 'News',
	earnings: 'Earnings',
	ownership: 'Ownership',
	chain: 'Option chain',
	notes: 'Notes'
};

/** Right-aligned contextual hint in the drawer's tab bar. */
export const TAB_HINTS: Record<TabId, string> = {
	overview: 'Fundamentals',
	// No count either: the bars beside it already say how many there are.
	signals: 'Each check and the evidence behind it',
	news: 'Headlines, newest first',
	// No count in the wording, deliberately: how many quarters the upstream
	// carries is a property of the symbol, and a hint that said "four" would be
	// wrong for a name that has only reported twice.
	earnings: 'Recent prints, and how the tape took them',
	// The other half of "who is positioned": Signals reads it from what people
	// say and trade, this from what they filed.
	ownership: 'Who owns it, and who has been trading it',
	chain: 'Strikes, quotes and open interest by expiry',
	// The drawer adds " · AAPL", always: who can read these is the point.
	notes: 'Private to you'
};

class TerminalState {
	range = $state<BarRange>('3M');
	/**
	 * Always `overview` on a page load, signed in or not — it is not restored
	 * from the account. A refresh starts the reading over at the fundamentals.
	 */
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

	/**
	 * The chart's dashed mean overlays (#205), drawn on the daily ranges: the
	 * 20-day and 200-day means the two trend checks judge the price against.
	 * View choices like the range — kept across a symbol switch, written back
	 * to the account signed in and to `localStorage` signed out
	 * (`session.svelte.ts`). The defaults are `DEFAULT_PREFS`'s.
	 */
	showMean20 = $state(DEFAULT_PREFS.showMean20);
	showMean200 = $state(DEFAULT_PREFS.showMean200);

	/**
	 * Whether the chart draws the reader's notes as pins (#319), the toolbar's
	 * Notes chip. On by default and held for this visit only, not written back:
	 * a pin is the reader's own writing, so drawing it is the default, and the
	 * chip is for clearing the line for a moment. Saving it would make it a
	 * preference in `ApiPrefs`, which nothing has asked for.
	 */
	showNotes = $state(true);

	/**
	 * Which way the Earnings tab draws its history — the same reported quarters
	 * as a table of columns, or as one bar card per print. The latest filed
	 * quarter's income statement is not a third choice here: it is a different
	 * read (the SEC's, not the print's) and has a section of its own under the
	 * history, drawn whichever way this is set.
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
	 * contract — not worth it for which of two renderings of one panel you last
	 * looked at.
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

	selectTab(tab: TabId, opts?: { track?: boolean }): void {
		if (tab === this.tab) return;
		this.tab = tab;
		if (opts?.track !== false) metrics.track(tabMetricFor(tab));
	}

	selectRange(range: BarRange): void {
		if (range === this.range) return;
		this.range = range;
		metrics.track(rangeMetricFor(range));
	}

	toggleMean(id: 'mean20' | 'mean200'): void {
		if (id === 'mean20') this.showMean20 = !this.showMean20;
		else this.showMean200 = !this.showMean200;
		metrics.track('chart.overlay_toggle');
	}

	toggleNotes(): void {
		this.showNotes = !this.showNotes;
		metrics.track('chart.overlay_toggle');
	}

	setEarningsView(view: 'table' | 'bars'): void {
		if (view === this.earningsView) return;
		this.earningsView = view;
		metrics.track(view === 'bars' ? 'earnings.view_bars' : 'earnings.view_table');
	}

	setOwnershipView(view: 'insider' | 'institutional'): void {
		if (view === this.ownershipView) return;
		this.ownershipView = view;
		metrics.track(view === 'insider' ? 'ownership.view_insider' : 'ownership.view_institutional');
	}

	setOwnershipOpenMarketOnly(only: boolean): void {
		if (only === this.ownershipOpenMarketOnly) return;
		this.ownershipOpenMarketOnly = only;
		if (only) metrics.track('ownership.open_market_only');
	}

	setExpiry(date: string): void {
		this.expiry = date;
		metrics.track('chain.expiry_change');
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
	 */
	resetFor(): void {
		this.expiry = undefined;
	}
}

export const terminal = new TerminalState();
