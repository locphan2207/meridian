<script lang="ts">
	import { num, pct } from '$lib/domain/format';
	import type { Sentiment } from '$lib/domain/sentiment';

	let { s }: { s: Sentiment } = $props();
</script>

<div class="block">
	<span class="section-label">Analyst ratings · {s.ratingCount} firms</span>

	<div class="verdict-line">
		<span class="verdict">{s.consensus}</span>
		<span class="score">score {s.score.toFixed(2)} / 5</span>
	</div>

	<div class="bar">
		<span class="seg buy" style:width="{s.buyPct}%"></span>
		<span class="seg hold" style:width="{s.holdPct}%"></span>
		<span class="seg sell" style:width="{s.sellPct}%"></span>
	</div>

	<div class="counts">
		<span class="buy-text">Buy {s.buy}</span>
		<span class="hold-text">Hold {s.hold}</span>
		<span class="sell-text">Sell {s.sell}</span>
	</div>

	<span class="section-label target-label">12-month target</span>

	<div class="scale">
		<span class="track"></span>
		<span class="avg" style:left="{s.avgPct}%"></span>
		<span class="now" style:left="{s.nowPct}%"></span>
	</div>

	<div class="scale-legend">
		<span>{num(s.ptLo, 0)}</span>
		<span class="avg-text">avg {num(s.ptAvg, 0)} · {pct(s.upside, 1)} upside</span>
		<span>{num(s.ptHi, 0)}</span>
	</div>
</div>

<style>
	.block {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.verdict-line {
		display: flex;
		align-items: baseline;
		gap: 9px;
	}

	.verdict {
		font-family: var(--font-display);
		font-size: 24px;
		color: var(--accent-text);
	}

	.score {
		font-size: var(--text-row);
		color: var(--ink-tertiary);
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

	.buy-text {
		color: var(--up);
	}

	.hold-text {
		color: var(--ink-tertiary);
	}

	.sell-text {
		color: var(--down);
	}

	.target-label {
		margin-top: 6px;
	}

	.scale {
		position: relative;
		height: 16px;
	}

	.track {
		position: absolute;
		left: 0;
		right: 0;
		top: 7px;
		height: 2px;
		background: rgb(var(--ink) / 0.14);
		display: block;
	}

	.avg {
		position: absolute;
		top: 0;
		width: 2px;
		height: 16px;
		background: var(--accent);
		display: block;
	}

	.now {
		position: absolute;
		top: 2px;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--ink-body);
		transform: translateX(-50%);
		display: block;
		box-shadow: 0 0 0 3px var(--panel);
	}

	.scale-legend {
		display: flex;
		justify-content: space-between;
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.avg-text {
		color: var(--ink-tertiary);
	}
</style>
