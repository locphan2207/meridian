<script lang="ts">
	import { pctOr } from '$lib/domain/format';
	import { tape } from '$lib/state/tape.svelte';

	/*
	 * The real movers, from the real universe.
	 *
	 * This used to rank `quotesOf(COVERED)` — the thirteen names in the fixture —
	 * and call the result "Market movers". It was the biggest mover *of thirteen
	 * hand-picked symbols*, which is not a fact about the market.
	 *
	 * The tape carries a universe snapshot of several thousand listings taken at
	 * one moment, so the ranking is now over the market. Sector constituents are
	 * flattened because a mover is a mover regardless of which column it sits in
	 * on the map.
	 */
	const names = $derived(tape.overview?.sectors.flatMap((sector) => sector.names) ?? []);
	const ranked = $derived(names.toSorted((a, b) => b.pct - a.pct));
	const gainers = $derived(ranked.slice(0, 5));
	const losers = $derived(ranked.slice(-5).reverse());
</script>

<div class="movers">
	<div class="section-label heading">Market movers</div>

	<div class="cols">
		<div class="col">
			<span class="col-label" data-dir="up">GAINERS</span>
			{#each gainers as row (row.symbol)}
				<div class="line">
					<span>{row.symbol}</span>
					<span data-dir="up">{pctOr(row.pct)}</span>
				</div>
			{/each}
		</div>

		<div class="col">
			<span class="col-label" data-dir="down">LOSERS</span>
			{#each losers as row (row.symbol)}
				<div class="line">
					<span>{row.symbol}</span>
					<span data-dir="down">{pctOr(row.pct)}</span>
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.movers {
		flex: none;
		border-top: 1px solid var(--ink-rule);
	}

	.heading {
		padding: 7px 10px 4px;
	}

	.cols {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0 8px;
		padding: 0 10px 9px;
	}

	.col {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.col-label {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
	}

	.line {
		display: flex;
		justify-content: space-between;
		font-size: var(--text-small);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}
</style>
