<script lang="ts">
	import { goto } from '$app/navigation';
	import ScreenerRow from './ScreenerRow.svelte';
	import { live } from '$lib/state/live.svelte';
	import { metrics } from '$lib/state/metrics.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import type { ScreenColumn } from '$lib/data/api';
	import { mobileActiveColumns, SECTOR_LABEL, SECTOR_NOTE, TODAY_NOTE } from '$lib/domain/marketScreen';
	import type { ScreenerName } from '$lib/domain/screenerQuery';

	let {
		selectedSymbol,
		onselect,
		onopen
	}: {
		selectedSymbol?: string;
		onselect?: (row: ScreenerName) => void;
		onopen: (symbol: string) => void;
	} = $props();

	const mobileColumns = $derived(mobileActiveColumns(screener.query));

	const COLUMNS: { key: ScreenColumn; label: string; align: 'left' | 'right' }[] = [
		{ key: 'sym', label: 'Symbol', align: 'left' },
		{ key: 'sector', label: SECTOR_LABEL, align: 'left' },
		{ key: 'px', label: 'Last', align: 'right' },
		{ key: 'pct', label: 'Chg %', align: 'right' },
		{ key: 'cap', label: 'Mkt cap', align: 'right' },
		{ key: 'pe', label: 'P/E', align: 'right' },
		{ key: 'dy', label: 'Yield', align: 'right' },
		{ key: 'rsi', label: 'RSI', align: 'right' },
		{ key: 'cons', label: 'Consensus', align: 'left' },
		{ key: 'today', label: 'Today', align: 'left' }
	];

	/** The server sorts every match; a click is a new URL. */
	const sortBy = (key: ScreenColumn) => {
		metrics.track('screener.sort');
		return goto(screener.sortHref(key), { keepFocus: true, noScroll: true });
	};
</script>

<!--
	Table semantics on the grid (#208; deferred from #190): one `table`, a
	header `row` of `columnheader`s with `aria-sort` on the sorted one, and a
	`row` of `cell`s a name. The sort is announced by `aria-sort`, so each head
	button reads as its label alone — the "— sorted descending" label it
	carried as a workaround is gone. The grid's columns are the cells, so the
	templates and the `nth-child` hiding below count them.
-->
<div class="table" role="table" aria-label="Screener results" aria-rowcount={screener.total + 1}>
<div class="header" role="row" aria-rowindex={1}>
	{#each COLUMNS as col (col.key)}
		{@const sorted = screener.query.sort === col.key}
		<div
			class="head"
			class:end={col.align === 'right'}
			class:cons={col.key === 'cons'}
			role="columnheader"
			aria-sort={sorted ? (screener.query.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
		>
			<button
				class="th"
				title={col.key === 'sector' ? SECTOR_NOTE : col.key === 'today' ? TODAY_NOTE : undefined}
				class:active={sorted} class:end={col.align === 'right'} onclick={() => sortBy(col.key)}>
				{col.label}
				{#if sorted}
					<svg class="arrow" viewBox="0 0 8 8" aria-hidden="true">
						<path d={screener.query.dir === 'asc' ? 'M4 1.5 7 6H1z' : 'M4 6.5 1 2h6z'} fill="currentColor" />
					</svg>
				{/if}
			</button>
		</div>
	{/each}
	<div class="head" role="columnheader"><span class="sr">Watchlist</span></div>
</div>

<!--
	The tick comes from the feed rather than from this table's own numbers, which
	is what keeps it in step with the rail: the same name flashes in both places
	on the same print.

	Worth knowing where the two clocks differ. `row.px` is the page the server
	answered, which `screener.load()` refreshes every twenty seconds, while the
	flash follows the price poll — so for a followed name the wash can arrive a beat before this
	cell's digits catch up. Overlaying the live price here instead would fix the
	beat and break something worse: the table sorts on `px` and `pct`, so a live
	price would reorder rows under the reader, and rows moving on sort is on the
	design's list of things that must never animate.
-->
<div class="rows" role="rowgroup">
	{#each screener.rows as row, i (row.sym)}
		<ScreenerRow
			{row}
			index={(screener.result ? (screener.result.page - 1) * screener.result.pageSize : 0) + i + 2}
			tick={live.tick(row.sym)}
			{mobileColumns}
			selected={selectedSymbol === row.sym}
			{onselect}
			{onopen}
		/>
	{/each}
</div>
</div>

<style>
	.table {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	/* Container queries drive desktop/tablet column drops so toggling the 320px
	 * Quick-Preview Drawer reclaims or drops columns smoothly without overflow
	 * (#492). Scoped to `min-width: 768px` so phone sticky headers inside
	 * `ViewScroll` stay unaffected. */
	@media (min-width: 768px) {
		.table {
			container-type: inline-size;
			container-name: screener-table;
		}
	}

	.header {
		flex: none;
		display: grid;
		grid-template-columns: minmax(140px, 1.35fr) minmax(100px, 1fr) 80px 72px 72px 58px 62px 72px 96px 84px 36px;
		align-items: stretch;
		gap: 0 10px;
		/* 40px on a desk (#208), the touch floor and its rule below 1024. */
		height: max(40px, calc(var(--target) + 1px));
		padding: 0 16px 0 18px;
		border-bottom: 1px solid var(--ink-line);
	}

	.head {
		display: flex;
		min-width: 0;
	}

	.head.end {
		justify-content: flex-end;
	}

	/* Consensus is left-aligned immediately after a right-aligned figure column
	   (RSI, or P/E from 768–1023); give the boundary an explicit gutter matching
	   `.cons` in `ScreenerRow` (#449). */
	.head.cons {
		padding-left: 16px;
	}

	/* Each head fills the strip's height, so the press is the strip's and not
	   the label's (#189); below 1024 the strip is the touch target's. Words at
	   12px in label ink, as a column head reads (#208). */
	.th {
		align-self: stretch;
		flex: 1;
		font-size: var(--text-caption);
		color: var(--ink-label);
		white-space: nowrap;
		transition: color var(--dur-hover) var(--ease);
		display: flex;
		align-items: center;
		gap: 4px;
		justify-content: flex-start;
		min-width: 0;
	}

	.th.end {
		justify-content: flex-end;
	}

	.arrow {
		flex: none;
		width: 0.6em;
		height: 0.6em;
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	.th:hover {
		color: var(--ink-body);
	}

	/* A sort is neither selected nor pressed, so it keeps the body ink. */
	.th.active {
		color: var(--ink-body);
		font-weight: 500;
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
	 * The sector takes 6px more (118 → 124, #195): on the 11px floor at the
	 * wide step, "Telecommunications" ran 5px past its cell.
	 * `ScreenerRow` carries the same template.
	 */
	@media (min-width: 1600px) {
		@container screener-table (min-width: 1120px) {
			.header {
				grid-template-columns: minmax(180px, 1.35fr) minmax(124px, 1fr) 80px 72px 72px 58px 62px 72px 96px 84px 36px;
			}
		}
	}

	/*
	 * Container-responsive column drops (`ScreenerRow` carries the identical
	 * templates and hides the identical cells). Measuring `.table` rather than
	 * the window lets the table fit cleanly beside the 320px Quick-Preview
	 * Drawer at 1280/1440/1660 and expand back to all eleven columns when the
	 * drawer is collapsed (#492).
	 */
	@container screener-table (max-width: 1079px) {
		.header {
			grid-template-columns: minmax(140px, 1fr) 80px 72px 72px 58px 62px 72px 96px 84px 36px;
		}

		.head:nth-child(2) {
			display: none;
		}
	}

	@container screener-table (max-width: 909px) {
		.header {
			grid-template-columns: minmax(0, 1fr) 80px 72px 72px 58px 96px 84px 36px;
		}

		.head:nth-child(2),
		.head:nth-child(n + 7):nth-child(-n + 8) {
			display: none;
		}
	}

	@container screener-table (max-width: 759px) {
		.header {
			grid-template-columns: minmax(0, 1fr) 76px 70px 68px 54px 76px 36px;
		}

		.head:nth-child(2),
		.head:nth-child(n + 7):nth-child(-n + 9) {
			display: none;
		}
	}

	/*
	 * Below 768 the table keeps four columns: the name, the last, the move, and
	 * the watch toggle. `ScreenerRow` hides the same seven and must stay in step
	 * with the template here — see its own note on why they are not one file.
	 *
	 * Twelve fixed columns came to 966px. On a 390px screen that ran the header
	 * off the right edge with no way to scroll it (the header is `flex: none`,
	 * only `.rows` scrolls), so the labels above the visible cells were the
	 * wrong ones and everything from Mkt cap rightwards was unreachable. Sorting
	 * by a hidden column still works from a wider window; the filters, which are
	 * the phone-sized way to narrow the list, are all still here.
	 */
	@media (max-width: 767px) {
		.header {
			grid-template-columns: minmax(0, 1fr) 76px 70px 36px;
			gap: 0 8px;
			padding: 0 12px 0 14px;
		}

		/*
		 * The view is one scroller on a phone (`ViewScroll`), so the rows are
		 * content rather than a scroller of their own, and the column heads
		 * are the one strip that stays: 45px, stuck to the top of the view
		 * while the header and the filters scroll away, because a column of
		 * figures without its labels is two columns of numbers.
		 */
		.header {
			position: sticky;
			top: 0;
			z-index: 1;
			background: var(--panel);
		}

		.rows {
			flex: 1 0 auto;
			overflow: visible;
		}

		.head:nth-child(2),
		.head:nth-child(n + 5):nth-child(-n + 10) {
			display: none;
		}
	}
</style>
