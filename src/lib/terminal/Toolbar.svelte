<script lang="ts">
	import Crosshair from 'phosphor-svelte/lib/Crosshair';
	import TrendUp from 'phosphor-svelte/lib/TrendUp';
	import LineSegments from 'phosphor-svelte/lib/LineSegments';
	import FlowArrow from 'phosphor-svelte/lib/FlowArrow';
	import SelectionAll from 'phosphor-svelte/lib/SelectionAll';
	import TextT from 'phosphor-svelte/lib/TextT';
	import Ruler from 'phosphor-svelte/lib/Ruler';
	import Magnet from 'phosphor-svelte/lib/Magnet';
	import Trash from 'phosphor-svelte/lib/Trash';

	import { RANGES } from '$lib/domain/series';
	import { terminal } from '$lib/state/terminal.svelte';
	import type { ChartGeometry } from '$lib/domain/chart';

	interface Props {
		geometry: ChartGeometry;
		changePct: string;
		dir: 'up' | 'down';
	}

	let { geometry, changePct, dir }: Props = $props();

	// Drawing tools are presentational in this build — the design specifies the
	// row but no behaviour beyond the first being active.
	const TOOLS = [
		{ icon: Crosshair, label: 'Crosshair' },
		{ icon: TrendUp, label: 'Trend line' },
		{ icon: LineSegments, label: 'Segments' },
		{ icon: FlowArrow, label: 'Arrow' },
		{ icon: SelectionAll, label: 'Selection' },
		{ icon: TextT, label: 'Text' },
		{ icon: Ruler, label: 'Measure' },
		{ icon: Magnet, label: 'Magnet' },
		{ icon: Trash, label: 'Clear drawings' }
	];

	const INDICATORS = ['MA 20', 'VOL', 'RSI 14', 'MACD'];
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

	<span class="divider"></span>

	<div class="tools">
		{#each TOOLS as tool, i (tool.label)}
			<button class="tool" class:active={i === 0} aria-label={tool.label}>
				<tool.icon size={15} />
			</button>
		{/each}
	</div>

	<span class="divider"></span>

	<div class="indicators">
		{#each INDICATORS as indicator (indicator)}
			<span class="indicator">{indicator}</span>
		{/each}
		<button class="add-indicator">+ Indicator</button>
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

	.divider {
		width: 1px;
		height: 16px;
		background: var(--ink-border-faint);
		display: block;
		flex: none;
	}

	.tools {
		display: flex;
		gap: 9px;
		color: var(--ink-tertiary);
	}

	.tool {
		display: grid;
		place-items: center;
		transition: color var(--dur-hover) var(--ease);
	}

	.tool:hover {
		color: var(--ink-body);
	}

	.tool.active {
		color: var(--accent);
	}

	.indicators {
		display: flex;
		gap: 6px;
		font-size: 10.5px;
	}

	.indicator {
		padding: 2px 7px;
		border-radius: var(--r-pill);
		background: var(--accent-chip);
		color: var(--accent-text);
		white-space: nowrap;
	}

	.add-indicator {
		padding: 2px 7px;
		border-radius: var(--r-pill);
		border: 1px dashed var(--ink-border);
		color: rgb(var(--ink) / 0.6);
		font-size: 10.5px;
		white-space: nowrap;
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

	/* Drawing tools and indicator chips are the first to go as width tightens. */
	@media (max-width: 1279px) {
		.tools {
			display: none;
		}
	}

	/* Below 768 only the range chips survive, per the design's stated order. */
	@media (max-width: 767px) {
		.indicators,
		.ohlc,
		.divider {
			display: none;
		}

		.toolbar {
			padding: 0 10px;
		}
	}
</style>
