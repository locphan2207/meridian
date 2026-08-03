<script lang="ts">
	import SignalPill from '$lib/ui/SignalPill.svelte';
	import StatGrid from './StatGrid.svelte';
	import { statistics } from '$lib/domain/quote';
	import { sentiment } from '$lib/domain/sentiment';
	import { num, pct } from '$lib/domain/format';
	import type { Read } from '$lib/domain/theRead';

	let { symbol, read }: { symbol: string; read: Read } = $props();

	const s = $derived(sentiment(symbol));
	const stats = $derived(statistics(symbol));
</script>

<div class="columns">
	<div class="col">
		<span class="section-label">Signal board</span>
		<div class="board">
			{#each read.checks as check (check.name)}
				<div class="signal">
					<span class="name">{check.name}</span>
					<SignalPill verdict={check.verdict} />
					<span class="detail">{check.detail}</span>
					<span class="value">{check.value}</span>
				</div>
			{/each}
		</div>
	</div>

	<div class="col">
		<span class="section-label">Social buzz · 14d</span>
		<div class="buzz">
			{#each s.buzz as bar, i (i)}
				<span class="bar" class:recent={bar.recent} style:height="{bar.height}%"></span>
			{/each}
		</div>
		<div class="buzz-legend">
			<span>Jul 20</span>
			<span>{s.buzzPeak}</span>
			<span>Aug 2</span>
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

	<div class="col">
		<StatGrid title="Key statistics" stats={stats.slice(0, 10)} columns={1} />
	</div>
</div>

<style>
	.columns {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: grid;
		grid-template-columns: 1.15fr 1fr 0.95fr;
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

	.board {
		display: flex;
		flex-direction: column;
	}

	.signal {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 2px 10px;
		padding: 7px 0;
		border-bottom: 1px solid var(--ink-rule-faint);
		align-items: center;
	}

	.name {
		font-size: 12px;
	}

	.detail {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.value {
		font-size: 10.5px;
		text-align: right;
		color: var(--ink-secondary);
	}

	.buzz {
		display: flex;
		align-items: flex-end;
		gap: 3px;
		height: 64px;
	}

	.bar {
		flex: 1;
		border-radius: 2px;
		display: block;
		background: rgb(var(--accent-rgb) / 0.4);
	}

	.bar.recent {
		background: var(--accent);
	}

	.buzz-legend,
	.scale-legend {
		display: flex;
		justify-content: space-between;
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.target-label {
		margin-top: 8px;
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

	.avg-text {
		color: var(--ink-tertiary);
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
