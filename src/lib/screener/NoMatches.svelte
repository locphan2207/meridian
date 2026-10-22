<script lang="ts">
	import { screener } from '$lib/state/screener.svelte';

	// The design's rule for this state: name the filter doing the damage and
	// offer to drop that single filter — never a bare "no results".
	const blocking = $derived(screener.blocking);
	const activeCount = $derived(screener.active.length);
</script>

<div class="no-matches">
	<p class="headline">
		No names match {activeCount === 1 ? 'this filter' : `all ${activeCount} filters`}.
	</p>

	{#if blocking}
		<p class="body">
			Dropping <strong>{blocking.label}</strong> would leave
			{blocking.wouldShow}
			{blocking.wouldShow === 1 ? 'name' : 'names'}.
		</p>
	{:else}
		<p class="body">No single filter explains it — these conditions don't overlap at all.</p>
	{/if}

	<div class="actions">
		{#if blocking}
			<button class="ghost accent" onclick={() => screener.drop(blocking.group)}>
				Drop “{blocking.label}”
			</button>
		{/if}
		<button class="ghost" onclick={() => screener.reset()}>Reset all</button>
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
		font-size: calc(21px * var(--type-scale) + var(--type-lift));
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
		font-size: var(--text-row);
		padding: 5px 11px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-border-soft);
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
