<script lang="ts">
	import { watchlist } from '$lib/state/watchlist.svelte';

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') watchlist.add(watchlist.draft);
		if (event.key === 'Escape') watchlist.toggleAdd();
	}
</script>

<div class="add">
	<!-- `bind:value` two-way binds straight to the store field — the $state
	     proxy makes this work without a change handler. -->
	<!--
		The placeholder is not the label. It is the only thing naming this field
		visually, and a placeholder disappears the moment anything is typed and is
		announced inconsistently across screen readers — so the one control on the
		rail that takes free text was the one with no reliable name. The visible
		placeholder stays as the affordance; the aria-label is what makes it
		addressable, and it says what the field does rather than repeating the
		two words already on screen.
	-->
	<!-- svelte-ignore a11y_autofocus -->
	<input
		class="field"
		placeholder="Add symbol"
		aria-label="Add a symbol to the watchlist"
		autofocus
		bind:value={watchlist.draft}
		{onkeydown}
	/>

	{#if watchlist.suggestions.length}
		<div class="chips">
			{#each watchlist.suggestions as symbol (symbol)}
				<button class="chip" onclick={() => watchlist.add(symbol)}>{symbol}</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.add {
		padding: 8px 10px;
		border-bottom: 1px solid var(--ink-rule-soft);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.field {
		width: 100%;
		height: 28px;
		padding: 0 8px;
		font-size: var(--text-figure);
		background: var(--raised);
		border: 1px solid var(--accent);
		border-radius: var(--r-control);
	}

	/* A focused input under 16px makes iOS Safari zoom the page, and the
	 * row's figure size is 14 even with the lift — so wherever the type is
	 * lifted, a phone or a tablet, the field takes the control size every
	 * other input uses, and the height to hold it. The overlay that holds this
	 * row reaches up to 1279, but from 1024 the lift is 0 and so is the zoom
	 * risk from a touch keyboard; those widths keep the desk's 12px. */
	@media (max-width: 1023px) {
		.field {
			height: 36px;
			font-size: var(--text-control);
		}
	}

	.field::placeholder {
		color: var(--ink-caption);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.chip {
		font-size: var(--text-caption);
		padding: 2px 6px;
		border-radius: var(--r-pill);
		border: 1px solid var(--ink-border-soft);
		color: var(--ink-secondary);
		transition:
			border-color var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.chip:hover {
		border-color: var(--accent);
		color: var(--accent-text);
	}
</style>
