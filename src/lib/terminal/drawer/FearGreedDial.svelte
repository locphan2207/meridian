<script lang="ts">
	import { NONE } from '$lib/domain/format';
	import type { Sentiment } from '$lib/domain/sentiment';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		s: Sentiment;
		/**
		 * The tape carrying the index has not answered yet.
		 *
		 * The dial already refuses to draw a needle without a score, and that is
		 * right — 50 would assert neutrality, which is a reading rather than the
		 * absence of one. But the readout beneath it printed `—` under the label
		 * the whole time, so an empty gauge over a dash said "there is no fear and
		 * greed index today" during the second before it arrived.
		 */
		pending?: boolean;
	}

	let { s, pending = false }: Props = $props();

	// Semicircular gauge: r=54 sweeping 180°, so the arc length is π·r.
	const R = 54;
	const ARC = Math.PI * R;

	/*
	 * The index is market-wide and may not have arrived. A dial has no honest
	 * resting position — pointing the needle at 50 would assert neutrality, which
	 * is a reading rather than the absence of one — so the arc and needle are
	 * simply not drawn until there is a score.
	 */
	const score = $derived(s.fg);

	/*
	 * A full-length dash pushed back by the unfilled remainder, rather than a
	 * two-value `stroke-dasharray` sized to the reading.
	 *
	 * Both draw the identical arc. The difference is that this leaves the gauge
	 * with exactly one number that means "how far round", so the sweep is a
	 * transition on one property instead of an interpolation between two dash
	 * patterns — which browsers will do, but only if both patterns have the same
	 * number of entries, and which reads as the gap shrinking rather than the arc
	 * growing.
	 */
	const offset = $derived(score === undefined ? undefined : ARC * (1 - score / 100));

	// -90° puts the needle at the left end; 1.8° per point covers the sweep.
	const angle = $derived(score === undefined ? undefined : -90 + score * 1.8);
</script>

<div class="dial">
	<svg
		viewBox="0 0 132 76"
		role="img"
		aria-label={pending
			? 'Fear and greed — loading'
			: score === undefined
				? 'Fear and greed — not available'
				: `Fear and greed ${score} — ${s.fgLabel}`}
	>
		<path
			d="M12 62 A{R} {R} 0 0 1 120 62"
			fill="none"
			stroke="rgb(var(--ink) / 0.12)"
			stroke-width="8"
			stroke-linecap="round"
		/>
		<!--
			The gauge draws itself once, then eases.

			Two behaviours over the same two properties, and the split is the whole
			point. The `animation` runs when these elements are *created* — which is
			the moment the first score arrives, since the `{#if}` below is what
			gates them — and sweeps from an empty arc with the needle parked at the
			left end. Every reading after that is a `transition` instead, because
			the elements already exist and only their values change.

			So the one thing that looks like an instrument coming to life happens
			when it comes to life, and CNN's next reading slides the needle over
			rather than replaying the whole performance at a reader who is looking
			at something else. This is the conviction meter's rule — a measurement
			is drawn once, on arrival — applied to the other measured object in the
			product.
		-->
		{#if offset !== undefined && angle !== undefined}
			<path
				d="M12 62 A{R} {R} 0 0 1 120 62"
				fill="none"
				stroke="currentColor"
				stroke-width="8"
				stroke-linecap="round"
				stroke-dasharray={ARC}
				stroke-dashoffset={offset}
				style:--arc={ARC}
				class="arc"
				data-tone={s.fgTone}
			/>
			<line
				x1="66"
				y1="62"
				x2="66"
				y2="20"
				stroke="var(--ink-body)"
				stroke-width="2"
				style:--angle="{angle}deg"
				class="needle"
			/>
			<circle cx="66" cy="62" r="3.5" fill="var(--ink-body)" />
		{/if}
	</svg>

	<div class="readout">
		{#if pending}
			<Skeleton width="46px" height="24px" />
			<span class="label"><Skeleton width="62px" height="8px" /></span>
		{:else}
			<span class="score" data-tone={s.fgTone}>{score ?? NONE}</span>
			<span class="label">{s.fgLabel}</span>
		{/if}
	</div>
</div>

<style>
	.dial {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
	}

	svg {
		width: 132px;
		height: 76px;
		display: block;
	}

	.arc {
		/* Sweep on arrival, ease on every reading after it. `backwards` holds the
		   empty arc for the frame between paint and the animation's first tick,
		   so the gauge is never briefly full. */
		animation: sweep var(--dur-meter) var(--ease) backwards;
		transition: stroke-dashoffset var(--dur-meter) var(--ease);
	}

	@keyframes sweep {
		from {
			stroke-dashoffset: var(--arc);
		}
	}

	.needle {
		/* `view-box` rather than the default `fill-box`: the line has no fill and
		   therefore no fill box to rotate about, so the origin has to be given in
		   the same coordinates the gauge is drawn in — the dial's centre, 66 62. */
		transform-box: view-box;
		transform-origin: 66px 62px;
		transform: rotate(var(--angle));
		animation: swing var(--dur-meter) var(--ease) backwards;
		transition: transform var(--dur-meter) var(--ease);
	}

	@keyframes swing {
		from {
			transform: rotate(-90deg);
		}
	}

	/* The reading is the reading; only the drawing of it goes. Both elements keep
	   their final offset and angle, since those are attributes and a transform,
	   not something the animation was holding in place. */
	@media (prefers-reduced-motion: reduce) {
		.arc,
		.needle {
			animation: none;
			transition: none;
		}
	}

	.arc[data-tone='up'] {
		color: var(--up);
	}

	/* 55–69, a lesser greed: a muted form of the green 70 and up take (#427,
	   the lead's call). It was a cyan of its own, `--dial-neutral`, then the
	   soft verdict green until verdicts took violet (19 December 2026). */
	.arc[data-tone='bullSoft'] {
		color: var(--fg-greed-soft);
	}

	.arc[data-tone='neutral'] {
		color: var(--ink-body);
	}

	.arc[data-tone='down'] {
		color: var(--down);
	}

	.readout {
		display: flex;
		flex-direction: column;
		align-items: center;
		margin-top: -6px;
	}

	.score {
		font-family: var(--font-num);
		font-size: calc(26px * var(--type-scale) + var(--type-lift));
		font-weight: 600;
	}

	.score[data-tone='up'] {
		color: var(--up-text);
	}

	.score[data-tone='bullSoft'] {
		color: var(--fg-greed-soft);
	}

	.score[data-tone='down'] {
		color: var(--down-text);
	}

	.label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}
</style>
