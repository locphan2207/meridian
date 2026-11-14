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
	 * The current target midpoint is drawn behind it as a reference rule: a path
	 * is only a forecast against where the rate actually is.
	 */
	interface Props {
		projections: ApiRateProjection[];
		/** Midpoint of the current target range, for the reference rule. */
		midpoint?: number;
	}

	let { projections, midpoint }: Props = $props();

	let width = $state(0);

	const H = 104;
	const TOP = 26;
	const BOTTOM = 76;
	const PAD = 30;

	/** Domain padded to a quarter point either side, so a flat path is not a line on the axis. */
	const bounds = $derived.by(() => {
		const values = projections.map((p) => p.percent);
		if (midpoint !== undefined) values.push(midpoint);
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

<section class="panel island">
	<header>
		<span class="label">The Committee’s median path</span>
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
				{#if midpoint !== undefined}
					<line
						x1={PAD}
						y1={y(midpoint)}
						x2={x(projections.length - 1)}
						y2={y(midpoint)}
						class="reference"
					/>
					<text x={x(projections.length - 1) + 6} y={y(midpoint) + 3} class="reference-label">
						today
					</text>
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
	.panel {
		display: flex;
		flex-direction: column;
		padding: 13px 16px 10px;
		min-width: 0;
	}

	header {
		display: flex;
		align-items: baseline;
		gap: 10px;
		flex-wrap: wrap;
	}

	.label {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-label);
	}

	.caption {
		font-size: var(--text-label);
		color: var(--ink-caption);
	}

	.plot {
		flex: 1;
		min-width: 0;
		margin-top: 4px;
	}

	.disclosure {
		margin: 0;
		padding-top: 8px;
		font-size: var(--text-label);
		line-height: 1.5;
		color: var(--ink-caption);
		max-width: 88ch;
	}

	.empty {
		margin: 0;
		padding: 28px 0;
		text-align: center;
		font-size: var(--text-body);
		color: var(--ink-caption-dim);
	}

	svg {
		display: block;
		overflow: visible;
	}

	.reference {
		stroke: var(--ink-border-faint);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}

	.reference-label,
	.horizon {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		fill: var(--ink-label);
		text-anchor: middle;
	}

	.reference-label {
		text-anchor: start;
		fill: var(--ink-caption);
	}

	.path {
		fill: none;
		stroke: var(--accent);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.dot {
		fill: var(--accent);
	}

	.value {
		font-family: var(--font-num);
		font-size: var(--text-row);
		fill: var(--ink-value);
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
</style>
