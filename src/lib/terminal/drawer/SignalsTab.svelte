<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
	import { NONE, numOr, pctOr } from '$lib/domain/format';
	import { statistics } from '$lib/domain/quote';
	import type { Sentiment } from '$lib/domain/sentiment';
	import type { Read } from '$lib/domain/theRead';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import SignalPill from '$lib/ui/SignalPill.svelte';
	import StatGrid from './StatGrid.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		record: CompanyRecord;
		s: Sentiment;
		read: Read;
	}

	let { view, record, s, read }: Props = $props();

	const stats = $derived(statistics(view, record));
	const hasTarget = $derived(s.ptAvg !== undefined);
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
		<!-- Hours, not days. The label used to read "14d" over a seeded random
		     series with a fabricated "peak Jul 2x" caption. The real source pages
		     thirty messages at a time, so an active name covers a few hours of
		     chatter — `buzzWindow` states whatever window was actually sampled
		     rather than asserting a fortnight. -->
		<span class="section-label">Social buzz{s.buzzWindow ? ` · ${s.buzzWindow}` : ''}</span>

		{#if s.buzz.length}
			<div class="buzz">
				{#each s.buzz as bar, i (i)}
					<span class="bar" class:recent={bar.recent} style:height="{bar.height}%"></span>
				{/each}
			</div>
			<div class="buzz-legend">
				<span>oldest</span>
				<span>{s.buzzDelta ?? ''}</span>
				<span>now</span>
			</div>
		{:else}
			<p class="none">No messages sampled for this name.</p>
		{/if}

		<span class="section-label target-label">12-month target</span>
		{#if hasTarget}
			<div class="scale">
				<span class="track"></span>
				{#if s.avgPct !== undefined}<span class="avg" style:left="{s.avgPct}%"></span>{/if}
				{#if s.nowPct !== undefined}<span class="now" style:left="{s.nowPct}%"></span>{/if}
			</div>
			<div class="scale-legend">
				<span>{numOr(s.ptLo, 0)}</span>
				<span class="avg-text">
					avg {numOr(s.ptAvg, 0)}{s.upside === undefined ? '' : ` · ${pctOr(s.upside, 1)} upside`}
				</span>
				<span>{numOr(s.ptHi, 0)}</span>
			</div>
		{:else}
			<p class="none">No published price target.</p>
		{/if}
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

	/* An absence, stated. Reads as an answer rather than an error. */
	.none {
		margin: 0;
		font-size: var(--text-row);
		color: var(--ink-tertiary);
	}
</style>
