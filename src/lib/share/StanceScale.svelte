<script lang="ts">
	import { CARD_TYPE, stanceAt } from '$lib/domain/shareCard';
	import { scaleLabel } from '$lib/domain/theRead';

	/**
	 * The stance scale at card size (#291): the terminal's seven-step line
	 * (#200, `TheRead.svelte`) drawn into a share card's `<svg>` — a 420px
	 * line with seven ticks, the middle one taller, the meridian mark (a ring
	 * with a bar through it) at 36px on the read's step in its side's tone,
	 * and "bearish" and "bullish" at its ends at the 28px floor.
	 *
	 * **No step, no scale**, as in the terminal: "are neutral" and "not yet
	 * readable" are not on it, and nothing is drawn — the card keeps the row's
	 * room, so the meter does not move up under a neutral read.
	 *
	 * ```svelte
	 * <StanceScale step={read.step} stance={read.stance} x={64} y={304} />
	 * ```
	 *
	 * `x` is where "bearish" starts and `y` the line's middle, in card units.
	 * `width` is the line's length: 420 unless a board measured another (the
	 * Signals card's is 380, #294). The Signals card is the one that draws it;
	 * the company card drew it from #291 until the owner removed it there on
	 * 22 November 2026.
	 */
	interface Props {
		/** `read.step`, −3 to 3; undefined draws nothing. */
		step: number | undefined;
		/** `read.stance`, for the accessible name. */
		stance: string;
		x: number;
		y: number;
		width?: number;
	}

	let { step, stance, x, y, width: W = 420 }: Props = $props();

	/** The board's measures: "bearish" and its 18px gap, a 36px ring with a 3px stroke. */
	const LEAD = 113.9;
	const GAP = 18;
	const RING = 36;
	const STROKE = 3;

	const at = $derived(stanceAt(step));
	const lineX = $derived(x + LEAD);
	const tone = $derived(step === undefined || step === 0 ? 'ink' : step > 0 ? 'bull' : 'bear');
</script>

{#if at !== undefined && step !== undefined}
	<g role="img" aria-label={scaleLabel(stance, step)} data-stance-scale data-step={step}>
		<!-- The words sit off the line's ends, each anchored at its own gap, so a wider face cannot run into the line. -->
		<text x={lineX - GAP} y={y + 9} font-size={CARD_TYPE.floor} text-anchor="end" class="end">bearish</text>
		<rect x={lineX} y={y - 1} width={W} height="2" class="track" />
		{#each [0, 1, 2, 3, 4, 5, 6] as k (k)}
			{@const h = k === 3 ? 32 : 18}
			<rect x={lineX + (k / 6) * W - 1} y={y - h / 2} width="2" height={h} class="tick" />
		{/each}
		<g data-mark data-tone={tone} class="mark">
			<circle cx={lineX + at * W} cy={y} r={(RING - STROKE) / 2} stroke-width={STROKE} class="ring" />
			<rect x={lineX + at * W - (RING / 2 - STROKE)} y={y - STROKE / 2} width={RING - 2 * STROKE} height={STROKE} class="bar" />
		</g>
		<text x={lineX + W + GAP} y={y + 9} font-size={CARD_TYPE.floor} class="end">bullish</text>
	</g>
{/if}

<style>
	.end {
		dominant-baseline: alphabetic;
		font-family: var(--font-ui);
		fill: var(--ink-label);
	}

	.track {
		fill: var(--meter-line);
	}

	.tick {
		fill: var(--ink-mark-faint);
	}

	.ring {
		fill: var(--panel);
		stroke: var(--ink-body);
	}

	.bar {
		fill: var(--ink-body);
	}

	.mark[data-tone='bull'] .ring {
		stroke: var(--verdict-bull-text);
	}

	.mark[data-tone='bull'] .bar {
		fill: var(--verdict-bull-text);
	}

	.mark[data-tone='bear'] .ring {
		stroke: var(--verdict-bear-text);
	}

	.mark[data-tone='bear'] .bar {
		fill: var(--verdict-bear-text);
	}
</style>
