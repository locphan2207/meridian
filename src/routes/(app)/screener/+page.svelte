<script lang="ts">
	import { goto } from '$app/navigation';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import FilterBar from '$lib/screener/FilterBar.svelte';
	import ScreenerTable from '$lib/screener/ScreenerTable.svelte';
	import NoMatches from '$lib/screener/NoMatches.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import { selection } from '$lib/state/selection.svelte';

	const sentence = $derived(
		`${screener.count} ${screener.count === 1 ? 'name matches' : 'names match'} your filters.`
	);

	// Cross-view rule: picking a name here sets the symbol *and* returns to
	// the terminal.
	function onopen(symbol: string) {
		selection.select(symbol);
		goto(`/terminal/${symbol}`);
	}
</script>

<ViewHeader eyebrow="Screener" {sentence}>
	{#snippet action()}
		<button class="reset" onclick={() => screener.reset()}>Reset filters</button>
	{/snippet}
</ViewHeader>

<FilterBar />

{#if screener.count === 0}
	<NoMatches />
{:else}
	<ScreenerTable {onopen} />
{/if}

<div class="footnote">
	Click a column head to sort · click a row to load it in the terminal · + adds to the watchlist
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
</style>
