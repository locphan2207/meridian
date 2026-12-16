<script lang="ts">
	import type { CheckVerdict } from '$lib/domain/checks';
	import { GLYPH, GLYPH_LINE, cellBox, placeOf } from '$lib/domain/meterCell';

	let { verdict }: { verdict: CheckVerdict } = $props();

	/*
	 * One check's meter cell, alone (#201): a bar above the line for bullish,
	 * below it for bearish, a pill on it for neutral, the same pill hollow for
	 * no data — the band's four shapes at `GLYPH`, from the table every meter
	 * draws from, so a Signal Board row is matched to its bar by shape. The
	 * screener draws an arrow instead: its Today column is not Signal Read (#417).
	 *
	 * Boxes rather than SVG: the figures are whole or half pixels at a fixed
	 * size, and a box takes the meter's radius token where an SVG rect would
	 * need a literal. Decorative — the word beside it says the verdict.
	 */
	const place = $derived(placeOf(verdict));
	const box = $derived(cellBox(place, GLYPH));
</script>

<span
	class="mark"
	aria-hidden="true"
	style:--glyph-w="{GLYPH_LINE}px"
	style:--glyph-h="{GLYPH.height}px"
	style:--glyph-cell="{GLYPH.cell}px"
>
	<span class="cell" data-place={place} style:top="{box.top}px" style:height="{box.height}px"></span>
</span>

<style>
	.mark {
		position: relative;
		display: block;
		flex: none;
		width: var(--glyph-w);
		height: var(--glyph-h);
	}

	/* The meridian: the line through the middle, the width of the mark. */
	.mark::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: calc(50% - 0.5px);
		height: 1px;
		background: var(--meter-line);
	}

	.cell {
		position: absolute;
		left: calc((var(--glyph-w) - var(--glyph-cell)) / 2);
		width: var(--glyph-cell);
		border-radius: var(--r-bar);
		background: var(--verdict-neutral);
	}

	.cell[data-place='above'] {
		background: var(--verdict-bull-strong);
	}

	.cell[data-place='below'] {
		background: var(--verdict-bear-strong);
	}

	/* No reading, so no fill (rule 1): the surface it sits on, which hides the
	   line, ringed at the meter's no-data ink. The host sets `--mark-surface`. */
	.cell[data-place='hollow'] {
		background: var(--mark-surface, var(--panel));
		box-shadow: inset 0 0 0 1px var(--verdict-absent);
	}
</style>
