<script lang="ts">
	import { goto } from '$app/navigation';
	import ScreenerRow from './ScreenerRow.svelte';
	import { live } from '$lib/state/live.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import type { ScreenColumn } from '$lib/data/api';

	let { onopen }: { onopen: (symbol: string) => void } = $props();

	const COLUMNS: { key: ScreenColumn; label: string; align: 'left' | 'right' }[] = [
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

	/** The server sorts every match; a click is a new URL. */
	const sortBy = (key: ScreenColumn) => goto(screener.sortHref(key), { keepFocus: true, noScroll: true });
</script>

<div class="header">
	{#each COLUMNS as col (col.key)}
		{@const sorted = screener.query.sort === col.key}
		<button
			class="th"
			class:active={sorted}
			class:end={col.align === 'right'}
			aria-label="{col.label} — {screener.query.sort === col.key
				? screener.query.dir === 'asc'
					? 'sorted ascending'
					: 'sorted descending'
				: 'sort'}"
			onclick={() => sortBy(col.key)}
		>
			{col.label}
			{#if sorted}
				<svg class="arrow" viewBox="0 0 8 8" aria-hidden="true">
					<path d={screener.query.dir === 'asc' ? 'M4 1.5 7 6H1z' : 'M4 6.5 1 2h6z'} fill="currentColor" />
				</svg>
			{/if}
		</button>
	{/each}
	<span></span>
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
		height: max(28px, calc(var(--target) + 1px));
		padding: 0 16px;
		border-bottom: 1px solid var(--ink-rule);
	}

	/* Each head fills the strip's height, so the press is the strip's and not
	   the label's 15px (#189); below 1024 the strip is the touch target's. */
	.th {
		align-self: stretch;
		font-family: var(--font-num);
		font-size: var(--text-micro);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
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
		.header {
			grid-template-columns: 180px 124px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
		}
	}

	/*
	 * Below 1100 the table drops columns rather than running off the edge.
	 * `ScreenerRow` carries the same templates and hides the same cells.
	 *
	 * Twelve fixed columns and their gaps come to 1,108px, and nothing answered
	 * for the widths between the phone and 1100: at 768 `.rows` scrolled 326px
	 * sideways, at 1000 94px and at 1024 70px, while the header — `flex: none`,
	 * not part of that scroller — had the right-hand labels off the edge with no
	 * way to reach them (RSI to Signal at 768, Signal alone at 1024), so the
	 * labels over the right-hand cells were the wrong ones. The frame clips
	 * rather than scrolls, so nothing showed it.
	 *
	 * What goes is what the row is not asking. Sector goes first, from 1099: it
	 * is a filter above the table, the phone drops it too, and its 128px is all
	 * 1024 was short of.
	 */
	@media (max-width: 1099px) {
		.header {
			grid-template-columns: 150px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
		}

		.th:nth-child(2) {
			display: none;
		}
	}

	/*
	 * 768–1023 keeps eight of the twelve: the name, the last, the move, market
	 * cap, P/E, consensus, the signal and the watch toggle.
	 *
	 * RSI and IV rank are two of the inputs the Signal column already reduces,
	 * and the drawer's Signals tab shows each in full one tap away; Yield is the
	 * least-read fundamental beside P/E. Three of the six Pro columns stay, so
	 * the paid table still looks like itself on a tablet. The name takes what is
	 * left, as on the phone.
	 */
	@media (max-width: 1023px) {
		.header {
			grid-template-columns: minmax(0, 1fr) 84px 74px 84px 62px 92px 86px 30px;
		}

		.th:nth-child(2),
		.th:nth-child(n + 7):nth-child(-n + 9) {
			display: none;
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

		.th:nth-child(2),
		.th:nth-child(n + 5):nth-child(-n + 11) {
			display: none;
		}
	}
</style>
