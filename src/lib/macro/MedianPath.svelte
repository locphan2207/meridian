<script lang="ts">
	import type { ApiRateProjection } from '$lib/data/api';
	import { NONE } from '$lib/domain/format';

	/**
	 * The Committee's own projected path.
	 *
	 * ## It is a median path, and it is called one
	 *
	 * The published dot plot is nineteen participants' dots, and the spread
	 * between them is most of what it is read for — whether the committee agrees
	 * is a different fact from where its middle sits. The feed carries the median
	 * alone. Calling this a dot plot would promise a distribution that is not on
	 * the wire, so it is drawn as a path and labelled as one, and the caption
	 * says which round it came from.
	 *
	 * Drawn as a line rather than as five separate dots because the horizons are
	 * ordered — current, one year, two, three, longer run — so this is a series
	 * over time and left-to-right is earlier-to-later, as it is on any chart.
	 *
	 * The current target range is drawn behind it as a tinted band, labelled
	 * "target range today" (#241): a path is only a forecast against where the
	 * rate actually is, and the range is what the Committee set, not a midpoint
	 * this panel computed.
	 *
	 * The line is the accent — a series with no direction, which is one of the
	 * two jobs the accent keeps (`design/README.md`) — and the values are ink.
	 */
	interface Props {
		projections: ApiRateProjection[];
		/** The current target range, for the band behind the path. */
		low?: number;
		high?: number;
	}

	let { projections, low, high }: Props = $props();

	const band = $derived(low !== undefined && high !== undefined ? { low, high } : undefined);

	let width = $state(0);

	const H = 108;
	const TOP = 20;
	const BOTTOM = 76;
	const PAD = 28;

	/** Domain padded to a quarter point either side, so a flat path is not a line on the axis. */
	const bounds = $derived.by(() => {
		const values = projections.map((p) => p.percent);
		if (band) values.push(band.low, band.high);
		if (!values.length) return { lo: 0, hi: 1 };
		const lo = Math.min(...values) - 0.25;
		const hi = Math.max(...values) + 0.25;
		return { lo, hi: hi === lo ? lo + 1 : hi };
	});

	const x = $derived((i: number) => {
		const usable = Math.max(width - PAD * 2, 1);
		const steps = Math.max(projections.length - 1, 1);
		return PAD + (usable * i) / steps;
	});

	const y = $derived(
		(value: number) => BOTTOM - ((value - bounds.lo) / (bounds.hi - bounds.lo)) * (BOTTOM - TOP)
	);

	const path = $derived(projections.map((p, i) => `${x(i)},${y(p.percent)}`).join(' '));

	/** True once any horizon has actually printed, as opposed to being carried forward. */
	const reported = $derived(projections.some((p) => p.reported));
</script>

<section class="panel" aria-labelledby="macro-median">
	<header>
		<h2 class="heading" id="macro-median">The Committee’s median path</h2>
		<span class="caption">
			{#if projections.length}
				Medians only, not the nineteen dots{reported ? '' : ' · previous round, carried forward'}
			{:else}
				No projection round in range
			{/if}
		</span>
	</header>

	<div class="plot" bind:clientWidth={width}>
		{#if !projections.length}
			<p class="empty">{NONE}</p>
		{:else if width > 0}
			<svg {width} height={H} role="img" aria-label="Median projected policy rate by horizon">
				{#if band}
					<rect
						x="0"
						y={y(band.high)}
						{width}
						height={Math.max(y(band.low) - y(band.high), 1)}
						class="band"
					/>
					<text x="4" y={y(band.low) + 14} class="band-label">target range today</text>
				{/if}

				<polyline points={path} class="path" />

				{#each projections as p, i (p.horizon)}
					<circle cx={x(i)} cy={y(p.percent)} r="4" class="dot" style:--i={i} />
					<text x={x(i)} y={y(p.percent) - 11} class="value" style:--i={i}>
						{p.percent.toFixed(1)}
					</text>
					<text x={x(i)} y={H - 6} class="horizon">{p.horizon}</text>
				{/each}
			</svg>
		{/if}
	</div>

	<!--
		The gap is stated, not filled.

		The number a reader arrives at a Fed panel looking for is the market-implied
		path — "72% priced for a cut" — and it comes from fed funds futures, which
		no free keyless source publishes. Every plausible substitute (a
		curve-derived probability, a spread rescaled to look like odds) would be an
		invented figure that looked exactly like a real one, which is the one thing
		design/README.md rule 2 forbids outright. So the panel says what it does
		not have, and draws the two things it does.
	-->
	<p class="disclosure">
		No market-implied path is shown: fed funds futures have no free source, and a figure derived from
		the curve would look like one without being one. What is drawn is the Committee's own projection,
		beside the curve the market actually trades.
	</p>
</section>

<style>
	/* The right cell of the Policy Masthead Strip (`+page.svelte`), spanning
	   full width under the two-up policy blocks below 1280. */
	.panel {
		display: flex;
		flex-direction: column;
		padding: 14px 18px;
		min-width: 0;
		background: var(--panel);
	}

	header {
		display: flex;
		align-items: baseline;
		gap: 4px 10px;
		flex-wrap: wrap;
	}

	.heading {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.caption {
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.plot {
		flex: none;
		min-width: 0;
		margin-top: 2px;
	}

	.disclosure {
		margin: 0;
		padding-top: 6px;
		font-size: var(--text-caption);
		line-height: 1.45;
		color: var(--ink-secondary);
		max-width: 68ch;
		text-wrap: pretty;
	}

	.empty {
		margin: 0;
		padding: 28px 0;
		text-align: center;
		font-size: var(--text-body);
		color: var(--ink-label);
	}

	svg {
		display: block;
		overflow: visible;
	}

	.band {
		fill: var(--accent-band);
	}

	.band-label {
		font-family: var(--font-num);
		font-size: var(--text-label);
		fill: var(--ink-label);
		/* At the left, under the band: the horizons nearest today sit in or
		   above it, so the left end below it is the one place a path that is
		   falling (or flat) leaves clear. */
		text-anchor: start;
	}

	.horizon {
		font-size: var(--text-caption);
		fill: var(--ink-label);
		text-anchor: middle;
	}

	.path {
		fill: none;
		stroke: var(--accent);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* Hollow points, the island's own surface inside the accent ring. */
	.dot {
		fill: var(--panel);
		stroke: var(--accent);
		stroke-width: 2;
	}

	.value {
		font-family: var(--font-num);
		font-size: var(--text-row);
		fill: var(--ink-body);
		text-anchor: middle;
	}

	/*
	 * A measurement drawn once, as it arrives — the second of the two things
	 * design/README.md permits to move. The panel does not poll, so there is no
	 * refresh for this to replay on, and the horizons land on `--stagger` in the
	 * order the Committee publishes them.
	 */
	.dot,
	.value {
		animation: land var(--dur-meter) var(--ease) backwards;
		animation-delay: calc(var(--i) * var(--stagger));
	}

	@keyframes land {
		from {
			opacity: 0;
			transform: translateY(4px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.dot,
		.value {
			animation: none;
		}
	}

	/* Below 1280 the path takes the full width under the two-up policy pair. */
	@media (max-width: 1279px) {
		.panel {
			grid-column: 1 / -1;
		}

		.plot {
			max-width: 680px;
		}
	}

	@media (max-width: 767px) {
		.panel {
			padding: 16px;
			box-shadow: inset 0 -1px 0 var(--ink-line);
		}

		.plot {
			max-width: none;
		}
	}
</style>
