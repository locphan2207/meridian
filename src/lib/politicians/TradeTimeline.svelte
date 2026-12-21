<script lang="ts">
	import type { ApiCongressTrade } from '$lib/data/api';
	import { amountLabel, assetName, kindLabel } from '$lib/domain/congressFeed';
	import { timelineOf } from '$lib/domain/congressMember';
	import { monthDay } from '$lib/domain/format';

	interface Props {
		trades: ApiCongressTrade[];
		since: string;
		today: string;
	}

	let { trades, since, today }: Props = $props();

	const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

	const timeline = $derived(timelineOf(trades, since, today));
	const byId = $derived(new Map(trades.map((t) => [t.id, t])));
	const marks = $derived(
		timeline.marks.map((m) => {
			const t = byId.get(m.id)!;
			const what = t.symbol ?? assetName(t.asset);
			return { ...m, title: `${monthDay(m.traded)} · ${kindLabel(t.kind)} · ${what} · ${amountLabel(t)}` };
		})
	);
	/** Month labels, less any that would sit on an edge's date. */
	const months = $derived(timeline.months.filter((mo) => mo.x > 0.1 && mo.x < 0.9));
	const buys = $derived(marks.filter((m) => m.side === 'up').length);
	const sales = $derived(marks.filter((m) => m.side === 'down').length);
	const label = $derived(
		`${marks.length} trades by date traded, ${monthDay(timeline.from)} to ${monthDay(timeline.to)}: ${buys} purchases above the line, ${sales} sales below, each as tall as its filed range.`
	);
</script>

<!--
	The member's trades by date traded: one bar a trade, as tall as the
	form's range (eleven steps, the amount bar's), purchases above the line in
	`--verdict-bull-strong` and sales below in `--verdict-bear-strong` — buys
	and sells carry sentiment rather than price moves, and are the only colour
	on the page besides the amount bars. An exchange or an unread type stands
	above the line in ink. A day's trades stand side by side.

	Drawn once on arrival: each bar grows out of the line, swept left to right
	on the `--stagger` beat over eight beats in all, so the whole set lands as
	one gesture in date order. The bars are keyed by trade, so a refresh that
	answers the same trades updates them in place and nothing replays. Under
	reduced motion they are simply there.
-->
<figure class="timeline">
	<div class="plot" role="img" aria-label={label}>
		<div class="axis" aria-hidden="true"></div>
		<div class="track" aria-hidden="true">
			{#each marks as m (m.id)}
				<span
					class="bar"
					data-side={m.side}
					style:--x={m.x}
					style:--steps={m.steps}
					style:--slot={m.slot}
					title={m.title}
				></span>
			{/each}
		</div>
	</div>
	<div class="scale" aria-hidden="true">
		<span class="edge">{monthDay(timeline.from)}</span>
		{#each months as mo (mo.month)}
			<span class="month" style:--x={mo.x}>{MONTHS[Number(mo.month.slice(5)) - 1]}</span>
		{/each}
		<span class="edge end">{monthDay(timeline.to)}</span>
	</div>
</figure>

<style>
	.timeline {
		margin: 0;
		background: var(--raised);
		border-radius: var(--r-tile);
		padding: 10px 12px 8px;
	}

	/* Eleven steps of 6px either side of the line, and a little air. */
	.plot {
		position: relative;
		height: 148px;
	}

	.axis {
		position: absolute;
		left: 0;
		right: 0;
		top: 50%;
		height: 1px;
		background: var(--ink-line-strong);
	}

	/* The last bar's own width and a day's neighbours are kept inside the box. */
	.track {
		position: absolute;
		inset: 0 28px 0 0;
	}

	.bar {
		position: absolute;
		left: calc(var(--x) * 100% + var(--slot) * 7px);
		width: 5px;
		height: calc(var(--steps) * 6px);
		border-radius: 1px;
		animation: grow var(--dur-meter) var(--ease) backwards;
		animation-delay: calc(var(--stagger) * 8 * var(--x));
	}

	.bar[data-side='up'],
	.bar[data-side='none'] {
		bottom: 50%;
		transform-origin: bottom;
	}

	.bar[data-side='down'] {
		top: calc(50% + 1px);
		transform-origin: top;
		background: var(--verdict-bear-strong);
	}

	.bar[data-side='up'] {
		background: var(--verdict-bull-strong);
	}

	.bar[data-side='none'] {
		background: var(--ink-secondary);
	}

	@keyframes grow {
		from {
			transform: scaleY(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.bar {
			animation: none;
		}
	}

	.scale {
		font-family: var(--font-num);
		position: relative;
		height: 16px;
		margin: 4px 28px 0 0;
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	.edge,
	.month {
		position: absolute;
		top: 0;
		white-space: nowrap;
	}

	.edge {
		left: 0;
	}

	.edge.end {
		left: auto;
		right: -28px;
	}

	.month {
		left: calc(var(--x) * 100%);
		transform: translateX(-50%);
	}

	@media (max-width: 767px) {
		.month {
			display: none;
		}
	}
</style>
