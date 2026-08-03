import type { Range } from '$lib/domain/series';

export const TABS = ['overview', 'signals', 'sentiment', 'chain', 'news'] as const;
export type TabId = (typeof TABS)[number];

export const TAB_LABELS: Record<TabId, string> = {
	overview: 'Overview',
	signals: 'Signals',
	sentiment: 'Sentiment',
	chain: 'Option chain',
	news: 'News'
};

/** Right-aligned contextual hint in the drawer's tab bar. */
export const TAB_HINTS: Record<TabId, string> = {
	overview: 'Fundamentals and coverage',
	signals: 'Seven checks, refreshed each tick',
	sentiment: 'Coverage, crowd and positioning',
	chain: 'Click a bid to sell, an ask to buy · max four legs',
	news: 'Newest first'
};

class TerminalState {
	range = $state<Range>('3M');
	tab = $state<TabId>('overview');
	expiry = $state('Aug 21');
	newsIndex = $state(0);

	/** Design tweak: hides the option chain's greek columns. */
	showGreeks = $state(true);

	selectTab(tab: TabId): void {
		this.tab = tab;
	}
}

export const terminal = new TerminalState();
