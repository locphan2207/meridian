<script lang="ts">
	import { DB } from '$lib/data/mock/db';
	import { pct } from '$lib/domain/format';
	import { statistics, type Stat } from '$lib/domain/quote';
	import { sentiment } from '$lib/domain/sentiment';
	import { company } from '$lib/state/company.svelte';
	import { quoteOf } from '$lib/state/live.svelte';
	import StatGrid from './StatGrid.svelte';
	import AnalystRatings from './AnalystRatings.svelte';

	let { symbol }: { symbol: string } = $props();

	const stats = $derived(statistics(symbol));
	const s = $derived(sentiment(symbol));
	const d = $derived(quoteOf(symbol) ?? DB[symbol]);
	const f = $derived(company.get(symbol).fundamentals);

	/**
	 * A trailing return, real when the metric map carried one.
	 *
	 * The fallback is the old fabrication — the day move scaled by an arbitrary
	 * factor — kept only so a keyless run still renders the block it always did.
	 * It is marked `sim`, which is the difference between a placeholder and a
	 * claim.
	 */
	function window(label: string, real: number | undefined, fallback: number): Stat {
		return real === undefined
			? { k: label, v: pct(fallback), sim: true }
			: { k: label, v: pct(real) };
	}

	const performance = $derived<Stat[]>([
		// Today is the live day move either way — it comes off the quote, not the
		// metric map, so it is never the fabricated one.
		{ k: 'Today', v: pct(d.pct) },
		window('5 sessions', f?.return5D, d.pct * 1.4),
		window('13 weeks', f?.return13W, d.pct * 3.1),
		window('Year to date', f?.returnYTD, d.pct * 6.4),
		window('52 weeks', f?.return52W, d.pct * 8.2),
		// Derived from the live price against the 52-week range, so this is real
		// exactly when the range is.
		{ k: 'vs 52w high', v: pct((d.px / d.hi - 1) * 100), sim: f?.week52High === undefined },
		{ k: 'vs 52w low', v: pct((d.px / d.lo - 1) * 100), sim: f?.week52Low === undefined }
	]);

	const valuation = $derived<Stat[]>([
		{ k: 'P/E trailing', v: d.pe.toFixed(1), sim: f?.peTTM === undefined },
		{ k: 'P/E forward', v: d.fpe.toFixed(1), sim: f?.peForward === undefined },
		// PEG is computed off the forward multiple, so it inherits its provenance
		// and is simulated wherever that is.
		{ k: 'PEG (est)', v: (d.pe / Math.max(1, d.fpe * 0.4)).toFixed(2), sim: f?.peForward === undefined },
		{ k: 'Beta (5y)', v: d.beta.toFixed(2), sim: f?.beta === undefined }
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
