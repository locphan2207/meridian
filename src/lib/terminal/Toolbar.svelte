<script lang="ts">
	import { BAR_RANGES } from '$lib/data/api';
	import { terminal } from '$lib/state/terminal.svelte';
	import type { BarReadout, RangeSummary } from '$lib/domain/chart';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		/**
		 * What the range did (`rangeSummary`): absent while its bars are in
		 * flight. The page computes it from the bars the chart draws.
		 */
		summary: RangeSummary | undefined;
		/** The bar under the chart's pointer, which replaces the summary while there is one. */
		hover?: BarReadout;
		/**
		 * The bars behind the readout have not come back yet.
		 *
		 * `summary` alone cannot say this. It is `undefined` both while the bars
		 * are in flight and while `5D`'s other reads are, and a dash in either
		 * case would be a settled-looking answer to a question still on the
		 * wire — so the figures are skeletons until it lands.
		 */
		pending?: boolean;
	}

	let { summary, hover, pending = false }: Props = $props();

	// The range chips used to come from `domain/series.ts`, which generated the
	// bars as well as naming the ranges. The generator is gone; the range list is
	// part of the wire contract now, because the server has to answer for each.
	const RANGES = BAR_RANGES;

	// The design's drawing-tool row and indicator chips lived here while the
	// chart was hand-rolled SVG and neither could do anything. They were removed
	// when TradingView took the chart, and stay removed now Meridian draws it
	// again: the chart is a line with a crosshair, and a row of dead controls
	// would promise more. What's left is the range, and the readout: what the
	// range did, or the bar under the pointer. It used to be the last bar's
	// open, high, low and close, which on the session's bar repeated the quote
	// header one row up.
</script>

<div class="toolbar">
	<div class="segmented">
		{#each RANGES as range (range)}
			<button
				class="segment"
				class:active={terminal.range === range}
				onclick={() => (terminal.range = range)}
			>
				{range}
			</button>
		{/each}
	</div>

	<div class="spacer"></div>

	<div class="readout">
		{#if hover}
			<span class="label">{hover.date}</span>
			<span><span class="label">O</span> {hover.o}</span>
			<span><span class="label">H</span> {hover.h}</span>
			<span><span class="label">L</span> {hover.l}</span>
			<span><span class="label">C</span> {hover.c}</span>
		{:else if pending || !summary}
			<!-- The labels that are known stay; only the figures are withheld. -->
			<span class="loading">
				<span class="label">Since</span>
				<Skeleton width="40px" height="9px" />
				<Skeleton width="44px" height="9px" />
			</span>
			<span class="loading"><span class="label">High</span> <Skeleton width="40px" height="9px" /></span>
			<span class="loading"><span class="label">Low</span> <Skeleton width="40px" height="9px" /></span>
		{:else}
			<span>
				<span class="label">{summary.since}</span>
				<span data-dir={summary.dir}>{summary.pct}</span>
				{summary.abs}
			</span>
			<span><span class="label">High</span> {summary.high}</span>
			<span><span class="label">Low</span> {summary.low}</span>
		{/if}
	</div>
</div>

<style>
	.toolbar {
		flex: none;
		min-height: 32px;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 0 14px;
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	.segmented {
		display: flex;
		gap: 1px;
		padding: 2px;
		background: var(--raised);
		border-radius: var(--r-control);
	}

	.segment {
		font-size: var(--text-small);
		padding: 3px 9px;
		border-radius: 6px;
		color: var(--ink-tertiary);
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.segment:hover:not(.active) {
		color: var(--ink-body);
	}

	.segment.active {
		background: var(--accent-segment);
		color: var(--accent-text);
	}

	.spacer {
		flex: 1;
	}

	/* The figures in the readout ink, their labels a step quieter; only the
	   move takes a direction's colour. Wraps between figures rather than
	   inside one, so a narrow column loses High and Low to a second line before
	   anything is pushed sideways. */
	.readout {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		align-items: baseline;
		gap: 2px 14px;
		min-width: 0;
		font-size: var(--text-small);
		color: var(--ink-secondary);
	}

	.readout > span {
		white-space: nowrap;
	}

	.label {
		color: var(--ink-tertiary);
	}

	/* Keeps the placeholder inline with its label and on the same baseline the
	   digits use, so the row doesn't change height when the bars land. */
	.readout .loading {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	/* Below 768 the readout takes a line of its own under the chips, flush
	   left, and wraps again within it if it must. */
	@media (max-width: 767px) {
		.toolbar {
			flex-wrap: wrap;
			row-gap: 4px;
			padding: 0 10px;
		}

		.segmented {
			margin-top: 2px;
		}

		.spacer {
			display: none;
		}

		.readout {
			flex-basis: 100%;
			justify-content: flex-start;
			padding-bottom: 6px;
		}
	}
</style>
