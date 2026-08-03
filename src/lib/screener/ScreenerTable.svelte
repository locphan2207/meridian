<script lang="ts">
	import ScreenerRow from './ScreenerRow.svelte';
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

<div class="rows">
	{#each screener.rows as row (row.sym)}
		<ScreenerRow {row} selected={row.sym === selection.symbol} {onopen} />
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
</style>
