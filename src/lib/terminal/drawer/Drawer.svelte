<script lang="ts">
	import { TABS, TAB_HINTS, TAB_LABELS, terminal, type TabId } from '$lib/state/terminal.svelte';
	import OverviewTab from './OverviewTab.svelte';
	import SignalsTab from './SignalsTab.svelte';
	import OwnershipTab from './OwnershipTab.svelte';
	import EarningsTab from './EarningsTab.svelte';
	import NewsTab from './NewsTab.svelte';
	import OptionChainTab from './chain/OptionChainTab.svelte';
	import type { SymbolView } from '$lib/data/view';
	import type { Check } from '$lib/domain/checks';
	import type { QuoteView } from '$lib/domain/quote';
	import { sentiment } from '$lib/domain/sentiment';
	import type { Read } from '$lib/domain/theRead';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import { crowd } from '$lib/state/crowd.svelte';
	import { social } from '$lib/state/social.svelte';
	import { tape } from '$lib/state/tape.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		record: CompanyRecord;
		/**
		 * The header's formatted quote, handed on so Overview's phone-only
		 * Session block draws the strip's own cells rather than formatting the
		 * same five figures a second time.
		 */
		quote: QuoteView;
		checks: Check[];
		read: Read;
		/**
		 * The checks are still waiting on their inputs.
		 *
		 * Computed on the terminal page and passed down rather than worked out
		 * here, so the signal board and the conviction meter cannot disagree about
		 * whether the same eleven checks have loaded.
		 */
		boardPending: boolean;
		/**
		 * Below 1600 the right rail collapses. It adds no tabs of its own: the
		 * market around the open name has no other home at that width, by the
		 * owner's choice (design/README.md, Responsive). All this changes is the
		 * hint, which drops the symbol once there is no rail beside it naming one.
		 */
		railCollapsed: boolean;
	}

	let { symbol, view, record, quote, read, boardPending, railCollapsed }: Props = $props();

	/*
	 * Composed here, from four reads.
	 *
	 * It draws on the company record, the crowd, the market-wide index and the
	 * Reddit chatter. Signals is the one tab that draws it now — Overview's
	 * ratings, the Sentiment tab and the right rail's old summary all moved
	 * there — so there is one place it is built.
	 */
	const s = $derived(
		sentiment({
			view,
			crowd: crowd.get(symbol),
			fearGreed: tape.overview?.fearGreed,
			social: social.get(symbol)
		})
	);

	function label(tab: TabId): string {
		return TAB_LABELS[tab];
	}

	/*
	 * The keyboard half of the tab pattern, which the roles here were promising
	 * and not delivering.
	 *
	 * `role="tablist"` is a contract: it tells a screen reader this is one
	 * control containing N tabs, and assistive tech then expects the arrow keys
	 * to move between them and expects exactly one of them to be in the tab
	 * order. Neither was true — every tab was separately tabbable, and the arrows
	 * did nothing — so the roles were describing a widget the markup had not
	 * built. Announcing "tab 3 of 5" for something that behaves like five
	 * unrelated buttons is worse than plain buttons would have been.
	 *
	 * Roving tabindex is the other half: Tab enters the tablist once and leaves
	 * it, rather than walking five stops before reaching the panel's content.
	 */
	let tabButtons = $state<Record<string, HTMLButtonElement | null>>({});

	function onTabKeydown(event: KeyboardEvent, index: number) {
		const last = TABS.length - 1;

		const next =
			event.key === 'ArrowRight'
				? (index + 1) % TABS.length
				: event.key === 'ArrowLeft'
					? (index + last) % TABS.length
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? last
							: -1;

		if (next < 0) return;

		event.preventDefault();
		const tab = TABS[next];
		terminal.selectTab(tab);
		// Selection follows focus, so the newly selected tab has to take it —
		// otherwise focus is left on a tab that is no longer the selected one.
		tabButtons[tab]?.focus();
	}
</script>

<div class="drawer">
	<div class="tabbar" role="tablist" aria-label="Drawer panels" data-sideways>
		{#each TABS as tab, i (tab)}
			<button
				bind:this={tabButtons[tab]}
				class="tab"
				class:active={terminal.tab === tab}
				id="drawer-tab-{tab}"
				role="tab"
				aria-selected={terminal.tab === tab}
				aria-controls="drawer-panel"
				tabindex={terminal.tab === tab ? 0 : -1}
				onclick={() => terminal.selectTab(tab)}
				onkeydown={(e) => onTabKeydown(e, i)}
			>
				{label(tab)}
			</button>
		{/each}

		<div class="spacer"></div>
		<span class="hint">{TAB_HINTS[terminal.tab]}{railCollapsed || !symbol ? '' : ` for ${symbol}`}</span>
	</div>

	<div class="body" id="drawer-panel" role="tabpanel" data-reading aria-labelledby="drawer-tab-{terminal.tab}">
		{#if terminal.tab === 'overview'}
			<OverviewTab {symbol} {view} {record} {quote} />
		{:else if terminal.tab === 'signals'}
			<!-- The board's flag, then four independent reads for the evidence:
			     holding the whole tab on the slowest of them would blank columns
			     that had already answered. -->
			<SignalsTab
				{s}
				{read}
				{boardPending}
				companyPending={!record.settled}
				crowdPending={!crowd.settled(symbol)}
				tapePending={!tape.settled}
				socialPending={!social.settled(symbol)}
				crowdFailure={crowd.failure(symbol)}
				socialFailure={social.failure(symbol)}
			/>
		{:else if terminal.tab === 'ownership'}
			<!-- Reads its own store, as the earnings tab does and for the same
			     reason: one tab wants the register, and threading it through here
			     would put a fetch the other five never use on every drawer render. -->
			<OwnershipTab {symbol} />
		{:else if terminal.tab === 'earnings'}
			<!-- Reads its own two stores rather than taking them as props, the way
			     the chain tab does: only this tab wants the reported quarters, and
			     threading them through here would put a fetch the other five tabs
			     never use on every drawer render. -->
			<EarningsTab {symbol} {record} />
		{:else if terminal.tab === 'chain'}
			<OptionChainTab {symbol} {view} />
		{:else}
			<NewsTab {symbol} {record} />
		{/if}
	</div>
</div>

<style>
	.drawer {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		border-top: 1px solid var(--ink-rule-soft);
	}

	.tabbar {
		flex: none;
		height: 31px;
		display: flex;
		align-items: stretch;
		gap: 0;
		padding: 0 6px;
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	/* A tab's label is one line at every width, and the hint is what gives way.
	 * With the tablet's lifted type the six tabs and the Earnings hint no longer
	 * fit 768 side by side, and the bar shrank "Option chain" onto two lines in
	 * a 31px bar; now the hint ends in an ellipsis instead. */
	.tab {
		flex: none;
		white-space: nowrap;
		font-size: var(--text-figure);
		padding: 0 13px;
		border-bottom: 2px solid transparent;
		color: var(--ink-label);
		transition:
			color var(--dur-hover) var(--ease),
			border-color var(--dur-hover) var(--ease);
	}

	.tab:hover {
		color: var(--ink-body);
	}

	.tab.active {
		border-bottom-color: var(--accent);
		color: var(--ink-body);
	}

	.spacer {
		flex: 1;
	}

	.hint {
		align-self: center;
		font-size: var(--text-caption);
		color: rgb(var(--ink) / 0.4);
		padding-right: 8px;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.body {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	/*
	 * The drawer's floor on a short viewport, from 768 up.
	 *
	 * The drawer is `flex: 1` and takes what the quote, the read, the chips and
	 * the 220px chart leave over. On a short viewport that is nothing: one pixel
	 * on a phone held sideways (844×390), 102px of panel in a 1024×600 window.
	 * A floor turns the shortfall into scroll, because `.centre` scrolls (see
	 * the terminal page), so the panel is always reachable at a usable height.
	 *
	 * 200px is the 31px tab bar, the drawer's top rule and 168px of panel. That
	 * is Overview's Key statistics heading and all five of its rows at every
	 * type tier: 153px at the desk's type, 159 at the 1.1× tier from 1600 and
	 * 166 with the tablet's lift. It is a floor, not a size: wherever the
	 * leftover is already 200px or more (1280×800, 1440×700, 1660×700, every
	 * desk size) it never applies, and nothing moves.
	 *
	 * Below 500px of height the floor is the whole column. That band is phones
	 * held sideways (320–430px tall); no desk window is that short. There 200px
	 * would be half a 344px column, below a chart the reader has already
	 * scrolled past. So the drawer becomes a page of its own: scroll past the
	 * chart and the tabs and the panel fill the screen.
	 */
	@media (min-width: 768px) {
		.drawer {
			min-height: 200px;
		}
	}

	@media (min-width: 768px) and (max-height: 499px) {
		.drawer {
			min-height: 100%;
		}
	}

	/* Below 768 the hint goes and the tabs scroll horizontally rather than
	   wrapping — a wrapped tab bar changes the drawer's height. */
	@media (max-width: 767px) {
		.hint {
			display: none;
		}

		/*
		 * The single column scrolls as one page, so the drawer takes the height
		 * its content needs instead of sharing what the chart left over.
		 *
		 * Without this the drawer was still `flex: 1` against a viewport-height
		 * frame, and the quote block, the read, the chips and a 326px chart had
		 * already spent it — leaving the board a ~50px window with its own inner
		 * scrollbar. Nothing was unreachable, so no overflow check caught it, but
		 * reading Key statistics six pixels at a time is not a layout. The tabs
		 * keep their own scrolling at desk widths, where the frame really does
		 * bound them; here the page is the scroller.
		 */
		.drawer {
			flex: none;
		}

		.body {
			overflow: visible;
		}

		.drawer .body > :global(*) {
			flex: none;
			min-height: auto;
			overflow-y: visible;
		}

		/*
		 * 44px, the floor `design/README.md` states for this width and the one
		 * control on the phone layout that was under it — 31px, set for a desk
		 * pointer and never revisited. It does double duty here: a row of tap
		 * targets *and* the scroller that reaches the last of them, so the tabs
		 * off the right edge — Option chain is always one — are dragged for as
		 * well as tapped.
		 *
		 * The 13px is cheap in a way it would not be at desk width. Below 768
		 * `.drawer` is `flex: none` inside `.centre`, so the panel takes the
		 * height its content needs and the column scrolls past 2,800px anyway —
		 * the bar costs scroll position, not a squeezed panel.
		 */
		/*
		 * 45, not 44: `box-sizing: border-box` is global, the bar carries a 1px
		 * bottom rule, and the tabs stretch to the content box — so 44px here
		 * would leave the thing a thumb actually hits at 43.
		 */
		.tabbar {
			height: 45px;
			overflow-x: auto;
			scrollbar-width: none;
		}

		.tabbar::-webkit-scrollbar {
			display: none;
		}

		.tab {
			flex: none;
			white-space: nowrap;
		}
	}
</style>
