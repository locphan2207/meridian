<script lang="ts">
	interface Props {
		width?: string;
		height?: string;
		radius?: string;
		/**
		 * Bar placeholders pulse instead of shimmering. A `scan` is one bar of a
		 * meter: it blinks on its `step`'s beat, so a row of them carries the
		 * blink left to right. `still` is the same bar at rest, for a meter that
		 * is waiting its turn rather than being read.
		 */
		variant?: 'block' | 'bar' | 'scan' | 'still';
		/** A scan bar's position in its meter, from 0 — its delay in beats. */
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
	style:--step={variant === 'scan' ? step : undefined}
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
	 * once, is the whole meter blinking together, which says "wait". Each bar
	 * here blinks on its own beat (`--stagger-wave`, the arrival wave's), so the
	 * blink travels left to right and loops (`--dur-scan`) — the checks being
	 * read one after another, the shape of the answer that is coming.
	 *
	 * Greys only, and below the neutral fill (`--ink-border`), so no moment of
	 * the scan can be read as a verdict. The resting tone is the bar's own
	 * background, so the delay before a bar's first blink shows the same grey
	 * the loop returns to, and the scan never flashes as it starts. Colour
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
		animation: scan var(--dur-scan) linear infinite;
		animation-delay: calc(var(--stagger-wave) * var(--step));
	}

	/* Linear, as loops are: up for two beats, down for two, rest for fourteen —
	   2/18 and 4/18 of `--dur-scan`. */
	@keyframes scan {
		0%,
		22.222%,
		100% {
			background-color: var(--ink-rule-faint);
		}
		11.111% {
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
