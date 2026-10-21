<script lang="ts">
	import ScreenerRow from './ScreenerRow.svelte';
	import { live } from '$lib/state/live.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import type { SortKey } from '$lib/domain/screenerQuery';

	let { onopen }: { onopen: (symbol: string) => void } = $props();

	const COLUMNS: { key: SortKey; label: string; align: 'left' | 'right' }[] = [
		{ key: 'sym', label: 'Symbol', align: 'left' },
		{ key: 'sector', label: 'Sector', align: 'left' },
		{ key: 'px', label: 'Last', align: 'right' },
		{ key: 'pct', label: 'Chg %', align: 'right' },
		{ key: 'cap', label: 'Mkt cap', align: 'right' },
		{ key: 'pe', label: 'P/E', align: 'right' },
		{ key: 'dy', label: 'Yield', align: 'right' },
		{ key: 'rsi', label: 'RSI', align: 'right' },
		{ key: 'ivr', label: 'IV rank', align: 'right' },
		{ key: 'cons', label: 'Consensus', align: 'left' },
		{ key: 'verdict', label: 'Signal', align: 'left' }
	];
</script>

<div class="header">
	{#each COLUMNS as col (col.key)}
		<button
			class="th"
			class:active={screener.sort === col.key}
			style:text-align={col.align}
			aria-label="{col.label} — {screener.sort === col.key
				? screener.dir === 1
					? 'sorted ascending'
					: 'sorted descending'
				: 'sort'}"
			onclick={() => screener.sortBy(col.key)}
		>
			{col.label}
		</button>
	{/each}
	<span></span>
</div>

<!--
	The tick comes from the feed rather than from this table's own numbers, which
	is what keeps it in step with the rail: the same name flashes in both places
	on the same print.

	Worth knowing where the two clocks differ. `row.px` is the universe snapshot,
	which `screener.load()` refreshes on its own TTL, while the flash follows the
	price poll — so for a followed name the wash can arrive a beat before this
	cell's digits catch up. Overlaying the live price here instead would fix the
	beat and break something worse: the table sorts on `px` and `pct`, so a live
	price would reorder rows under the reader, and rows moving on sort is on the
	design's list of things that must never animate.
-->
<div class="rows">
	{#each screener.rows as row (row.sym)}
		<ScreenerRow
			{row}
			selected={row.sym === selection.symbol}
			tick={live.tick(row.sym)}
			{onopen}
		/>
	{/each}
</div>

<style>
	.header {
		flex: none;
		display: grid;
		grid-template-columns: 150px 118px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
		align-items: center;
		gap: 0 10px;
		height: 28px;
		padding: 0 16px;
		border-bottom: 1px solid var(--ink-rule);
	}

	.th {
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
		transition: color var(--dur-hover) var(--ease);
	}

	.th:hover {
		color: var(--ink-body);
	}

	.th.active {
		color: var(--accent-text);
	}

	.rows {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}

	/*
	 * From 1600 the type steps up a tenth (`--type-scale` in tokens.css) and the
	 * name column takes 30px of the width that otherwise sits empty beside the
	 * grid, so a larger company name truncates no earlier than it does at 1599.
	 * `ScreenerRow` carries the same template.
	 */
	@media (min-width: 1600px) {
		.header {
			grid-template-columns: 180px 118px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
		}
	}

	/*
	 * Below 768 the table keeps four columns: the name, the last, the move, and
	 * the watch toggle. `ScreenerRow` hides the same eight and must stay in step
	 * with the template here — see its own note on why they are not one file.
	 *
	 * Twelve fixed columns come to 966px. On a 390px screen that ran the header
	 * off the right edge with no way to scroll it (the header is `flex: none`,
	 * only `.rows` scrolls), so the labels above the visible cells were the
	 * wrong ones and everything from Mkt cap rightwards was unreachable. Sorting
	 * by a hidden column still works from a wider window; the filters, which are
	 * the phone-sized way to narrow the list, are all still here.
	 */
	@media (max-width: 767px) {
		.header {
			grid-template-columns: minmax(0, 1fr) 76px 66px 30px;
			gap: 0 8px;
			padding: 0 12px;
		}

		.th:nth-child(2),
		.th:nth-child(n + 5):nth-child(-n + 11) {
			display: none;
		}
	}
</style>
