<script lang="ts">
	import { goto } from '$app/navigation';
	import { metrics } from '$lib/state/metrics.svelte';
	import { screener } from '$lib/state/screener.svelte';

	// The design's rule for this state: name the filter doing the damage and
	// offer to drop that single filter — never a bare "no results". The server
	// works it out over every listing (`runScreen`'s `blocking`). The offer
	// removes that filter's token from the query bar, which outlines it while
	// the result is empty (#208).
	const blocking = $derived(screener.result?.blocking);
	const pill = $derived(blocking ? screener.pills[blocking.index] : undefined);
	const activeCount = $derived(screener.query.filters.length);
	const nav = (href: string) => {
		metrics.track('screener.filter');
		return goto(href, { keepFocus: true, noScroll: true });
	};
</script>

<div class="no-matches">
	<p class="headline">
		No names match {activeCount === 1 ? 'this filter' : `all ${activeCount} filters`}.
	</p>

	{#if blocking && pill}
		<p class="body">
			<strong>{pill.label}</strong> emptied it: without it,
			{blocking.wouldShow.toLocaleString('en-US')}
			{blocking.wouldShow === 1 ? 'name matches' : 'names match'}.
		</p>
	{:else}
		<p class="body">No single filter explains it — these conditions don't overlap at all.</p>
	{/if}

	<div class="actions">
		{#if blocking && pill}
			<button class="ghost accent" onclick={() => nav(screener.withoutFilter(blocking.index))}>
				Drop “{pill.label}”
			</button>
		{/if}
		<button class="ghost" onclick={() => nav(screener.resetHref())}>Reset all</button>
	</div>
</div>

<style>
	.no-matches {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 48px 24px;
		text-align: center;
	}

	.headline {
		margin: 0;
		font-family: var(--font-display);
		font-size: calc(22px * var(--type-scale) + var(--type-lift));
		letter-spacing: -0.012em;
	}

	.body {
		margin: 0;
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
		max-width: 46ch;
		line-height: 1.45;
	}

	.body strong {
		font-weight: 500;
		color: var(--ink-body);
	}

	.actions {
		display: flex;
		gap: 8px;
		margin-top: 8px;
	}

	.ghost {
		min-height: var(--target);
		font-size: var(--text-row);
		padding: 4px 12px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-line-strong);
		color: var(--ink-value);
		transition: background var(--dur-hover) var(--ease);
	}

	.ghost:hover {
		background: rgb(var(--ink) / 0.11);
	}

	.ghost.accent {
		border-color: var(--accent);
		color: var(--accent-text);
	}

	.ghost.accent:hover {
		background: var(--accent-hover);
	}
</style>
