<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import FilterBar from '$lib/screener/FilterBar.svelte';
	import ScreenerTable from '$lib/screener/ScreenerTable.svelte';
	import NoMatches from '$lib/screener/NoMatches.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * Fetching happens here, in an effect, and reading happens in the deriveds
	 * below. `load` pulls the universe once and then hydrates the per-symbol
	 * columns for the rows currently at the top of the result set, so changing a
	 * filter fetches detail for whatever the filter surfaced.
	 */
	$effect(() => {
		screener.load();
	});

	/*
	 * The second clause only appears when the active sort is over a column that
	 * hydrates per row and some rows are still without a value — see
	 * `screener.partialSort`. It is the difference between "these are the
	 * cheapest names that match" and "these are the cheapest of the forty we
	 * have a P/E for", which the table cannot show on its own: rows with no
	 * value sort to the bottom and a truncated ranking looks like a whole one.
	 */
	const sentence = $derived.by(() => {
		if (screener.loading && !screener.count) return 'Reading the tape…';

		const matched = `${screener.count} ${screener.count === 1 ? 'name matches' : 'names match'} your filters.`;
		const partial = screener.partialSort;

		return partial
			? `${matched} Sorted by ${partial.label} across the ${partial.loaded} that have one loaded.`
			: matched;
	});

	// Cross-view rule: picking a name here sets the symbol *and* returns to
	// the terminal.
	function onopen(symbol: string) {
		selection.select(symbol);
		goto(resolve(`/terminal/${symbol}`));
	}
</script>

<ViewHeader eyebrow="Screener" {sentence}>
	{#snippet action()}
		<button class="reset" onclick={() => screener.reset()}>Reset filters</button>
	{/snippet}
</ViewHeader>

<FilterBar />

{#if screener.error && !screener.count}
	<ErrorPanel title="The universe is unavailable" detail={screener.error} onretry={() => screener.load(true)} />
{:else if screener.loading && !screener.count}
	<!-- Skeleton rows, per the design's loading state. Nothing was ever loading
	     when the universe was a module-level constant. -->
	<div class="loading">
		{#each Array(12) as _, i (i)}
			<Skeleton height="34px" />
		{/each}
	</div>
{:else if screener.count === 0}
	<NoMatches />
{:else}
	<ScreenerTable {onopen} />
{/if}

<!--
	Two of these four clauses describe columns the phone layout does not show, so
	they are marked and dropped there rather than read as instructions for
	controls that are not on screen. What survives is what a tap does.
-->
<div class="footnote">
	<span class="desk-only">Click a column head to sort · </span>click a row to load it in the terminal
	· + adds to the watchlist<span class="desk-only">
		· P/E, yield, RSI, IV and consensus load for the rows on screen</span
	>
</div>

<style>
	.reset {
		font-size: 11.5px;
		padding: 5px 11px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-border-soft);
		color: var(--ink-value);
		margin-bottom: 3px;
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.reset:hover {
		background: rgb(var(--ink) / 0.11);
	}

	.footnote {
		flex: none;
		padding: 9px 16px 11px;
		border-top: 1px solid var(--ink-rule-soft);
		font-size: 10.5px;
		color: var(--ink-caption-dim);
	}

	.loading {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 0 16px;
	}

	@media (max-width: 767px) {
		.footnote {
			padding: 8px 12px 10px;
		}

		.desk-only {
			display: none;
		}

		/* The sentence now starts at what was its second clause. */
		.footnote::first-letter {
			text-transform: uppercase;
		}
	}
</style>
