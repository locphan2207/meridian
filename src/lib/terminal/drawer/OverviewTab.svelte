<script lang="ts">
	import type { SymbolView } from '$lib/data/view';
	import { pctOr, type NONE } from '$lib/domain/format';
	import {
		performance as performanceOf,
		statistics,
		valuation as valuationOf,
		type Stat
	} from '$lib/domain/quote';
	import type { CompanyRecord } from '$lib/state/company.svelte';
	import StatGrid from './StatGrid.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		record: CompanyRecord;
	}

	let { view, record }: Props = $props();

	/*
	 * All three blocks moved into `domain/quote.ts`.
	 *
	 * They were assembled here, and the assembly is what made them wrong. The
	 * performance block scaled the day's move by 1.4, 3.1, 6.4 and 8.2 and
	 * presented the results as trailing returns over four windows; the valuation
	 * block divided P/E by 40% of the forward P/E and called it PEG, which has no
	 * growth term in it. Both are real computations over real inputs now, and both
	 * belong next to the other formatting rather than in markup.
	 */
	const stats = $derived<Stat[]>(statistics(view, record));
	const performance = $derived<Stat[]>(performanceOf(view));
	const valuation = $derived<Stat[]>(valuationOf(view));

	// Where the price sits against its own 52-week range — real exactly when the
	// range is, and absent rather than computed off a fabricated bound.
	const vsHigh = $derived(
		view?.px !== undefined && view.company?.week52High
			? (view.px / view.company.week52High - 1) * 100
			: undefined
	);
	const vsLow = $derived(
		view?.px !== undefined && view.company?.week52Low
			? (view.px / view.company.week52Low - 1) * 100
			: undefined
	);

	const range = $derived<Stat[]>([
		{ k: 'vs 52w high', v: pctOr(vsHigh) },
		{ k: 'vs 52w low', v: pctOr(vsLow) }
	]);

	/*
	 * Every figure on this tab is drawn from the company record, so one flag
	 * covers the tab. (The analyst ratings that used to sit between these grids
	 * are the Coverage group on Signals now, beside the check they back.)
	 *
	 * `settled` is the right test rather than "is `company` undefined": it is set
	 * once the request comes back *whatever it returned*, which is exactly the
	 * moment an em dash stops being a lie and starts being the answer. Until
	 * then this tab printed a full column of dashes over a record that was still
	 * in flight — sixteen of them for a name that had thirteen real figures a
	 * few hundred milliseconds later.
	 */
	const pending = $derived(!record.settled);
</script>

<div class="columns">
	<div class="col">
		<StatGrid title="Key statistics" {stats} {pending} />
	</div>

	<div class="col">
		<StatGrid title="Performance" stats={performance} columns={1} {pending} />
		<StatGrid title="Range" stats={range} columns={1} {pending} />
		<StatGrid title="Valuation" stats={valuation} columns={1} {pending} />
	</div>
</div>

<style>
	.columns {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: grid;
		/* Key statistics is a two-up grid and the right-hand blocks are one
		   column each, so the left takes the larger share. */
		grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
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
