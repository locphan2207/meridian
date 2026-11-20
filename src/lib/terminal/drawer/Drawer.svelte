<script lang="ts">
	import type { Snippet } from 'svelte';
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
	import { viewport } from '$lib/state/viewport.svelte';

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
		/**
		 * The terminal's condensed bar, drawn in the sticky block above the tab
		 * bar (`CondensedBar.svelte`). The page owns it, since it reads the
		 * page's quote, read and bars; the drawer only gives it a place to sit.
		 */
		bar?: Snippet;
		/**
		 * The Earnings tab's action — Share (#270) — which the page composes,
		 * as it does Signal Read's. Beside the tab's caption at the tab bar's
		 * right; on a phone, where the bar scrolls sideways and the caption is
		 * hidden, at the top of the panel instead.
		 */
		earningsAction?: Snippet;
		/** The bar is showing, and the tab bar is stuck beneath it. */
		stuck?: boolean;
		/** A tab was chosen from the tab bar — after it is selected. */
		ontab?: () => void;
		/** The drawer's root, for the page to measure where it has scrolled to. */
		element?: HTMLElement;
	}

	let {
		symbol,
		view,
		record,
		quote,
		read,
		boardPending,
		railCollapsed,
		bar,
		earningsAction,
		stuck = false,
		ontab,
		element = $bindable()
	}: Props = $props();

	function choose(tab: TabId) {
		terminal.selectTab(tab);
		ontab?.();
	}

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

	/*
	 * TEMPORARY (design/drawer-tabs): three candidate treatments of the tab
	 * bar for the owner to choose between, picked with `?tabs=a|b|c` and
	 * defaulting to `TAB_VARIANT`. Removed once one is chosen.
	 */
	const TAB_VARIANT: string = 'before';
	const variant =
		(typeof location !== 'undefined' && new URLSearchParams(location.search).get('tabs')) || TAB_VARIANT;

	/*
	 * Which ends of the bar have tabs past them, for the edge fade (option C).
	 * Measured on scroll and on resize — the bar is an outside system as far
	 * as the runes are concerned, so an effect is how it is read.
	 */
	let tabbar = $state<HTMLElement | null>(null);
	let moreLeft = $state(false);
	let moreRight = $state(false);

	function measure() {
		if (!tabbar) return;
		const max = tabbar.scrollWidth - tabbar.clientWidth;
		moreLeft = tabbar.scrollLeft > 1;
		moreRight = max > 1 && tabbar.scrollLeft < max - 1;
	}

	$effect(() => {
		if (!tabbar) return;
		const observer = new ResizeObserver(measure);
		observer.observe(tabbar);
		return () => observer.disconnect();
	});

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
		choose(tab);
		// Selection follows focus, so the newly selected tab has to take it —
		// otherwise focus is left on a tab that is no longer the selected one.
		tabButtons[tab]?.focus();
	}
</script>

<div class="drawer island" bind:this={element}>
	<!-- The bar and the tab bar stick together: the bar is drawn on this
	     block's top edge, and the tab bar under it is what the panel's rows
	     scroll beneath. -->
	<div class="sticky" class:stuck>
	{@render bar?.()}
	<div
		class="tabbar"
		role="tablist"
		aria-label="Drawer panels"
		data-sideways
		data-variant={variant}
		data-more-left={moreLeft || undefined}
		data-more-right={moreRight || undefined}
		bind:this={tabbar}
		onscroll={measure}
	>
		{#each TABS as tab, i (tab)}
			<button
				data-label={label(tab)}
				bind:this={tabButtons[tab]}
				class="tab"
				class:active={terminal.tab === tab}
				id="drawer-tab-{tab}"
				role="tab"
				aria-selected={terminal.tab === tab}
				aria-controls="drawer-panel"
				tabindex={terminal.tab === tab ? 0 : -1}
				onclick={() => choose(tab)}
				onkeydown={(e) => onTabKeydown(e, i)}
			>
				{label(tab)}
			</button>
		{/each}

		<div class="spacer"></div>
		<span class="hint">{TAB_HINTS[terminal.tab]}{railCollapsed || !symbol ? '' : ` for ${symbol}`}</span>
		{#if earningsAction && terminal.tab === 'earnings' && !viewport.compact}
			<div class="action">{@render earningsAction()}</div>
		{/if}
	</div>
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
			<EarningsTab {symbol} {record} action={viewport.compact ? earningsAction : undefined} />
		{:else if terminal.tab === 'chain'}
			<OptionChainTab {symbol} {view} />
		{:else}
			<NewsTab {symbol} {record} />
		{/if}
	</div>
</div>

<style>
	/*
	 * The drawer takes the height its content needs, at every width, and never
	 * less than the column minus the condensed bar.
	 *
	 * `.centre` is one scroller at every width (see the terminal page), and the
	 * quote, the read, the chips and the chart sit above the drawer in it. The
	 * drawer used to be `flex: 1` from 768 up, sharing what those left over:
	 * 291px of panel at 1440×780, with every tab scrolling inside it. Now the
	 * column scrolls past the chart and the sticky block below folds the
	 * header into the bar (`CondensedBar.svelte`), which leaves the panel the
	 * column less the bar and the tab bar — 659px at 1440×780.
	 *
	 * The floor is what lets every tab get there. A short tab — Overview, or
	 * any tab still loading — would otherwise end the column before the tab bar
	 * reached the top, so the bar would appear on Signals and never on
	 * Overview. At `100% − bar` the column's furthest scroll is exactly the
	 * condensed position, whatever the tab, and a tab switch can shorten the
	 * column without ever pulling it back to the chart.
	 *
	 * This replaces the old 200px floor and the short-viewport rule under it
	 * (`min-height: 100%` below 500px tall): one floor now covers a phone held
	 * sideways and a desk window alike.
	 */
	/*
	 * An island from 768 up (#193), whose top is the tab bar. The bar and the
	 * gap above it count against the floor: the drawer sticks `--island-gap`
	 * below the bar, so the floor is the column less both. Not clipped — the
	 * bar hangs above this box.
	 */
	.drawer {
		flex: none;
		display: flex;
		flex-direction: column;
		min-height: calc(100% - var(--condensed-h) - var(--island-gap));
		overflow: visible;
	}

	/*
	 * Stuck `--condensed-h` from the top, not at it: the bar is drawn in that
	 * space, on this block's top edge. Opaque, and above the panel, because the
	 * panel's rows pass beneath it. The shadow is the edge they pass under,
	 * drawn only while the bar is showing — before that the block is still in
	 * the flow below the chart and has nothing beneath it.
	 */
	.sticky {
		position: sticky;
		top: calc(var(--condensed-h) + var(--island-gap));
		z-index: 2;
		background: var(--panel);
		/* The drawer's top rule, drawn inside the block rather than as a
		   border, so the block's top is the drawer's top (the floor above
		   comes out to the pixel) and the bar, which hangs off the block's
		   top edge, meets the column's top with no line of chart above it. */
		box-shadow: inset 0 1px 0 var(--ink-rule-soft);
	}

	.sticky.stuck {
		box-shadow:
			inset 0 1px 0 var(--ink-rule-soft),
			var(--stuck-shadow);
	}

	/*
	 * From 768 the block is the top of the drawer's island: its corners and
	 * its edge, top and sides, so the island's outline is whole while the
	 * panel's rows pass beneath it.
	 */
	@media (min-width: 768px) {
		.sticky {
			border-radius: var(--r-frame) var(--r-frame) 0 0;
			box-shadow: var(--island-ring);
		}

		.sticky.stuck {
			box-shadow:
				var(--island-ring),
				var(--stuck-shadow);
		}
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
		/* Anything that scrolls a tab into view (the band's meter opening
		   Signals) stops with the tab under the bar, not behind it. */
		scroll-margin-top: calc(var(--condensed-h) + var(--island-gap));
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
		color: var(--ink-caption);
		padding-right: 8px;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* The tab's action, centred in the bar: the bar is 31px at the desk and the
	   button 32, so it overhangs the rule by a hair rather than growing the bar.
	   Its press area (44px below 1024) is wider than the icon, so it keeps 3px
	   from the bar's 6px padding rather than push the column sideways. */
	.action {
		flex: none;
		align-self: center;
		display: flex;
		margin: -1px 3px -1px 0;
	}

	/*
	 * The panel grows to its content, and the column is what scrolls.
	 *
	 * Each tab's root was its own scroller (`overflow: auto` inside a bounded
	 * panel), which is right for a panel with a fixed height and wrong for one
	 * that takes its content's: a tab scrolling inside a page that scrolls is
	 * two scrollbars for one list. So the tabs' roots give up their height and
	 * their vertical scroll here, as they already did below 768, and a tab
	 * that scrolls sideways still does (`data-sideways`).
	 */
	.body {
		flex: 1 0 auto;
		display: flex;
		flex-direction: column;
	}

	.drawer .body > :global(*) {
		flex: none;
		height: auto;
		min-height: auto;
		overflow-y: visible;
	}

	/*
	 * 44px, the touch floor (`--target`), from 1023 down: it was the phone's
	 * alone until #189, and at 820 the tabs were 30px tall.
	 *
	 * 45, not 44: `box-sizing: border-box` is global, the bar carries a 1px
	 * bottom rule, and the tabs stretch to the content box — so 44px here
	 * would leave the thing a thumb actually hits at 43.
	 */
	@media (max-width: 1023px) {
		.tabbar {
			height: calc(var(--target) + 1px);
		}
	}

	/* Below 768 the hint goes and the tabs scroll horizontally rather than
	   wrapping — a wrapped tab bar changes the drawer's height. */
	@media (max-width: 767px) {
		.hint {
			display: none;
		}

		/*
		 * The 44px bar (above) does double duty here: a row of tap targets
		 * *and* the scroller that reaches the last of them, so the tabs off
		 * the right edge — Option chain is always one — are dragged for as
		 * well as tapped.
		 *
		 * The 13px is cheap: the panel takes the height its content needs and
		 * the column scrolls past 2,800px anyway — the bar costs scroll
		 * position, not a squeezed panel.
		 */
		.tabbar {
			/* 46px tabs on a phone (#209), over the rule. */
			height: calc(var(--drawer-tab-h) + 1px);
			/* The first tab's word on the page's left edge: a tab carries
			   13px of its own each side. */
			padding: 0 calc(var(--phone-gutter) - 13px);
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

	/*
	 * TEMPORARY (design/drawer-tabs): the three candidates. One survives.
	 */

	/* A and C: the tabs read as a control rather than more axis text —
	   inactive ink a step up, the chosen tab in body ink at a heavier weight
	   over a heavier underline. The weight is reserved in an invisible copy
	   of the label so choosing a tab does not shift its neighbours. */
	.tabbar:is([data-variant='a'], [data-variant='c']) .tab {
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		border-bottom-width: 3px;
		color: var(--ink-secondary);
	}

	.tabbar:is([data-variant='a'], [data-variant='c']) .tab::after {
		content: attr(data-label);
		font-weight: 600;
		height: 0;
		visibility: hidden;
		overflow: hidden;
	}

	.tabbar:is([data-variant='a'], [data-variant='c']) .tab:hover,
	.tabbar:is([data-variant='a'], [data-variant='c']) .tab.active {
		color: var(--ink-body);
	}

	.tabbar:is([data-variant='a'], [data-variant='c']) .tab.active {
		font-weight: 600;
	}

	.tabbar:is([data-variant='a'], [data-variant='c']) {
		border-bottom-color: var(--ink-rule);
	}

	/* B: a segmented track, the range buttons' language — the row is
	   `--raised`, and the chosen tab is the active segment's tint. The pill is
	   drawn inside the 46px press area, so the target does not shrink. */
	.tabbar[data-variant='b'] {
		background: var(--raised);
		border-bottom-color: transparent;
	}

	.tabbar[data-variant='b'] .tab {
		position: relative;
		isolation: isolate;
		border-bottom-color: transparent;
		color: var(--ink-secondary);
	}

	.tabbar[data-variant='b'] .tab::before {
		content: '';
		position: absolute;
		inset: 5px 2px 4px;
		z-index: -1;
		border-radius: var(--r-chip);
		transition: background var(--dur-hover) var(--ease);
	}

	.tabbar[data-variant='b'] .tab:hover {
		color: var(--ink-body);
	}

	.tabbar[data-variant='b'] .tab.active {
		border-bottom-color: transparent;
		color: var(--accent-text);
	}

	.tabbar[data-variant='b'] .tab.active::before {
		background: var(--accent-segment);
	}

	/*
	 * From 768, where the bar is the head of the drawer's island and was a
	 * 31px strip of 13px text — the quietest words on the screen, read as
	 * the chart island's footer. Each option gives it a height and a size of
	 * its own; no y-budget applies above the phone.
	 */
	@media (min-width: 768px) {
		/* A: the island's header row — taller, a size up, a firmer rule. */
		.tabbar[data-variant='a'] {
			height: 45px;
			padding: 0 8px;
		}

		.tabbar:is([data-variant='a'], [data-variant='c']) .tab {
			font-size: var(--text-body);
			padding: 0 14px;
		}

		/* B: the island's head is the track, the chosen tab a pill in it. */
		.tabbar[data-variant='b'] {
			height: 46px;
			padding: 0 6px;
			border-radius: var(--r-frame) var(--r-frame) 0 0;
		}

		.tabbar[data-variant='b'] .tab {
			font-size: var(--text-control);
			padding: 0 14px;
		}

		.tabbar[data-variant='b'] .tab::before {
			inset: 7px 1px;
		}

		/*
		 * C: the tabs are an island of their own, `--island-gap` of desk
		 * between them and the panel they choose — a strip that reads as
		 * the drawer's navigation, not the chart's foot. The drawer's own
		 * island steps back to a column of two, and the gap under the strip
		 * is painted desk so the panel's rows do not show through it when
		 * the strip is stuck.
		 */
		.drawer:has(.tabbar[data-variant='c']) {
			background: transparent;
			box-shadow: none;
		}

		.sticky:has(> .tabbar[data-variant='c']) {
			border-radius: var(--r-frame);
			box-shadow:
				var(--island-ring),
				0 var(--island-gap) 0 var(--desk);
		}

		.sticky.stuck:has(> .tabbar[data-variant='c']) {
			box-shadow:
				var(--island-ring),
				0 var(--island-gap) 0 var(--desk),
				var(--stuck-shadow);
		}

		.tabbar[data-variant='c'] {
			height: 48px;
			padding: 0 8px;
			border-bottom-color: transparent;
		}

		.drawer:has(.tabbar[data-variant='c']) .body {
			margin-top: var(--island-gap);
			background: var(--panel);
			border-radius: var(--r-frame);
			box-shadow: var(--island-ring);
		}
	}

	@media (max-width: 767px) {
		/* A and C: a firmer edge between the chart's axis and the bar. */
		.sticky:has(> .tabbar:is([data-variant='a'], [data-variant='c'])) {
			box-shadow: inset 0 1px 0 var(--ink-border);
		}

		.sticky.stuck:has(> .tabbar:is([data-variant='a'], [data-variant='c'])) {
			box-shadow:
				inset 0 1px 0 var(--ink-border),
				var(--stuck-shadow);
		}

		/* B on a phone is the range track's twin: inset to the gutter,
		   rounded, its pills filling it but for the track's 2px. It still
		   scrolls, inside its own rounded edge. */
		.tabbar[data-variant='b'] {
			margin: 0 var(--phone-gutter);
			padding: 0 2px;
			border-radius: var(--r-control);
		}

		.tabbar[data-variant='b'] .tab::before {
			inset: 2px 0 1px;
		}

		/* C: the side with more tabs past it fades out, so a tab cut by the
		   edge reads as "more this way" rather than as a clipped word. The
		   bar's rule moves to the block, so the fade does not take it too. */
		.tabbar[data-variant='c'] {
			border-bottom-color: transparent;
		}

		.sticky:has(> .tabbar[data-variant='c']) {
			box-shadow:
				inset 0 1px 0 var(--ink-border),
				inset 0 -1px 0 var(--ink-rule);
		}

		.sticky.stuck:has(> .tabbar[data-variant='c']) {
			box-shadow:
				inset 0 1px 0 var(--ink-border),
				inset 0 -1px 0 var(--ink-rule),
				var(--stuck-shadow);
		}

		.tabbar[data-variant='c'][data-more-right] {
			mask-image: linear-gradient(to right, var(--panel) calc(100% - 64px), transparent);
		}

		.tabbar[data-variant='c'][data-more-left] {
			mask-image: linear-gradient(to left, var(--panel) calc(100% - 40px), transparent);
		}

		.tabbar[data-variant='c'][data-more-left][data-more-right] {
			mask-image: linear-gradient(
				to right,
				transparent,
				var(--panel) 40px,
				var(--panel) calc(100% - 64px),
				transparent
			);
		}
	}
</style>
