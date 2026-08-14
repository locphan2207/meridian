<script lang="ts">
	import { BAR_RANGES } from '$lib/data/api';
	import { terminal } from '$lib/state/terminal.svelte';
	import type { ChartReadout } from '$lib/domain/chart';
	import { NONE } from '$lib/domain/format';

	interface Props {
		/** Absent while the bars for this range are still in flight. */
		geometry: ChartReadout | undefined;
		changePct: string;
		dir?: 'up' | 'down';
	}

	let { geometry, changePct, dir }: Props = $props();

	// The range chips used to come from `domain/series.ts`, which generated the
	// bars as well as naming the ranges. The generator is gone; the range list is
	// part of the wire contract now, because the server has to answer for each.
	const RANGES = BAR_RANGES;

	// A dash rather than a stale number while bars are loading. The readout is
	// four figures with no label of their own, so showing the previous symbol's
	// would be indistinguishable from showing this one's.
	const readout = $derived(geometry ?? { o: NONE, h: NONE, l: NONE, c: NONE });

	// The design's drawing-tool row and indicator chips lived here while the
	// chart was hand-rolled SVG and neither could do anything. TradingView owns
	// both now — drawing via its side toolbar, indicators via its studies — so
	// carrying presentational copies of them would be duplicating live controls
	// with dead ones. What's left is what Meridian still owns: the range, and
	// the readout the widget can't hand back.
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

	<div class="ohlc">
		<span>O {readout.o}</span>
		<span>H {readout.h}</span>
		<span>L {readout.l}</span>
		<span>C {readout.c}</span>
		<span data-dir={dir}>{changePct}</span>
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
		font-size: 11px;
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
		font-size: 10.5px;
		color: var(--ink-caption);
		white-space: nowrap;
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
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
