<script lang="ts">
	import FearGreedDial from './FearGreedDial.svelte';
	import { sentiment } from '$lib/domain/sentiment';
	import { num, pct } from '$lib/domain/format';

	let { symbol }: { symbol: string } = $props();

	const s = $derived(sentiment(symbol));

	const SIM_HINT = 'Simulated — no endpoint for this figure on the current data plan.';
</script>

<div class="columns">
	<!-- Coverage — the one column that goes real, off /stock/recommendation.
	     Crowd and Positioning below it cannot: social sentiment is premium on
	     this vendor and it carries no options data at all. -->
	<div class="col">
		<span class="section-label">
			Coverage
			{#if !s.coverageReal}<span class="sim-tag" title={SIM_HINT}>sim</span>{/if}
		</span>
		<span class="verdict">{s.consensus}</span>
		<span class="sub">{s.ratingCount} firms · score {s.score.toFixed(2)} / 5</span>

		<div class="bar">
			<span class="seg buy" style:width="{s.buyPct}%"></span>
			<span class="seg hold" style:width="{s.holdPct}%"></span>
			<span class="seg sell" style:width="{s.sellPct}%"></span>
		</div>
		<div class="counts">
			<span class="up-text">Buy {s.buy}</span>
			<span class="dim">Hold {s.hold}</span>
			<span class="down-text">Sell {s.sell}</span>
		</div>

		<div class="tile">
			<span class="tile-label">12-month target <span class="sim-tag" title={SIM_HINT}>sim</span></span>
			<span class="tile-value">{num(s.ptAvg, 0)}</span>
			<span class="tile-note" data-dir={s.upside >= 0 ? 'up' : 'down'}>
				{pct(s.upside, 1)} upside · range {num(s.ptLo, 0)}–{num(s.ptHi, 0)}
			</span>
		</div>
	</div>

	<!-- Crowd -->
	<div class="col">
		<span class="section-label">Crowd <span class="sim-tag" title={SIM_HINT}>sim</span></span>
		<FearGreedDial {s} />

		<div class="split">
			<span class="bull" style:width="{s.bull}%">{s.bull}% bull</span>
			<span class="bear" style:width="{s.bear}%">{s.bear}% bear</span>
		</div>
		<span class="sub centred">{s.votes} votes · buzz {s.buzzDelta} over 14d</span>
	</div>

	<!-- Positioning -->
	<div class="col">
		<span class="section-label">Positioning <span class="sim-tag" title={SIM_HINT}>sim</span></span>

		<div class="tile">
			<span class="tile-label">Put / call</span>
			<span class="tile-value" data-dir={s.pcr > 1 ? 'down' : 'up'}>{s.pcr.toFixed(2)}</span>
			<span class="tile-note">{s.pcrNote}</span>
		</div>

		<div class="tile">
			<span class="tile-label">Short interest</span>
			<span class="tile-value">{s.shortInterest}</span>
			<span class="tile-note">{s.shortNote}</span>
		</div>

		<div class="tile">
			<span class="tile-label">Social buzz · 14d</span>
			<span class="tile-value up-text">{s.buzzDelta}</span>
			<span class="tile-note">{s.buzzPeak}</span>
		</div>
	</div>
</div>

<style>
	.columns {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
	}

	.col {
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.col + .col {
		border-left: 1px solid var(--ink-rule-soft);
	}

	.verdict {
		font-family: var(--font-display);
		font-size: 25px;
		color: var(--accent-text);
	}

	.sub {
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}

	.centred {
		text-align: center;
	}

	.bar {
		display: flex;
		height: 6px;
		border-radius: 3px;
		overflow: hidden;
		background: rgb(var(--ink) / 0.1);
	}

	.seg {
		display: block;
	}

	.buy {
		background: var(--up);
	}

	.hold {
		background: rgb(var(--ink) / 0.35);
	}

	.sell {
		background: var(--down);
	}

	.counts {
		display: flex;
		gap: 14px;
		font-size: var(--text-row);
	}

	.up-text {
		color: var(--up);
	}

	.down-text {
		color: var(--down);
	}

	.dim {
		color: var(--ink-tertiary);
	}

	.split {
		display: flex;
		height: 22px;
		border-radius: var(--r-pill);
		overflow: hidden;
	}

	.bull,
	.bear {
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 10.5px;
		font-weight: 600;
		color: var(--panel);
	}

	.bull {
		background: var(--up);
	}

	.bear {
		background: var(--down);
	}

	.tile {
		background: var(--raised);
		border-radius: var(--r-control);
		padding: 9px 11px;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.tile-label {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.4);
	}

	.tile-value {
		font-size: var(--text-hero-stat);
		font-weight: 600;
	}

	.tile-note {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	/* Below 768 the drawer's columns stack into one. */
	@media (max-width: 767px) {
		.columns {
			grid-template-columns: 1fr;
		}

		.col + .col {
			border-left: none;
			border-top: 1px solid var(--ink-rule-soft);
		}
	}
</style>
