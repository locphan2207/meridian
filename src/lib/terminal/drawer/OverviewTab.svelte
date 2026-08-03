<script lang="ts">
	import { statistics } from '$lib/domain/quote';
	import { sentiment } from '$lib/domain/sentiment';
	import { DB } from '$lib/data/mock/db';
	import { pct } from '$lib/domain/format';
	import StatGrid from './StatGrid.svelte';
	import AnalystRatings from './AnalystRatings.svelte';

	let { symbol }: { symbol: string } = $props();

	const stats = $derived(statistics(symbol));
	const s = $derived(sentiment(symbol));
	const d = $derived(DB[symbol]);

	const performance = $derived([
		{ k: 'Today', v: pct(d.pct) },
		{ k: '5 sessions', v: pct(d.pct * 1.4) },
		{ k: 'vs 52w high', v: pct((d.px / d.hi - 1) * 100) },
		{ k: 'vs 52w low', v: pct((d.px / d.lo - 1) * 100) }
	]);

	const valuation = $derived([
		{ k: 'P/E trailing', v: d.pe.toFixed(1) },
		{ k: 'P/E forward', v: d.fpe.toFixed(1) },
		{ k: 'PEG (est)', v: (d.pe / Math.max(1, d.fpe * 0.4)).toFixed(2) },
		{ k: 'Beta (5y)', v: d.beta.toFixed(2) }
	]);
</script>

<div class="columns">
	<div class="col">
		<StatGrid title="Key statistics" {stats} />
	</div>

	<div class="col">
		<AnalystRatings {s} />
	</div>

	<div class="col">
		<StatGrid title="Performance" stats={performance} columns={1} />
		<StatGrid title="Valuation" stats={valuation} columns={1} />
	</div>
</div>

<style>
	.columns {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: grid;
		grid-template-columns: 1.15fr 1fr 0.85fr;
	}

	.col {
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		min-width: 0;
	}

	.col + .col {
		border-left: 1px solid var(--ink-rule-soft);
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
