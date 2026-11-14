<script lang="ts">
	import type { CheckVerdict } from '$lib/domain/checks';
	import { MINI, cellBox, meterWidth, placeOf } from '$lib/domain/meterCell';

	interface Props {
		/** The verdicts, in check order. */
		meter: readonly CheckVerdict[];
		/** `soft` for the rail's rows, `strong` for the condensed bar (the band's own pair). */
		tone: 'soft' | 'strong';
	}

	let { meter, tone }: Props = $props();

	/*
	 * The meter at the rail's size: a meridian with no line drawn (#196).
	 *
	 * 86×11, eleven 6px cells 2px apart; a bullish cell is a 4.5px bar above
	 * the middle, a bearish one the same below it, a neutral a 2px bar at the
	 * middle and a check with no data a 5×3 outline there — every box from
	 * `cellBox(…, MINI)`, the table the band's meter draws from too. Direction
	 * is position, so a scan down the rail reads which rows lean which way
	 * without telling the soft green from the soft red.
	 *
	 * SVG rather than boxes, because the rail's figures are half pixels (4.5)
	 * and a rect is drawn at them where a box would be rounded to the device's
	 * pixel and the two halves of the meter would differ by one.
	 *
	 * Not animated on arrival; see `RowMeter`. Keyed by index, so a refresh
	 * updates each cell in place: a flipped verdict moves to its side at once
	 * and crosses over in colour.
	 */
	const width = $derived(meterWidth(MINI, meter.length) ?? 0);
	const cell = MINI.cell ?? 0;
	const cells = $derived(
		meter.map((verdict, i) => {
			const place = placeOf(verdict);
			const box = cellBox(place, MINI);
			return {
				place,
				x: i * (cell + MINI.gap) + box.inset,
				y: box.top,
				w: cell - 2 * box.inset,
				h: box.height
			};
		})
	);
</script>

<svg
	class="mini"
	data-tone={tone}
	width={width}
	height={MINI.height}
	viewBox="0 0 {width} {MINI.height}"
	aria-hidden="true"
>
	{#each cells as c, i (i)}
		{#if c.place === 'hollow'}
			<!-- The outline inside the box, as an inset 1px ring would be. -->
			<rect
				class="cell"
				data-place={c.place}
				x={c.x + 0.5}
				y={c.y + 0.5}
				width={c.w - 1}
				height={c.h - 1}
			/>
		{:else}
			<rect class="cell" data-place={c.place} x={c.x} y={c.y} width={c.w} height={c.h} />
		{/if}
	{/each}
</svg>

<style>
	.mini {
		display: block;
		flex: none;
		overflow: visible;
	}

	.cell {
		fill: var(--verdict-neutral);
		transition: fill var(--dur-view) var(--ease);
	}

	.mini[data-tone='soft'] .cell[data-place='above'] {
		fill: var(--verdict-bull);
	}

	.mini[data-tone='soft'] .cell[data-place='below'] {
		fill: var(--verdict-bear);
	}

	.mini[data-tone='strong'] .cell[data-place='above'] {
		fill: var(--verdict-bull-strong);
	}

	.mini[data-tone='strong'] .cell[data-place='below'] {
		fill: var(--verdict-bear-strong);
	}

	.cell[data-place='hollow'] {
		fill: none;
		stroke: var(--verdict-absent);
		stroke-width: 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.cell {
			transition: none;
		}
	}
</style>
