<script lang="ts">
	interface Props {
		width?: string;
		height?: string;
		radius?: string;
		/**
		 * Bar placeholders pulse instead of shimmering. A `scan` is one bar of a
		 * meter: it blinks on its `step`'s own period and offset, so a row of
		 * them flickers independently, never in step and never as a sweep.
		 * `chop` is a scan that also grows and shrinks about its centre, for the
		 * band's meter. `still` is the same bar at rest, for a meter that is waiting
		 * its turn rather than being read.
		 */
		variant?: 'block' | 'bar' | 'scan' | 'still' | 'chop';
		/** A scan bar's position in its meter, from 0 — which row of the blink
		 *  table (`--dur-blink-*`, `--delay-blink-*`) it takes, and for a `chop`
		 *  bar the row of the chop table (`--dur-chop-*`, `--amp-chop-*`) too. */
		step?: number;
	}

	let {
		width = '100%',
		height = '12px',
		radius = '4px',
		variant = 'block',
		step = 0
	}: Props = $props();

	const metered = $derived(variant === 'scan' || variant === 'chop');
</script>

<span
	class="skeleton"
	class:bar={variant === 'bar'}
	class:meter={metered || variant === 'still'}
	class:scan={variant === 'scan'}
	class:chop={variant === 'chop'}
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
	 * The offsets are negative, so a bar is already part-way round its loop the
	 * frame it mounts, at its own phase (the table's delay, read as how far in)
	 * — the scan is under way at once rather than idle for up to 660ms first.
	 * Greys only, and below the neutral fill (`--ink-line-strong`), so no moment of
	 * the scan can be read as a verdict. The resting tone is the bar's own
	 * background, so wherever a bar starts it shows the same grey the loop
	 * returns to, and the meter never flashes as it starts. Colour
	 * alone: the bar keeps the box the settled cell will have, so nothing moves
	 * when the read lands. No overlay, unlike the other two variants.
	 */
	.meter {
		background: var(--ink-line-faint);
	}

	.meter::after {
		content: none;
	}

	.scan {
		animation: blink var(--blink-dur) linear infinite;
		animation-delay: calc(var(--blink-delay) * -1);
	}

	/* A blink, not a pulse: a quick step up, a hold, a quick step down — lit
	   for about a tenth of the bar's period — then rest. Linear, as loops are;
	   the edges take 2% and 4% so the step is crisp without strobing at the
	   quickest bar's 730ms. */
	@keyframes blink {
		0%,
		12%,
		100% {
			background-color: var(--ink-line-faint);
		}
		2%,
		8% {
			background-color: var(--ink-line-strong);
		}
	}

	/*
	 * The band's meter while its checks are being read: the blink above, with
	 * each bar also rising and falling in height, like choppy water.
	 *
	 * Two waves per bar on two properties, `scale` and `transform`, which
	 * multiply: the first on the bar's blink period (shortened, so it is not
	 * locked to the blink), the second on the chop table's, which is
	 * non-harmonic against it — so a bar's two swells never line up and its
	 * height never repeats a simple rhythm. Every bar is on its own, as the
	 * blink is: the checks are eleven independent reads, and a wave that
	 * travelled the row would claim an order they are not read in. Each half
	 * rises and falls on `--ease-wave` (alternate), the swell's sine.
	 *
	 * Transform only, about the bar's centre: the box never changes, so the
	 * band does not change height and nothing moves when the read lands. The
	 * band draws it as a pill on its meter's line (#196), so a centre origin
	 * makes every frame symmetric about the line — no frame is above or below
	 * it, and none implies a direction. Heights are powers of `--chop-peak`
	 * (4×, set by the meter): the first wave takes up to 0.55 of the exponent,
	 * scaled by the bar's amplitude, and the second 0.45, so the product never
	 * crosses the peak. Greys only — the blink's, below the neutral fill.
	 * Each wave starts a quarter of the way into its half-cycle, shifted by a
	 * tenth of the bar's blink delay, so the bars are moving the frame they
	 * mount (an ease from rest is flat for the first ~150ms) and still do not
	 * start in step.
	 *
	 * Chosen by the owner in October 2026 from four recorded versions (a calm
	 * swell, this chop, whitecaps, a rough surface); see `design/README.md`.
	 * The rail's mini meter keeps the plain blink (`scan`).
	 */
	.chop {
		transform-origin: center;
		--h1: pow(var(--chop-peak, 4), calc(0.55 * var(--chop-amp)));
		--h2: pow(var(--chop-peak, 4), 0.45);
		animation:
			blink var(--blink-dur) linear calc(var(--blink-delay) * -1) infinite,
			chop-scale calc(var(--blink-dur) * 0.6) var(--ease-wave)
				calc(var(--blink-dur) * -0.15 - var(--blink-delay) * 0.1) infinite alternate,
			chop-transform var(--chop-dur) var(--ease-wave)
				calc(var(--chop-dur) * -0.25 - var(--blink-delay) * 0.1) infinite alternate;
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
		.chop {
			animation: none;
		}
	}
</style>
