<script lang="ts">
	import { fly } from 'svelte/transition';

	import { TABS, TAB_HINTS, TAB_LABELS, terminal, type TabId } from '$lib/state/terminal.svelte';
	import OverviewTab from './OverviewTab.svelte';
	import SignalsTab from './SignalsTab.svelte';
	import SentimentTab from './SentimentTab.svelte';
	import EarningsTab from './EarningsTab.svelte';
	import NewsTab from './NewsTab.svelte';
	import OptionChainTab from './chain/OptionChainTab.svelte';
	import type { SymbolView } from '$lib/data/view';
	import type { Check } from '$lib/domain/checks';
	import { sentiment } from '$lib/domain/sentiment';
	import type { Read } from '$lib/domain/theRead';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import { crowd } from '$lib/state/crowd.svelte';
	import { motion } from '$lib/state/motion.svelte';
	import { social } from '$lib/state/social.svelte';
	import { tape } from '$lib/state/tape.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		record: CompanyRecord;
		checks: Check[];
		read: Read;
		/**
		 * The checks are still waiting on their inputs.
		 *
		 * Computed on the terminal page and passed down rather than worked out
		 * here, so the signal board and the conviction meter cannot disagree about
		 * whether the same seven checks have loaded.
		 */
		boardPending: boolean;
		/** Below 1600 the right rail collapses and its panels become tabs. */
		railCollapsed: boolean;
	}

	let { symbol, view, record, read, boardPending, railCollapsed }: Props = $props();

	/*
	 * Composed once here and passed to both tabs that need it.
	 *
	 * Sentiment draws on four separate reads — the company record, the crowd, the
	 * market-wide index and the Reddit chatter — and two tabs plus the right rail
	 * all want the same assembled result. Building it per tab would run the
	 * composition three times over identical inputs and, worse, let them drift
	 * apart.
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
	<div class="tabbar" role="tablist" aria-label="Drawer panels">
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
		<span class="hint">{TAB_HINTS[terminal.tab]}{railCollapsed ? '' : ` for ${symbol}`}</span>
	</div>

	<!--
		A tab change is a view change, and looks like one.

		Same 6px rise and fade the workspace uses when the route changes, from the
		same numbers in `state/motion` — because it is the same event at a smaller
		scale: the reader asked to look at something else and the thing they were
		looking at is gone. Six panels swapping with no motion at all made the
		drawer feel like a different mechanism from the shell above it.

		`in:` only, and no `out:`. An out-transition would keep the old tab mounted
		alongside the new one for its duration, and these panels are full-height
		and absolutely not cheap — the chain is a grid of a few hundred rows and
		the earnings tab holds its own fetch. The old panel goes immediately, which
		is also what the workspace does one level up.

		The `{#key}` is what makes it fire. The `{#if}` chain below already
		destroys and recreates on every switch, so this changes nothing about
		mounting; it gives the transition an element whose identity changes with
		the tab.
	-->
	<div class="body" id="drawer-panel" role="tabpanel" aria-labelledby="drawer-tab-{terminal.tab}">
		{#key terminal.tab}
			<div class="panel" in:fly={motion.view}>
				{#if terminal.tab === 'overview'}
					<OverviewTab {symbol} {view} {record} {s} />
				{:else if terminal.tab === 'signals'}
					<SignalsTab {symbol} {view} {record} {s} {read} {boardPending} />
				{:else if terminal.tab === 'sentiment'}
					<!-- Four independent reads, so four flags: holding the whole tab on
					     the slowest of them would blank three columns that had already
					     answered. Mirrors how the right rail gates its summary rows. -->
					<SentimentTab
						{s}
						companyPending={!record.settled}
						crowdPending={!crowd.settled(symbol)}
						tapePending={!tape.settled}
						socialPending={!social.settled(symbol)}
					/>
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
		{/key}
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

	.tab {
		font-size: 12px;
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
		font-size: 10.5px;
		color: rgb(var(--ink) / 0.4);
		padding-right: 8px;
		white-space: nowrap;
	}

	.body {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	/* Transparent to layout: the tabs were direct children of `.body` and each
	   one sizes itself against a full-height column, so this wrapper has to pass
	   that column straight through rather than becoming a box inside it. It
	   exists only to give the transition something to move. */
	.panel {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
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

		.tabbar {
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
