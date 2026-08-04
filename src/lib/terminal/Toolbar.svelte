<script lang="ts">
	import { RANGES } from '$lib/domain/series';
	import { terminal } from '$lib/state/terminal.svelte';
	import type { ChartReadout } from '$lib/domain/chart';

	interface Props {
		geometry: ChartReadout;
		changePct: string;
		dir: 'up' | 'down';
	}

	let { geometry, changePct, dir }: Props = $props();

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
		<span>O {geometry.o}</span>
		<span>H {geometry.h}</span>
		<span>L {geometry.l}</span>
		<span>C {geometry.c}</span>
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
