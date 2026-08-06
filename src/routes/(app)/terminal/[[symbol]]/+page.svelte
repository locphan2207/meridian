<script lang="ts">
	import { page } from '$app/state';
	import { isCovered } from '$lib/data/mock/db';
	import { chart } from '$lib/domain/chart';
	import { quoteView } from '$lib/domain/quote';
	import { read } from '$lib/domain/theRead';
	import { company } from '$lib/state/company.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { terminal } from '$lib/state/terminal.svelte';
	import { viewport } from '$lib/state/viewport.svelte';

	import QuoteHeader from '$lib/terminal/QuoteHeader.svelte';
	import TheRead from '$lib/terminal/TheRead.svelte';
	import Toolbar from '$lib/terminal/Toolbar.svelte';
	import TradingViewChart from '$lib/terminal/chart/TradingViewChart.svelte';
	import Drawer from '$lib/terminal/drawer/Drawer.svelte';
	import RightRail from '$lib/terminal/RightRail.svelte';

	// A legitimate use of $effect: syncing an outside system (the URL) into
	// local state. Do NOT reach for $effect to compute values from other
	// state — that's what $derived is for.
	$effect(() => {
		const symbol = page.params.symbol?.toUpperCase();
		if (symbol && isCovered(symbol) && symbol !== selection.symbol) {
			selection.select(symbol);
		}
	});

	const symbol = $derived(selection.symbol);

	// The other legitimate use: fetching for whatever is selected. `load` is
	// idempotent and TTL-gated, so this reruns freely and the wire stays quiet.
	//
	// The reading position resets here too. It used to be guarded rather than
	// reset, which was survivable when every symbol had four written items; with
	// up to forty real ones per symbol, carrying index 30 across a switch lands
	// you in the middle of a list you haven't seen.
	$effect(() => {
		company.load(symbol);
		terminal.newsIndex = 0;
	});

	const q = $derived(quoteView(symbol));
	const geometry = $derived(chart(symbol, terminal.range));
	const theRead = $derived(read(symbol, terminal.range));
</script>

<div class="terminal">
	<div class="centre">
		<QuoteHeader {symbol} />
		<TheRead read={theRead} />
		<Toolbar {geometry} changePct={q.changePct} dir={q.dir} />
		<TradingViewChart {symbol} range={terminal.range} />
		<Drawer {symbol} read={theRead} railCollapsed={viewport.railCollapsed} />
	</div>

	{#if !viewport.railCollapsed}
		<RightRail {symbol} />
	{/if}
</div>

<style>
	.terminal {
		flex: 1;
		display: flex;
		min-height: 0;
		min-width: 0;
	}

	.centre {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}

	/* Below 768 the terminal becomes one scrolling column in the design's
	   stated order: quote -> read -> range chips -> chart -> board -> news. */
	@media (max-width: 767px) {
		.centre {
			overflow-y: auto;
		}
	}
</style>
