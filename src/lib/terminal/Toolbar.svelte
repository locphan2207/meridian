<script lang="ts">
	import { BAR_RANGES } from '$lib/data/api';
	import { terminal } from '$lib/state/terminal.svelte';
	import type { ChartReadout } from '$lib/domain/chart';
	import { NONE } from '$lib/domain/format';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		/** Absent while the bars for this range are still in flight. */
		geometry: ChartReadout | undefined;
		changePct: string;
		dir?: 'up' | 'down';
		/**
		 * The bars behind the readout have not come back yet.
		 *
		 * `geometry` alone cannot say this. It is `undefined` both while the bars
		 * are in flight and when the range genuinely returned none, and those want
		 * opposite marks — so this row printed `O — H — L — C —` through every
		 * load and every range change, four settled-looking answers to a question
		 * still on the wire.
		 */
		pending?: boolean;
	}

	let { geometry, changePct, dir, pending = false }: Props = $props();

	// The range chips used to come from `domain/series.ts`, which generated the
	// bars as well as naming the ranges. The generator is gone; the range list is
	// part of the wire contract now, because the server has to answer for each.
	const RANGES = BAR_RANGES;

	// A dash rather than a stale number while bars are loading. The readout is
	// four figures with no label of their own, so showing the previous symbol's
	// would be indistinguishable from showing this one's.
	const readout = $derived(geometry ?? { o: NONE, h: NONE, l: NONE, c: NONE });

	// The design's drawing-tool row and indicator chips lived here while the
	// chart was hand-rolled SVG and neither could do anything. They were removed
	// when TradingView took the chart, and stay removed now Meridian draws it
	// again: the chart is a line with a crosshair, and a row of dead controls
	// would promise more. What's left is the range, and the readout of the last
	// bar.
</script>

<div class="toolbar">
	<div class="segmented">
		{#each RANGES as range (range)}
			<button
				class="segment target"
				class:active={terminal.range === range}
				onclick={() => (terminal.range = range)}
			>
				{range}
			</button>
		{/each}
	</div>

	<div class="spacer"></div>

	<div class="ohlc">
		{#if pending}
			<!-- The letters stay: which four figures are coming is known even while
			     the figures are not. Only the values are withheld. -->
			{#each ['O', 'H', 'L', 'C'] as letter (letter)}
				<span class="loading">{letter} <Skeleton width="34px" height="9px" /></span>
			{/each}
			<span class="loading"><Skeleton width="40px" height="9px" /></span>
		{:else}
			<span>O {readout.o}</span>
			<span>H {readout.h}</span>
			<span>L {readout.l}</span>
			<span>C {readout.c}</span>
			<span data-dir={dir}>{changePct}</span>
		{/if}
	</div>
</div>

<style>
	.toolbar {
		flex: none;
		height: 32px;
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

	.ohlc {
		display: flex;
		gap: 10px;
		font-size: var(--text-caption);
		color: var(--ink-caption);
		white-space: nowrap;
	}

	/* Keeps the placeholder inline with its letter and on the same baseline the
	   digits use, so the row doesn't change height when the bars land. */
	.ohlc .loading {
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

	/*
	 * Touch: each chip is 44 wide and takes a 44px press (`.target`), and the
	 * bar is that tall, plus its rule, so the press stays inside it (#189).
	 * The chips were 36×23 at 390. The drawn chip keeps its size in height.
	 */
	@media (max-width: 1023px) {
		.toolbar {
			height: calc(var(--target) + 1px);
		}

		.segment {
			min-width: var(--target);
		}
	}

	/* Below 768 only the range chips survive, per the design's stated order. */
	@media (max-width: 767px) {
		.ohlc {
			display: none;
		}

		.toolbar {
			padding: 0 10px;
		}
	}
</style>
