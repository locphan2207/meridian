<script lang="ts">
	import type { ApiCurveDay } from '$lib/data/api';
	import { NONE, monthDay, numOr } from '$lib/domain/format';
	import { curveSpread } from '$lib/domain/macro';

	/**
	 * The Treasury par yield curve, today against a month ago.
	 *
	 * The market's own answer to the question the median path answers for the
	 * Committee — where rates are going. Having both on one panel is the point,
	 * and keeping them apart is the discipline: one is a projection and the other
	 * is a price, and neither is labelled as the other.
	 *
	 * A curve alone is a shape; a curve against where it was is a *move*, and
	 * which end of it moved is most of what a reader wants. The comparison line
	 * carries the date it actually found, because the Treasury does not publish
	 * on holidays and "a month ago" resolves to the nearest session before it.
	 *
	 * ## Colour
	 *
	 * The move is not drawn in `--up`/`--down`. Those are reserved for price
	 * direction, and a yield is inverse to a price — green for "yield rose" would
	 * mean green for "bonds fell", which is the exact ambiguity the reservation
	 * exists to prevent. Today is the accent — a series with no direction — a
	 * month ago a dashed grey line (#241), and the reading is the gap between
	 * them.
	 *
	 * Tenors are ordinal on the x axis rather than to scale in time. A curve is
	 * read as a sequence of points a desk quotes, and a linear time axis would
	 * compress everything inside two years into the first inch.
	 */
	interface Props {
		latest: ApiCurveDay | undefined;
		comparison: ApiCurveDay | undefined;
		/** A Plus screenshot's example yields, which are not the Treasury's: the curve is not named for it. */
		sample?: boolean;
	}

	let { latest, comparison, sample = false }: Props = $props();

	let width = $state(0);

	const H = 176;
	const TOP = 16;
	const BOTTOM = 150;
	const LEFT = 46;
	const RIGHT = 18;

	/** The tenors actually drawn — the whole published set is on the wire. */
	const DRAWN = ['1M', '3M', '6M', '1Y', '2Y', '3Y', '5Y', '7Y', '10Y', '20Y', '30Y'];

	const points = $derived(
		DRAWN.map((tenor) => ({
			tenor,
			now: latest?.points.find((p) => p.tenor === tenor)?.yield,
			then: comparison?.points.find((p) => p.tenor === tenor)?.yield
		})).filter((p) => p.now !== undefined || p.then !== undefined)
	);

	const bounds = $derived.by(() => {
		const values = points.flatMap((p) => [p.now, p.then]).filter((v): v is number => v !== undefined);
		if (!values.length) return { lo: 0, hi: 1 };
		const lo = Math.min(...values) - 0.1;
		const hi = Math.max(...values) + 0.1;
		return { lo, hi: hi === lo ? lo + 1 : hi };
	});

	const x = $derived((i: number) => {
		const usable = Math.max(width - LEFT - RIGHT, 1);
		return LEFT + (usable * i) / Math.max(points.length - 1, 1);
	});

	const y = $derived(
		(value: number) => BOTTOM - ((value - bounds.lo) / (bounds.hi - bounds.lo)) * (BOTTOM - TOP)
	);

	const line = $derived((key: 'now' | 'then') =>
		points
			.map((p, i) => (p[key] === undefined ? undefined : `${x(i)},${y(p[key])}`))
			.filter((s): s is string => s !== undefined)
			.join(' ')
	);

	const spreadNow = $derived(curveSpread(latest?.points ?? [], '2Y', '10Y'));
	const spreadThen = $derived(curveSpread(comparison?.points ?? [], '2Y', '10Y'));

	/**
	 * One sentence over the move, and it says nothing it cannot support.
	 *
	 * With no comparison curve there is a shape and no move, so it reports the
	 * spread alone rather than reaching for a change it does not have.
	 */
	const sentence = $derived.by(() => {
		if (spreadNow === undefined) return 'The curve is unavailable.';
		const shape = spreadNow >= 0 ? 'positive' : 'inverted';
		if (spreadThen === undefined) return `2s10s at ${signed(spreadNow)}bp — ${shape}.`;
		const delta = spreadNow - spreadThen;
		if (delta === 0) return `2s10s at ${signed(spreadNow)}bp, unchanged on the month.`;
		return `2s10s at ${signed(spreadNow)}bp, ${Math.abs(delta)}bp ${delta > 0 ? 'wider' : 'flatter'} than a month ago.`;
	});

	function signed(bp: number): string {
		return bp < 0 ? `−${Math.abs(bp)}` : `+${bp}`;
	}
</script>

<section class="panel island" aria-labelledby="macro-curve">
	<header>
		<h2 class="heading" id="macro-curve">{sample ? 'Yield curve' : 'Treasury curve'}</h2>
		<p class="sentence">{sentence}</p>
		<div class="legend">
			<span class="key"
				><svg class="swatch" width="18" height="4" aria-hidden="true"><path d="M0 2h18" class="now-key" /></svg
				>{latest ? monthDay(latest.date) : NONE}</span>
			<span class="key">
				<svg class="swatch" width="18" height="4" aria-hidden="true"><path d="M0 2h18" class="then-key" /></svg
				>{comparison ? monthDay(comparison.date) : NONE}
			</span>
		</div>
	</header>

	<div class="plot" bind:clientWidth={width}>
		{#if !points.length}
			<p class="empty">The Treasury curve is unavailable.</p>
		{:else if width > 0}
			<svg {width} height={H} role="img" aria-label={sample ? 'Example yield curve' : 'Treasury par yield curve'}>
				{#each [bounds.lo, (bounds.lo + bounds.hi) / 2, bounds.hi] as tick (tick)}
					<line x1={LEFT} y1={y(tick)} x2={x(points.length - 1)} y2={y(tick)} class="grid" />
					<text x={LEFT - 8} y={y(tick) + 3} class="tick">{tick.toFixed(2)}</text>
				{/each}

				{#if comparison}
					<polyline points={line('then')} class="then" />
				{/if}
				<polyline points={line('now')} class="now" />

				{#each points as p, i (p.tenor)}
					{#if p.now !== undefined && (p.tenor === '2Y' || p.tenor === '10Y')}
						<circle cx={x(i)} cy={y(p.now)} r="4" class="marker" />
						<text x={x(i)} y={y(p.now) - 11} class="value">{numOr(p.now)}</text>
					{/if}
					<text x={x(i)} y={H - 6} class="tenor" class:keyed={p.tenor === '2Y' || p.tenor === '10Y'}>
						{p.tenor}
					</text>
				{/each}
			</svg>
		{/if}
	</div>
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		/* Last child of the scrolling column, so it must not be the one that
		 * absorbs the shortfall when the window is short. */
		flex: none;
		padding: 18px 20px 16px;
		min-width: 0;
	}

	/* The sentence beside the heading, in the serif (#241). */
	header {
		display: flex;
		align-items: baseline;
		gap: 6px 14px;
		flex-wrap: wrap;
	}

	.heading {
		margin: 0;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	.sentence {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--text-hero-stat);
		line-height: 1.3;
		color: var(--ink-body);
	}

	.legend {
		display: flex;
		gap: 16px;
	}

	.key {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	.swatch {
		flex: none;
	}

	.now-key {
		stroke: var(--accent);
		stroke-width: 2;
	}

	.then-key {
		stroke: var(--ink-mark-faint);
		stroke-width: 1.5;
		stroke-dasharray: 4 4;
	}

	.plot {
		min-width: 0;
		margin-top: 4px;
	}

	svg {
		display: block;
		overflow: visible;
	}

	.grid {
		stroke: var(--ink-line-faint);
		stroke-width: 1;
	}

	.tick {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		fill: var(--ink-label);
		text-anchor: end;
	}

	.now,
	.then {
		fill: none;
		stroke-linejoin: round;
	}

	.now {
		stroke: var(--accent);
		stroke-width: 2;
		stroke-linecap: round;
	}

	/* The comparison, dashed and grey (#241): context, not the reading. */
	.then {
		stroke: var(--ink-mark-faint);
		stroke-width: 1.5;
		stroke-dasharray: 4 4;
	}

	/* Hollow, as the median path's points are. */
	.marker {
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

	.tenor {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		fill: var(--ink-label);
		text-anchor: middle;
	}

	.tenor.keyed {
		fill: var(--ink-secondary);
	}

	.empty {
		margin: 0;
		padding: 40px 0;
		text-align: center;
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
	}

	/*
	 * The curve draws itself in on arrival — a measurement being made, which is
	 * the one category design/README.md allows motion for besides a route
	 * change. The panel does not poll, so there is no refresh to replay on.
	 * Only today's line draws: the comparison is dashed (#241), and a dash
	 * pattern cannot also be the draw's single long dash, so it is simply
	 * there — less motion, never more.
	 */
	.now {
		stroke-dasharray: 2000;
		stroke-dashoffset: 0;
		animation: draw var(--dur-meter) var(--ease) backwards;
		animation-delay: var(--stagger);
	}

	@keyframes draw {
		from {
			stroke-dashoffset: 2000;
		}
		to {
			stroke-dashoffset: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.now {
			animation: none;
			stroke-dasharray: none;
		}
	}

	@media (max-width: 767px) {
		.panel {
			padding: 16px;
		}
	}
</style>
