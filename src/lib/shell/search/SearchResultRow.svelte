<script lang="ts">
	import type { SearchResult } from '$lib/domain/search';
	import { direction, pct } from '$lib/domain/format';
	import NoteText from '$lib/notes/NoteText.svelte';

	interface Props {
		result: SearchResult;
		selected: boolean;
		/** Row ids let the input point at the cursor via aria-activedescendant. */
		id: string;
		onrun: (result: SearchResult) => void;
	}

	let { result, selected, id, onrun }: Props = $props();

	const hasChange = $derived(result.change !== undefined);
	// The meta word is the fallback for rows that don't quote a move.
	const showMeta = $derived(Boolean(result.meta) && !hasChange);
</script>

{#snippet body()}
	<span class="text">
		<span class="lead">{result.lead}</span>
		{#if result.note}
			<span class="sub note"><NoteText text={result.note.text} highlight={result.note.highlight} /></span>
		{:else if result.sub}
			<span class="sub">{result.sub}</span>
		{/if}
	</span>

	{#if hasChange}
		{#if result.value}<span class="value">{result.value}</span>{/if}
		<span class="change" data-dir={direction(result.change ?? 0)}>{pct(result.change ?? 0)}</span>
	{:else if showMeta}
		<span class="meta">{result.meta}</span>
	{/if}

	<!-- The Enter hint, on the cursor's row at the desk; a phone has no Enter key to name. -->
	{#if selected && result.action}<kbd class="enter" aria-hidden="true">↵</kbd>{/if}
{/snippet}

{#if result.action}
	<button
		{id}
		class="row {result.kind}"
		data-kind={result.kind}
		class:selected
		role="option"
		aria-selected={selected}
		tabindex="-1"
		onclick={() => onrun(result)}
	>
		{@render body()}
	</button>
{:else}
	<!--
		Nothing to run: the Try group teaches syntax, and a listing is a name the
		terminal has no modelled data for. Both are worth reading, neither is a
		button — the same split the screener and the market map already make.
	-->
	<div
		{id}
		class="row {result.kind}"
		data-kind={result.kind}
		class:selected
		role="option"
		aria-selected={selected}
		title={result.kind === 'listing' ? 'No modelled data for this name yet' : undefined}
	>
		{@render body()}
	</div>
{/if}

<style>
	/*
	 * A row (#248): the symbol over its name on the left, then the price and
	 * the day's move, or the type as a plain word ("ETF") where there is no
	 * move to quote. 50px at the desk, 56px on a phone. The cursor's row is
	 * the accent wash with a 1px accent outline and the Enter hint.
	 */
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		min-height: var(--search-row-h);
		padding: 0 12px;
		border-radius: var(--r-tile);
		text-align: left;
		transition: background var(--dur-hover) var(--ease);
	}

	/* Scoped to the button: a row that doesn't run shouldn't light up as though
	   it might. */
	button.row:hover {
		background: rgb(var(--ink) / 0.06);
	}

	.row.selected {
		background: var(--accent-selected);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.lead {
		font-size: calc(15px * var(--type-scale) + var(--type-lift));
		font-weight: 600;
		line-height: 1.2;
		letter-spacing: -0.005em;
	}

	/* A headline is prose, not a label — it reads lighter and truncates. */
	.row.news .lead {
		font-size: var(--text-lead);
		font-weight: 400;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* A note's line is one line: the text's own wrapping gives way to the ellipsis. */
	.sub.note :global(.note-text) {
		white-space: nowrap;
		overflow-wrap: normal;
	}

	.row.more .lead {
		font-size: var(--text-row);
		font-weight: 400;
		color: var(--ink-secondary);
	}

	.row.hint .lead {
		color: var(--accent-text);
		font-variant-numeric: tabular-nums;
	}

	/* The name: one line, truncated, so every row keeps its height. */
	.sub {
		font-size: var(--text-row);
		color: var(--ink-secondary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.value {
		flex: none;
		font-family: var(--font-num);
		font-size: var(--text-lead);
		font-variant-numeric: tabular-nums;
	}

	.change {
		flex: none;
		font-family: var(--font-num);
		font-size: var(--text-figure);
		font-variant-numeric: tabular-nums;
	}

	.change[data-dir='up'] {
		color: var(--up-text);
	}

	.change[data-dir='down'] {
		color: var(--down-text);
	}

	/* The type as plain small text: no box, no capitals forced on it. */
	.meta {
		flex: none;
		font-size: var(--text-small);
		color: var(--ink-label);
	}

	.enter {
		flex: none;
		padding: 2px 6px;
		border-radius: 5px;
		background: var(--search-kbd);
		color: var(--ink-secondary);
		font-family: var(--font-num);
		font-size: var(--text-tag);
		line-height: 1.35;
	}

	@media (max-width: 767px) {
		.row {
			min-height: var(--search-row-h-touch);
		}

		.enter {
			display: none;
		}
	}
</style>
