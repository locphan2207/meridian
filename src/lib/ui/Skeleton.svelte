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
		variant?: 'block' | 'bar' | 'scan' | 'still' | 'chop';
		/** A scan bar's position in its meter, from 0 — which row of the blink
		 *  table (`--dur-blink-*`, `--delay-blink-*`) it takes, and for a `chop`
		 *  bar the row of the chop table (`--dur-chop-*`, `--amp-chop-*`) too. */
		step?: number;
		/** Which of the chop versions under exploration a `chop` bar draws —
		 *  see `design/proposals/meter-chop/`. Temporary, until one is chosen. */
		chop?: 'a' | 'b' | 'c' | 'd';
	}

	let {
		width = '100%',
		height = '12px',
		radius = '4px',
		variant = 'block',
		step = 0,
		chop = 'b'
	}: Props = $props();

	const metered = $derived(variant === 'scan' || variant === 'chop');
</script>

<span
	class="skeleton"
	class:bar={variant === 'bar'}
	class:meter={metered || variant === 'still'}
	class:scan={variant === 'scan'}
	class:chop={variant === 'chop'}
	data-chop={variant === 'chop' ? chop : undefined}
	style:--i={variant === 'chop' ? step % 11 : undefined}
	style:--blink-dur={metered ? `var(--dur-blink-${step % 11})` : undefined}
	style:--blink-delay={metered ? `var(--delay-blink-${step % 11})` : undefined}
	style:--chop-dur={variant === 'chop' ? `var(--dur-chop-${step % 11})` : undefined}
	style:--chop-amp={variant === 'chop' ? `var(--amp-chop-${step % 11})` : undefined}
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

	/*
	 * The main meter's bars while its checks are being read: the blink's
	 * bars, moving in height as well, like water that will not settle.
	 *
	 * Four versions while the owner chooses (`data-chop`); the one kept will
	 * lose the others and this paragraph. Every one is transform only, from
	 * the bar's bottom edge — the 6px box never changes, so the band does not
	 * change height and nothing moves when the read lands — and every height
	 * is a power of `--chop-peak` (4×, 2× below 768: the arrival swell's
	 * ceiling, set by the meter) whose exponents sum to at most 1, so no
	 * moment crosses it. Two layers go on two properties, `scale` and
	 * `transform`, which multiply: that is the chop, two swells a bar that
	 * never line up. Greys only, as the blink: the resting tone is the bar's
	 * background and nothing is lighter than `--ink-border-soft`.
	 *
	 * a — swell. One slow layer, low, neighbours a fixed beat apart: a calm
	 *     surface rolling. No blink.
	 * b — chop. Two quick layers per bar on unrelated periods, each bar on
	 *     its own, up to the full peak, with the blink kept on top.
	 * c — whitecaps. A low ripple, broken by a sharp spike that lights as it
	 *     peaks and drops back: rare crests rather than a rolling surface.
	 * d — rough surface. One swell passing under the whole row, each bar's
	 *     own chop riding on it: neighbours move together, loosely. No blink.
	 */
	.chop {
		transform-origin: center bottom;
		--chop-p: var(--chop-peak, 4);
	}

	.chop[data-chop='a'] {
		--chop-beat: 110ms;
		--chop-base: 1200ms;
		--h1: pow(var(--chop-p), calc(0.25 + 0.35 * var(--chop-amp)));
		animation: chop-scale calc(var(--chop-base) + var(--blink-dur) * 0.5) var(--ease-wave)
			calc(var(--i) * var(--chop-beat)) infinite alternate;
	}

	.chop[data-chop='b'] {
		--h1: pow(var(--chop-p), calc(0.55 * var(--chop-amp)));
		--h2: pow(var(--chop-p), 0.45);
		animation:
			blink var(--blink-dur) linear var(--blink-delay) infinite,
			chop-scale calc(var(--blink-dur) * 0.6) var(--ease-wave) var(--blink-delay) infinite
				alternate,
			chop-transform var(--chop-dur) var(--ease-wave) calc(var(--blink-delay) * 0.5) infinite
				alternate;
	}

	.chop[data-chop='c'] {
		--h1: pow(var(--chop-p), calc(0.88 * var(--chop-amp)));
		--h2: pow(var(--chop-p), 0.12);
		animation:
			whitecap calc(var(--blink-dur) * 2) var(--ease-wave) calc(var(--blink-delay) * 2)
				infinite,
			chop-transform calc(var(--chop-dur) * 0.5) var(--ease-wave) 0ms infinite alternate;
	}

	.chop[data-chop='d'] {
		--h1: pow(var(--chop-p), 0.45);
		--h2: pow(var(--chop-p), calc(0.55 * var(--chop-amp)));
		animation:
			chop-scale calc(var(--dur-wave) * 4) var(--ease-wave)
				calc(var(--i) * var(--stagger-wave) * 2) infinite alternate,
			chop-transform var(--chop-dur) var(--ease-wave) var(--blink-delay) infinite alternate;
	}

	@keyframes chop-scale {
		from {
			scale: 1 1;
		}
		to {
			scale: 1 var(--h1);
		}
	}

	@keyframes chop-transform {
		from {
			transform: scaleY(1);
		}
		to {
			transform: scaleY(var(--h2));
		}
	}

	/* Most of the period at rest; a crest in the first tenth that lights as it
	   peaks, breaks to a third, and is gone by a sixth. */
	@keyframes whitecap {
		0%,
		16%,
		100% {
			scale: 1 1;
			background-color: var(--ink-rule-faint);
		}
		5% {
			scale: 1 var(--h1);
			background-color: var(--ink-border-soft);
		}
		9% {
			scale: 1 calc(1 + (var(--h1) - 1) * 0.35);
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
		.scan,
		.chop[data-chop] {
			animation: none;
		}
	}
</style>
