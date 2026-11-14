<script lang="ts">
	import type { SearchResult } from '$lib/domain/search';
	import { direction, pct } from '$lib/domain/format';

	interface Props {
		result: SearchResult;
		selected: boolean;
		/** Row ids let the input point at the cursor via aria-activedescendant. */
		id: string;
		onrun: (result: SearchResult) => void;
	}

	let { result, selected, id, onrun }: Props = $props();

	const hasChange = $derived(result.change !== undefined);
	// The meta chip is the fallback for rows that don't quote a move.
	const showMeta = $derived(Boolean(result.meta) && !hasChange);
</script>

{#snippet body()}
	<span class="lead">{result.lead}</span>

	{#if hasChange}
		<span class="right">
			{#if result.value}<span class="value">{result.value}</span>{/if}
			<span class="change" data-dir={direction(result.change ?? 0)}>{pct(result.change ?? 0)}</span>
		</span>
	{:else if showMeta}
		<span class="meta">{result.meta}</span>
	{/if}

	<span class="sub">{result.sub}</span>
{/snippet}

{#if result.action}
	<button
		{id}
		class="row {result.kind}"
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
		class:selected
		role="option"
		aria-selected={selected}
		title={result.kind === 'listing' ? 'No modelled data for this name yet' : undefined}
	>
		{@render body()}
	</div>
{/if}

<style>
	.row {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 2px 14px;
		width: 100%;
		padding: 7px 12px;
		border-radius: var(--r-control);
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
		box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.35);
	}

	.lead {
		font-size: calc(14.5px * var(--type-scale) + var(--type-lift));
		font-weight: 600;
		letter-spacing: -0.005em;
	}

	/* A headline is prose, not a label — it reads lighter and truncates. */
	.row.news .lead {
		font-size: var(--text-lead);
		font-weight: 400;
		max-width: 440px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.row.hint .lead {
		color: var(--accent-text);
		font-variant-numeric: tabular-nums;
	}

	/* The price on a listing row is real; the ticker is dimmed because it's the
	   part that goes nowhere. */
	.row.listing .lead {
		color: var(--ink-secondary);
	}

	.sub {
		grid-column: 1;
		font-size: var(--text-small);
		color: var(--ink-caption);
	}

	.right {
		display: flex;
		align-items: baseline;
		gap: 9px;
		justify-self: end;
	}

	.value {
		font-family: var(--font-num);
		font-size: var(--text-figure);
		color: var(--ink-secondary);
		font-variant-numeric: tabular-nums;
	}

	.change {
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

	.meta {
		font-family: var(--font-num);
		justify-self: end;
		padding: 1px 6px;
		border: 1px solid var(--ink-border-faint);
		border-radius: var(--r-pill);
		font-size: var(--text-tag);
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.6);
	}
</style>
