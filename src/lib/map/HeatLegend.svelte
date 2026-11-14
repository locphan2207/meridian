<script lang="ts">
	import { HEAT_BOUND, heatSwatches } from '$lib/domain/heat';
	import { pct } from '$lib/domain/format';

	/*
	 * Discrete blocks, not a gradient.
	 *
	 * The scale is continuous (`heatColor` in `domain/heat.ts`), but a smooth
	 * ramp makes reading a tile back to a number harder, because there is no edge
	 * to line it up against. Thirteen blocks sample it at half a percent each,
	 * with flat as the middle block; the labelled ones are every second block,
	 * which is why they can sit in the same grid and land exactly under their own
	 * swatch.
	 */
	const STEPS = 13;
	const swatches = heatSwatches(STEPS);
	const ticks = Array.from({ length: 7 }, (_, i) => -HEAT_BOUND + i);
</script>

<div class="legend" aria-hidden="true">
	<div class="ramp">
		{#each swatches as swatch, i (i)}
			<span style:background={swatch}></span>
		{/each}
	</div>
	<div class="ticks">
		{#each ticks as tick, i (tick)}
			<!-- The middle tick is the boundary itself, so it takes no sign: "+0%"
			     claims a direction for the one value that has none. -->
			<span style:grid-column={i * 2 + 1}>{tick === 0 ? '0%' : pct(tick, 0)}</span>
		{/each}
	</div>
</div>

<style>
	.legend {
		display: flex;
		flex-direction: column;
		gap: 3px;
		margin-bottom: 2px;
	}

	.ramp,
	.ticks {
		display: grid;
		grid-template-columns: repeat(13, 17px);
	}

	.ramp span {
		height: 8px;
	}

	.ticks span {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
		text-align: center;
		/* Each tick owns one swatch's column and is allowed to spill either side
		 * of it, which is what keeps "−3%" centred on the block it names rather
		 * than squeezed into 17px or nudged off it. */
		overflow: visible;
		white-space: nowrap;
	}
</style>
