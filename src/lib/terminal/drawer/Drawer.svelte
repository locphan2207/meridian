<script lang="ts">
	import type { Snippet } from 'svelte';
	import Note from 'phosphor-svelte/lib/Note';
	import { TABS, TAB_HINTS, TAB_LABELS, terminal, type TabId } from '$lib/state/terminal.svelte';
	import OverviewTab from './OverviewTab.svelte';
	import SignalsTab from './SignalsTab.svelte';
	import OwnershipTab from './OwnershipTab.svelte';
	import EarningsTab from './EarningsTab.svelte';
	import NewsTab from './NewsTab.svelte';
	import OptionChainTab from './chain/OptionChainTab.svelte';
	import NotesTab from './NotesTab.svelte';
	import type { PlusFeature } from '$lib/data/api';
	import type { SymbolView } from '$lib/data/view';
	import type { Check } from '$lib/domain/checks';
	import type { QuoteView } from '$lib/domain/quote';
	import { displayedTab, visibleTabs } from '$lib/domain/drawerTabs';
	import { tabCount, type NoteHeadline } from '$lib/domain/notesTab';
	import { sentiment } from '$lib/domain/sentiment';
	import type { Read } from '$lib/domain/theRead';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import { chain } from '$lib/state/chain.svelte';
	import { crowd } from '$lib/state/crowd.svelte';
	import { notes } from '$lib/state/notes.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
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
		/**
		 * The Signals tab's action — Share (#294) — placed as the Earnings
		 * tab's is: beside the caption at the tab bar's right, and at the top
		 * of the panel on a phone.
		 */
		signalsAction?: Snippet;
		/**
		 * What a note written in the Notes tab saves with: the header's
		 * headline and basis, and the band's stance word — the page's own
		 * figures, handed on rather than read again (#318).
		 */
		noteHeadline: NoteHeadline;
		noteStance?: string;
		/** The note `?tab=notes&note=<id>` named, to mark in the timeline. */
		noteHighlight?: string;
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
		signalsAction,
		noteHeadline,
		noteStance,
		noteHighlight,
		stuck = false,
		ontab,
		element = $bindable()
	}: Props = $props();

	/*
	 * The chain tab is dropped from the bar once the nearest-expiry read has
	 * settled with no chain — failed, refused or no listed options
	 * (`domain/drawerTabs.ts`). `shown` is derived: `terminal.tab` is the
	 * reader's choice and is never rewritten, so it stays the saved preference.
	 */
	const tabs = $derived(visibleTabs(TABS, chain.get(symbol) !== undefined, chain.settled(symbol)));
	const shown = $derived<TabId>(
		displayedTab({
			tabs: TABS,
			selected: terminal.tab,
			hasChain: chain.get(symbol) !== undefined,
			settled: chain.settled(symbol),
			fallback: 'overview'
		})
	);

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
	 * The Plus feature behind a tab (#359): Earnings, Ownership and Notes
	 * carry a PLUS chip after the word where the reader lacks the feature.
	 * The tab keeps its place and opens as any other; the panel draws its own
	 * lock from its own answer (#360, #362).
	 */
	const TAB_FEATURES: Partial<Record<TabId, PlusFeature>> = {
		earnings: 'earnings',
		ownership: 'ownership',
		notes: 'notes'
	};

	/* The Notes tab's count: drawn only when known and above zero (`tabCount`). */
	const noteCount = $derived(tabCount(notes.count(symbol)));

	/*
	 * The hint names the open symbol beside the rail, " for AAPL"; the Notes
	 * tab's is its subtitle, "Private to you · AAPL", at every width, since
	 * whose notes these are is the point of it.
	 */
	function hint(tab: TabId): string {
		if (!symbol) return TAB_HINTS[tab];
		if (tab === 'notes') return `${TAB_HINTS[tab]} · ${symbol}`;
		return railCollapsed ? TAB_HINTS[tab] : `${TAB_HINTS[tab]} for ${symbol}`;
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
	 * Which ends of the bar have tabs past them, for the edge fade below
	 * 1024: the side with more tabs fades out, so a tab cut by the edge reads
	 * as "more this way" rather than as a clipped word (owner, 20 November
	 * 2026). Measured on scroll and on resize — the bar's scroll position is
	 * an outside system as far as the runes are concerned, so an effect is
	 * how it is read. The tabs are watched as well as the bar: a PLUS chip
	 * arriving with the reader's entitlements widens three tabs without
	 * resizing the bar, and on a tablet that is what makes the row overflow.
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
		let active = true;
		const update = () => {
			if (active) measure();
		};
		update();
		const frame = requestAnimationFrame(update);
		const observer = new ResizeObserver(update);
		observer.observe(tabbar);
		for (const tab of tabs) {
			const button = tabButtons[tab];
			if (button) observer.observe(button);
		}
		void document.fonts?.ready.then(update);
		return () => {
			active = false;
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	});

	function onTabKeydown(event: KeyboardEvent, index: number) {
		const last = tabs.length - 1;

		const next =
			event.key === 'ArrowRight'
				? (index + 1) % tabs.length
				: event.key === 'ArrowLeft'
					? (index + last) % tabs.length
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? last
							: -1;

		if (next < 0) return;

		event.preventDefault();
		const tab = tabs[next];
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
		data-more-left={moreLeft || undefined}
		data-more-right={moreRight || undefined}
		bind:this={tabbar}
		onscroll={measure}
	>
		{#each tabs as tab, i (tab)}
			{@const locked = plus.locked(TAB_FEATURES[tab])}
			<button
				data-label={label(tab)}
				bind:this={tabButtons[tab]}
				class="tab"
				class:active={shown === tab}
				id="drawer-tab-{tab}"
				role="tab"
				aria-selected={shown === tab}
				aria-controls="drawer-panel"
				tabindex={shown === tab ? 0 : -1}
				onclick={() => choose(tab)}
				onkeydown={(e) => onTabKeydown(e, i)}
			>
				{#if tab === 'notes'}
					<span class="tab-face">
						<Note size="1.1em" aria-hidden="true" />{label(tab)}{#if noteCount}<span
								class="tab-count"
								aria-label="{noteCount} {noteCount === 1 ? 'note' : 'notes'}">{noteCount}</span
							>{/if}{#if locked}<PlusChip />{/if}
					</span>
				{:else if locked}
					<span class="tab-face">{label(tab)}<PlusChip /></span>
				{:else}
					{label(tab)}
				{/if}
			</button>
		{/each}

		<div class="spacer"></div>
		<div class="subbar">
			<span class="hint">{hint(shown)}</span>
			{#if earningsAction && shown === 'earnings' && !viewport.compact}
				<div class="action">{@render earningsAction()}</div>
			{:else if signalsAction && shown === 'signals' && !viewport.compact}
				<div class="action">{@render signalsAction()}</div>
			{/if}
		</div>
	</div>
	</div>

	<div class="body" id="drawer-panel" role="tabpanel" data-reading aria-labelledby="drawer-tab-{shown}">
		{#if shown === 'overview'}
			<OverviewTab {symbol} {view} {record} {quote} />
		{:else if shown === 'signals'}
			{#if signalsAction && viewport.compact}
				<div class="panel-action">{@render signalsAction()}</div>
			{/if}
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
		{:else if shown === 'ownership'}
			<!-- Reads its own store, as the earnings tab does and for the same
			     reason: one tab wants the register, and threading it through here
			     would put a fetch the other five never use on every drawer render. -->
			<OwnershipTab {symbol} />
		{:else if shown === 'earnings'}
			<!-- Reads its own two stores rather than taking them as props, the way
			     the chain tab does: only this tab wants the reported quarters, and
			     threading them through here would put a fetch the other five tabs
			     never use on every drawer render. -->
			<EarningsTab {symbol} {record} action={viewport.compact ? earningsAction : undefined} />
		{:else if shown === 'chain'}
			<OptionChainTab {symbol} {view} />
		{:else if shown === 'notes'}
			<!-- Keyed by name, so an open edit, menu or failure line belongs to
			     the name it was made on and goes with it. -->
			{#key symbol}
				<NotesTab {symbol} headline={noteHeadline} stance={noteStance} highlight={noteHighlight} />
			{/key}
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
		--drawer-tabbar-h: 45px;
		--drawer-subbar-h: 0px;
		--drawer-sticky-top: calc(
			var(--condensed-h) + var(--island-gap) + var(--drawer-tabbar-h) + var(--drawer-subbar-h)
		);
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
		z-index: 10;
		background: var(--panel);
		/* The drawer's top rule, drawn inside the block rather than as a
		   border, so the block's top is the drawer's top (the floor above
		   comes out to the pixel) and the bar, which hangs off the block's
		   top edge, meets the column's top with no line of chart above it. */
		box-shadow: inset 0 1px 0 var(--ink-line);
	}

	.sticky.stuck {
		box-shadow:
			inset 0 1px 0 var(--ink-line),
			var(--stuck-shadow);
	}

	/*
	 * Mask the condensed bar's space and a 4px overscan past the scroller's top
	 * edge (clipped by `.centre`) in solid `--panel-chrome`, so scrolled panel
	 * rows or chart borders never bleed behind or above the condensed bar during
	 * its slide transition or under subpixel rounding (#518).
	 */
	.sticky.stuck::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 100%;
		z-index: 0;
		height: calc(var(--condensed-h) + var(--island-gap) + 4px);
		background: var(--panel-chrome);
		pointer-events: none;
	}

	/*
	 * From 768 the tabs are the head row of the drawer's island (owner, 25
	 * November 2026: "Maybe A looks better?", after a month as an island of
	 * their own). The block is the top of the island — its corners and its
	 * edge, top and sides — so the outline is whole while the panel's rows
	 * pass beneath it, and there is no desk between the row and its panel.
	 * The row is 45px at the body size, 44 of tab over a firm 1px rule, which
	 * also clears the touch floor (`--target`) on a tablet.
	 */
	@media (min-width: 768px) {
		.sticky {
			border-radius: var(--r-frame) var(--r-frame) 0 0;
			box-shadow: var(--island-ring);
		}

		.sticky.stuck {
			box-shadow: var(--stuck-shadow);
		}

		.sticky.stuck::before {
			background: var(--panel-chrome);
		}

		.tabbar {
			border-bottom-color: var(--ink-line);
		}
	}

	/*
	 * 45px: `box-sizing: border-box` is global and the bar carries a 1px rule, so
	 * the tabs, which stretch to the content box, are 44px — the touch floor.
	 * The rule is transparent below 768: there the block draws it, so the
	 * phone's edge fade does not take it too. It stays a border so the tabs'
	 * height comes out the same either way.
	 */
	.tabbar {
		flex: none;
		height: var(--drawer-tabbar-h);
		display: flex;
		align-items: stretch;
		gap: 0;
		padding: 0 8px;
		border-bottom: 1px solid transparent;
	}

	/*
	 * A tab's label is one line at every width, and the hint is what gives
	 * way: with the tablet's lifted type the six tabs and the Earnings hint
	 * do not fit 768 side by side, so the hint ends in an ellipsis.
	 *
	 * The tabs read as a control, not as more of the chart's axis text above
	 * them (owner, 20 November 2026): the body size from 768, ink a step
	 * above the labels', and the chosen tab in body ink at 600 over a 3px
	 * underline. The weight is reserved in an invisible copy of the label
	 * (`::after`), so choosing a tab does not shift its neighbours.
	 */
	.tab {
		flex: none;
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		white-space: nowrap;
		font-size: var(--text-body);
		padding: 0 14px;
		border-bottom: 3px solid transparent;
		/* Anything that scrolls a tab into view (the band's meter opening
		   Signals) stops with the tab under the bar, not behind it. */
		scroll-margin-top: calc(var(--condensed-h) + var(--island-gap));
		color: var(--ink-secondary);
		transition:
			color var(--dur-hover) var(--ease),
			border-color var(--dur-hover) var(--ease);
	}

	.tab::after {
		content: attr(data-label);
		font-weight: 600;
		height: 0;
		visibility: hidden;
		overflow: hidden;
	}

	.tab:hover {
		color: var(--ink-body);
	}

	/* Notes: the icon, the word and the count on one line. The weight is
	   reserved by the button's own copy of the word, as for every tab. */
	.tab-face {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.tab-count {
		font-family: var(--font-num);
		font-size: var(--text-label);
		font-weight: 400;
		color: var(--ink-label);
	}

	/* An underline in body ink, as the nav's step is ink (#446 A2). */
	.tab.active {
		border-bottom-color: var(--ink-body);
		color: var(--ink-body);
		font-weight: 600;
	}

	.spacer {
		flex: 1;
	}

	/* Below 1024 the wrapper is layout-transparent so the single-row scrolling
	   tab bar and its edge masks behave unchanged; from 1024 up it becomes a
	   dedicated secondary strip beneath the tabs (#518). */
	.subbar {
		display: contents;
	}

	.hint {
		align-self: center;
		font-size: var(--text-caption);
		color: var(--ink-label);
		padding-right: 8px;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* The tab's action, centred in the bar. Its press area (44px below 1024)
	   is wider than the icon, so it keeps 3px from the bar's padding rather
	   than push the column sideways. */
	.action {
		flex: none;
		align-self: center;
		display: flex;
		margin-right: 3px;
	}

	/*
	 * From 1024 up, place the active tab's subtitle and desktop Share action on
	 * a dedicated secondary strip under the tab row so neither tabs nor
	 * subtitles ever truncate mid-word when both sidebars are open (#518).
	 */
	@media (min-width: 1024px) {
		.drawer {
			--drawer-subbar-h: 32px;
		}

		.tabbar {
			height: auto;
			flex-wrap: wrap;
			align-items: stretch;
			padding: 0;
			border-bottom: none;
		}

		.tab {
			height: var(--drawer-tabbar-h);
		}

		.tab:first-child {
			margin-left: 8px;
		}

		.spacer {
			display: none;
		}

		.subbar {
			flex: 1 0 100%;
			height: var(--drawer-subbar-h);
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 12px;
			padding: 0 16px;
			border-top: 1px solid var(--ink-line);
			border-bottom: 1px solid var(--ink-line-faint);
			background: var(--panel);
		}

		.hint {
			padding-right: 0;
		}

		.action {
			margin-right: -4px;
		}
	}

	@media (min-width: 1024px) and (max-width: 1399px) {
		.tab {
			padding: 0 10px;
		}
	}

	/* On a phone the tab bar has no caption to sit beside, so Share heads the
	   panel, inset as the tab's own content is (12px there) so its 44px
	   target stays inside the column. */
	.panel-action {
		display: flex;
		justify-content: flex-end;
		padding: 12px 12px 0;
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
	 * Below 1024 the tabs scroll horizontally rather than wrapping — a
	 * wrapped tab bar changes the drawer's height — and the side of the bar
	 * with more tabs past it fades out (owner, 20 November 2026), so a tab
	 * cut by the edge reads as "more this way" rather than as a clipped word:
	 * the right at rest, both mid-scroll, the left at the end.
	 *
	 * The tablet is included because it carries the phone's lifted type
	 * (`--type-lift`) in the desk's layout. There the tabs, the hint and the
	 * Earnings or Signals action fit 768–1023 only until three tabs carry a
	 * PLUS chip (billing on, a reader without Plus): the row then needs about
	 * 870px, 905 with Signals' action, and a bar that did not scroll spilled
	 * them into the terminal's centre column, which scrolled sideways under
	 * them by 66px at 820 with no sign it did. Where the row fits nothing
	 * scrolls and no edge fades, so the bar is drawn as before.
	 */
	@media (max-width: 1023px) {
		.tabbar {
			overflow-x: auto;
			scrollbar-width: none;
		}

		.tabbar::-webkit-scrollbar {
			display: none;
		}

		.tabbar[data-more-right] {
			--tabbar-mask: linear-gradient(
				to right,
				black 0,
				black calc(100% - 64px),
				rgb(0 0 0 / 0.55) calc(100% - 36px),
				rgb(0 0 0 / 0.14) calc(100% - 14px),
				transparent calc(100% - 2px)
			);
			-webkit-mask-image: var(--tabbar-mask);
			mask-image: var(--tabbar-mask);
		}

		.tabbar[data-more-left] {
			--tabbar-mask: linear-gradient(
				to right,
				transparent 2px,
				rgb(0 0 0 / 0.14) 12px,
				rgb(0 0 0 / 0.55) 26px,
				black 44px,
				black 100%
			);
			-webkit-mask-image: var(--tabbar-mask);
			mask-image: var(--tabbar-mask);
		}

		.tabbar[data-more-left][data-more-right] {
			--tabbar-mask: linear-gradient(
				to right,
				transparent 2px,
				rgb(0 0 0 / 0.14) 12px,
				rgb(0 0 0 / 0.55) 26px,
				black 44px,
				black calc(100% - 64px),
				rgb(0 0 0 / 0.55) calc(100% - 36px),
				rgb(0 0 0 / 0.14) calc(100% - 14px),
				transparent calc(100% - 2px)
			);
			-webkit-mask-image: var(--tabbar-mask);
			mask-image: var(--tabbar-mask);
		}
	}

	/*
	 * The fade would take the bar's own rule with it, so on the tablet the
	 * rule is the block's, drawn in the same pixel row, as the phone's is.
	 */
	@media (min-width: 768px) and (max-width: 1023px) {
		.tabbar {
			border-bottom-color: transparent;
		}

		.sticky {
			box-shadow: inset 0 -1px 0 var(--ink-line);
		}

		.sticky.stuck {
			box-shadow:
				inset 0 -1px 0 var(--ink-line),
				var(--stuck-shadow);
		}
	}

	/* Below 768 the hint goes, and the bar is the phone's: taller tabs on
	   the figure size, the first tab's word on the page's left edge. */
	@media (max-width: 767px) {
		.drawer {
			/* 46px tabs on a phone (#209), over the rule. */
			--drawer-tabbar-h: calc(var(--drawer-tab-h) + 1px);
		}

		.hint {
			display: none;
		}

		/*
		 * The 46px bar does double duty here: a row of tap targets
		 * *and* the scroller that reaches the last of them, so the tabs off
		 * the right edge — Option chain is always one — are dragged for as
		 * well as tapped.
		 *
		 * The 12px is cheap: the panel takes the height its content needs and
		 * the column scrolls past 2,800px anyway — the bar costs scroll
		 * position, not a squeezed panel.
		 */
		.tabbar {
			/* The first tab's word on the page's left edge: a tab carries
			   12px of its own each side. */
			padding: 0 calc(var(--phone-gutter) - 12px);
		}

		.tab {
			font-size: var(--text-figure);
			padding: 0 12px;
		}

		/*
		 * The edge fade takes the bar's own rule with it, so on the phone
		 * the rules are the block's: a firmer one on top, which is what
		 * parts the tabs from the chart's axis labels, and the bar's under
		 * it.
		 */
		.sticky {
			box-shadow:
				inset 0 1px 0 var(--ink-line-strong),
				inset 0 -1px 0 var(--ink-line);
		}

		.sticky.stuck {
			box-shadow:
				inset 0 1px 0 var(--ink-line-strong),
				inset 0 -1px 0 var(--ink-line),
				var(--stuck-shadow);
		}
	}
</style>
