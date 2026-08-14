<script lang="ts">
	import { TABS, TAB_HINTS, TAB_LABELS, terminal, type TabId } from '$lib/state/terminal.svelte';
	import OverviewTab from './OverviewTab.svelte';
	import SignalsTab from './SignalsTab.svelte';
	import SentimentTab from './SentimentTab.svelte';
	import NewsTab from './NewsTab.svelte';
	import OptionChainTab from './chain/OptionChainTab.svelte';
	import type { SymbolView } from '$lib/data/view';
	import type { Check } from '$lib/domain/checks';
	import { sentiment } from '$lib/domain/sentiment';
	import type { Read } from '$lib/domain/theRead';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import { crowd } from '$lib/state/crowd.svelte';
	import { tape } from '$lib/state/tape.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		record: CompanyRecord;
		checks: Check[];
		read: Read;
		/** Below 1600 the right rail collapses and its panels become tabs. */
		railCollapsed: boolean;
	}

	let { symbol, view, record, read, railCollapsed }: Props = $props();

	/*
	 * Composed once here and passed to both tabs that need it.
	 *
	 * Sentiment draws on three separate reads — the company record, the crowd and
	 * the market-wide index — and two tabs plus the right rail all want the same
	 * assembled result. Building it per tab would run the composition three times
	 * over identical inputs and, worse, let them drift apart.
	 */
	const s = $derived(
		sentiment({ view, crowd: crowd.get(symbol), fearGreed: tape.overview?.fearGreed })
	);

	function label(tab: TabId): string {
		return TAB_LABELS[tab];
	}
</script>

<div class="drawer">
	<div class="tabbar" role="tablist">
		{#each TABS as tab (tab)}
			<button
				class="tab"
				class:active={terminal.tab === tab}
				role="tab"
				aria-selected={terminal.tab === tab}
				onclick={() => terminal.selectTab(tab)}
			>
				{label(tab)}
			</button>
		{/each}

		<div class="spacer"></div>
		<span class="hint">{TAB_HINTS[terminal.tab]}{railCollapsed ? '' : ` for ${symbol}`}</span>
	</div>

	<div class="body" role="tabpanel">
		{#if terminal.tab === 'overview'}
			<OverviewTab {symbol} {view} {record} {s} />
		{:else if terminal.tab === 'signals'}
			<SignalsTab {symbol} {view} {record} {s} {read} />
		{:else if terminal.tab === 'sentiment'}
			<SentimentTab {s} />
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

	/* Below 768 the hint goes and the tabs scroll horizontally rather than
	   wrapping — a wrapped tab bar changes the drawer's height. */
	@media (max-width: 767px) {
		.hint {
			display: none;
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
