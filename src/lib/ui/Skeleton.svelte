<script lang="ts">
	interface Props {
		width?: string;
		height?: string;
		radius?: string;
		/**
		 * Bar placeholders pulse instead of shimmering. A `scan` is one bar of a
		 * meter: it blinks on its `step`'s own period and offset, so a row of
		 * them flickers independently, never in step and never as a sweep.
		 * `still` is the same bar at rest, for a meter that is waiting its turn
		 * rather than being read.
		 */
		variant?: 'block' | 'bar' | 'scan' | 'still';
		/** A scan bar's position in its meter, from 0 — which row of the blink
		 *  table (`--dur-blink-*`, `--delay-blink-*`) it takes. */
		step?: number;
	}

	let {
		width = '100%',
		height = '12px',
		radius = '4px',
		variant = 'block',
		step = 0
	}: Props = $props();
</script>

<span
	class="skeleton"
	class:bar={variant === 'bar'}
	class:meter={variant === 'scan' || variant === 'still'}
	class:scan={variant === 'scan'}
	style:--blink-dur={variant === 'scan' ? `var(--dur-blink-${step % 11})` : undefined}
	style:--blink-delay={variant === 'scan' ? `var(--delay-blink-${step % 11})` : undefined}
	style:width
	style:height
	style:border-radius={radius}
	aria-hidden="true"
></span>

<style>
	/* Skeletons, never spinners — 1.4s shimmer, 1.6s pulse for bars. */
	.skeleton {
		display: block;
		background: rgb(var(--ink) / 0.06);
		position: relative;
		overflow: hidden;
	}

	.skeleton::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(
			90deg,
			transparent,
			rgb(var(--ink) / 0.07) 50%,
			transparent
		);
		animation: shimmer 1400ms linear infinite;
	}

	.bar::after {
		animation: pulse 1600ms linear infinite;
		background: rgb(var(--ink) / 0.05);
	}

	/*
	 * A meter's bars while its checks are being read.
	 *
	 * Not the shimmer or the pulse: either one, drawn across eleven bars at
	 * once, is the whole meter blinking together, which says "wait". Nor a
	 * blink crossing the bars left to right, which was the first version and
	 * claimed an order the checks are not read in. Each bar here blinks on its
	 * own period from its own offset — a fixed table in `tokens.css`, indexed
	 * by `step` — so the row flickers like a machine's indicator lights: busy,
	 * irregular, eleven reads settling independently.
	 *
	 * Greys only, and below the neutral fill (`--ink-border`), so no moment of
	 * the scan can be read as a verdict. The resting tone is the bar's own
	 * background, so the offset before a bar's first blink shows the same grey
	 * the loop returns to, and the meter never flashes as it starts. Colour
	 * alone: the bar keeps the box the settled cell will have, so nothing moves
	 * when the read lands. No overlay, unlike the other two variants.
	 */
	.meter {
		background: var(--ink-rule-faint);
	}

	.meter::after {
		content: none;
	}

	.scan {
		animation: blink var(--blink-dur) linear infinite;
		animation-delay: var(--blink-delay);
	}

	/* A blink, not a pulse: a quick step up, a hold, a quick step down — lit
	   for about a tenth of the bar's period — then rest. Linear, as loops are;
	   the edges take 2% and 4% so the step is crisp without strobing at the
	   quickest bar's 730ms. */
	@keyframes blink {
		0%,
		12%,
		100% {
			background-color: var(--ink-rule-faint);
		}
		2%,
		8% {
			background-color: var(--ink-border-soft);
		}
	}

	@keyframes shimmer {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(100%);
		}
	}

	@keyframes pulse {
		0%,
		100% {
			opacity: 0.4;
		}
		50% {
			opacity: 1;
		}
	}

	/* Reduced motion drops shimmer and pulse; the tick flash is kept elsewhere. */
	@media (prefers-reduced-motion: reduce) {
		.skeleton::after,
		.scan {
			animation: none;
		}
	}
</style>
