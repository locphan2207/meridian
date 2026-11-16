<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
	import AgainstMarketBlock from './rail/AgainstMarketBlock.svelte';
	import IndexFundsBlock from './rail/IndexFundsBlock.svelte';
	import RatesBlock from './rail/RatesBlock.svelte';

	/*
	 * The market around the open name — the one thing no drawer tab shows.
	 *
	 * This rail used to repeat two tabs: a sentiment summary that is the
	 * evidence on Signals, and the headlines that are News. It now answers what
	 * the rest of the terminal cannot: what the market did today, whether the
	 * open name moved with it, and where rates stand. Three islands, each
	 * settled from its own read, so one failing leaves the other two drawn:
	 *
	 * - the index funds, from the live price poll and `/api/bars?range=1D`;
	 * - the name against its sector fund and SPY, from the same poll and the
	 *   tape's S&P 500 membership;
	 * - rates, from `/api/macro` — the curve and the Board's schedule.
	 *
	 * Each is a component of its own in `./rail/`, because below 1600 the same
	 * three are drawn under the watchlist instead (#204), and one
	 * implementation is what keeps the two columns from differing. This file
	 * is only the column they stand in from 1600. See design/README.md,
	 * Responsive.
	 */

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
	}

	let { symbol, view }: Props = $props();
</script>

<aside class="rail right-rail" aria-label="The market around {symbol || 'the open name'}">
	<IndexFundsBlock />
	<AgainstMarketBlock {symbol} {view} />
	<RatesBlock />
</aside>

<style>
	.rail {
		width: var(--right-rail-w);
		flex: none;
		display: flex;
		flex-direction: column;
		/* Three islands down the desk (#193) — the funds, the name against
		   its market, the rates — where rules divided one column. Never
		   below 1600, so the gap is always the desk's. */
		gap: var(--island-gap);
		min-height: 0;
		overflow-y: auto;
	}
</style>
