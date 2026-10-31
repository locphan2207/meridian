<script lang="ts">
	import type { Spark } from '$lib/domain/relative';

	interface Props {
		spark: Spark;
	}

	let { spark }: Props = $props();

	/*
	 * Drawn in a 100-unit box stretched to the cell, with strokes that keep
	 * their width however it stretches. A few units of inset so the line's
	 * extremes are not cut in half by the edge.
	 */
	const INSET = 6;
	const y = (f: number) => INSET + f * (100 - 2 * INSET);

	/* One polyline per segment: the intraday `5D` breaks at each session. */
	const lines = $derived.by(() => {
		const cuts = [0, ...(spark.breaks ?? []), spark.points.length];
		return cuts.slice(1).map((end, k) =>
			spark.points
				.slice(cuts[k], end)
				.map(([px, py]) => `${(px * 100).toFixed(2)},${y(py).toFixed(2)}`)
				.join(' ')
		);
	});
</script>

<!-- Drawn, not animated: a sparkline sits over a polled feed, and the design's
     rule for that is "on arrival, never on a refresh" — so it is not even
     drawn on arrival. -->
<svg class="spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
	{#if spark.base !== undefined}
		<line class="base" x1="0" x2="100" y1={y(spark.base)} y2={y(spark.base)} />
	{/if}
	{#each lines as line, i (i)}
		<polyline class="line" data-dir={spark.dir} points={line} />
	{/each}
</svg>

<style>
	.spark {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
	}

	.base {
		stroke: var(--ink-border);
		stroke-width: 1;
		stroke-dasharray: 2 3;
		vector-effect: non-scaling-stroke;
	}

	.line {
		fill: none;
		stroke: var(--ink-tertiary);
		stroke-width: 1.25;
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}

	.line[data-dir='up'] {
		stroke: var(--up);
	}

	.line[data-dir='down'] {
		stroke: var(--down);
	}
</style>
