<script lang="ts">
	import { CHECK_GROUPS } from '$lib/domain/checkNames';
	import { cellBox, gapAfter, placeOf, SHARE, type MeterScale } from '$lib/domain/meterCell';
	import type { Read } from '$lib/domain/theRead';

	/**
	 * The conviction meter at card size (#291): the band's meter, one cell a
	 * check from `meterCell` at the `SHARE` scale (92px), its cells sharing
	 * `width` and grouped as `CHECK_GROUPS` group them. **No check names
	 * under it** — at a quarter size they were 3px — so a card that wants the
	 * counts sets the tally beside it.
	 *
	 * ```svelte
	 * <CardMeter meter={read.meter} x={896} y={209} width={640} scale={SHARE_SIGNALS} />
	 * ```
	 *
	 * `scale` is `SHARE` unless a card's board measured another: the Signals
	 * card's meter is `SHARE_SIGNALS`, 104px tall (#294), and the Signals card
	 * is the one that draws it. The company card drew it at `SHARE` from #291
	 * until the owner removed it there, with its tally, on 22 November 2026.
	 */
	interface Props {
		/** `read.meter`, one verdict a check, in check order. */
		meter: Read['meter'];
		x: number;
		/** The meter box's top; its line is half the scale's height under it (46px at `SHARE`). */
		y: number;
		width: number;
		scale?: MeterScale;
	}

	let { meter, x, y, width, scale = SHARE }: Props = $props();

	const runs = CHECK_GROUPS.map((g) => g.checks.length);
	const cells = $derived.by(() => {
		const n = meter.length;
		let gaps = 0;
		for (let i = 0; i < n - 1; i++) gaps += gapAfter(scale, runs, i);
		const cw = (width - gaps) / Math.max(1, n);
		let at = x;
		return meter.map((verdict, i) => {
			const place = placeOf(verdict);
			const cell = { x: at, w: cw, place, box: cellBox(place, scale) };
			at += cw + gapAfter(scale, runs, i);
			return cell;
		});
	});
	const lineY = $derived(y + scale.height / 2 - 0.5);
</script>

<g data-card-meter>
	<rect x={x} y={lineY} width={width} height="1" class="line" />
	{#each cells as cell, i (i)}
		{#if cell.place === 'hollow'}
			<rect x={cell.x + 0.5} y={y + cell.box.top + 0.5} width={cell.w - 1} height={cell.box.height - 1} rx="3" class="cell hollow" />
		{:else}
			<rect x={cell.x} y={y + cell.box.top} width={cell.w} height={cell.box.height} rx="3" class="cell" data-place={cell.place} />
		{/if}
	{/each}
</g>

<style>
	.line {
		fill: var(--meter-line);
	}

	.cell[data-place='above'] {
		fill: var(--verdict-bull-strong);
	}

	.cell[data-place='below'] {
		fill: var(--verdict-bear-strong);
	}

	.cell[data-place='on'] {
		fill: var(--verdict-neutral);
	}

	.cell.hollow {
		fill: var(--panel);
		stroke: var(--verdict-absent);
	}
</style>
