<script lang="ts">
	import { goto } from '$app/navigation';
	import Chip from '$lib/ui/Chip.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import type { ApiScreenFilter, ScreenColumn, ScreenOp } from '$lib/data/api';
	import { COLUMNS, OPS, OP_LABELS, parseAmount } from '$lib/domain/marketScreen';

	/*
	 * Three rows. The sectors and the shortcuts are one-click ways to write a
	 * filter; the third row is every filter in force, as pills, and the builder
	 * that writes one on any column. Every click is a new URL — the screener's
	 * state is its address (`state/screener.svelte.ts`) — so Back undoes it.
	 */
	const nav = (href: string) => goto(href, { keepFocus: true, noScroll: true });

	const f = (column: ScreenColumn, op: ScreenOp, value: string): ApiScreenFilter => ({ column, op, value });

	const SHORTCUTS: { group: string; items: [string, ApiScreenFilter[]][] }[] = [
		{
			group: 'Today',
			items: [
				['Up >3%', [f('pct', 'gt', '3')]],
				['Down <−3%', [f('pct', 'lt', '-3')]]
			]
		},
		{
			group: 'Size',
			items: [
				['Mega ≥$200B', [f('cap', 'gte', '200000000000')]],
				['Over $10B', [f('cap', 'gt', '10000000000')]],
				['Under $2B', [f('cap', 'lt', '2000000000')]]
			]
		},
		{
			group: 'Signal',
			items: [
				['Bullish', [f('verdict', 'is', 'BULLISH')]],
				['Bearish', [f('verdict', 'is', 'BEARISH')]],
				['RSI <30', [f('rsi', 'lt', '30')]],
				['RSI >70', [f('rsi', 'gt', '70')]]
			]
		}
	];

	const sector = $derived(
		screener.query.filters.find((x) => x.column === 'sector' && x.op === 'is' && !x.value.includes('|'))
			?.value
	);
	const otherSectorFilters = $derived(screener.query.filters.some((x) => x.column === 'sector'));

	function pickSector(name: string | undefined) {
		if (name === undefined) {
			nav(
				screener.href({
					...screener.query,
					filters: screener.query.filters.filter((x) => x.column !== 'sector'),
					page: 1
				})
			);
		} else {
			nav(screener.withFilter(f('sector', 'is', name)));
		}
	}

	/* ---- The builder ---------------------------------------------------- */

	let open = $state(false);
	let column = $state<ScreenColumn>('cap');
	let op = $state<ScreenOp>('gt');
	let value = $state('');
	let problem = $state<string | null>(null);

	const spec = $derived(COLUMNS[column]);
	/** The warmer's floor as the server answers it, "$2B"; unknown before the first answer. */
	const floor = $derived(screener.result ? `$${screener.result.columns.floor / 1e9}B` : undefined);
	const ops = $derived(OPS[spec.kind]);
	/** A closed list to pick from, where the column has one. */
	const choices = $derived(
		column === 'sector'
			? screener.sectors
			: column === 'exchange' || column === 'verdict'
				? (spec.values ?? [])
				: undefined
	);
	const hint = $derived(
		spec.kind === 'number'
			? spec.unit === '$'
				? column === 'cap'
					? 'e.g. 10B'
					: 'e.g. 25'
				: spec.unit === '%'
					? 'percent, e.g. -3'
					: 'a number'
			: spec.kind === 'text'
				? 'some letters'
				: 'a value; | between several'
	);

	function chooseColumn(next: ScreenColumn) {
		column = next;
		const allowed = OPS[COLUMNS[next].kind];
		if (!allowed.includes(op)) op = allowed[0];
		value = '';
		problem = null;
	}

	function add(event: SubmitEvent) {
		event.preventDefault();
		const raw = value.trim();
		if (!raw) {
			problem = 'Give it a value';
			return;
		}
		let written = raw;
		if (spec.kind === 'number') {
			const n = parseAmount(raw);
			if (n === undefined) {
				problem = `“${raw}” is not a number`;
				return;
			}
			written = String(n);
		}
		problem = null;
		value = '';
		open = false;
		nav(screener.withFilter({ column, op, value: written }));
	}
</script>

<div class="filters">
	<div class="row" data-sideways>
		<span class="group-label">Sector</span>
		<div class="chips">
			<Chip label="All" active={!otherSectorFilters} onclick={() => pickSector(undefined)} />
			{#each screener.sectors as name (name)}
				<Chip label={name} active={sector === name} onclick={() => pickSector(name)} />
			{/each}
		</div>
	</div>

	<div class="row" data-sideways>
		{#each SHORTCUTS as { group, items }, g (group)}
			{#if g > 0}<span class="divider"></span>{/if}
			<span class="group-label">{group}</span>
			<div class="chips">
				{#each items as [label, fs] (label)}
					<Chip {label} active={screener.has(fs)} onclick={() => nav(screener.toggleFilters(fs))} />
				{/each}
			</div>
		{/each}
	</div>

	<div class="row pills">
		<span class="group-label">Filters</span>
		<div class="pill-list">
			{#each screener.pills as pill, i (`${pill.column}:${pill.op}:${pill.value}`)}
				<span class="pill" title={pill.unchecked ? `${pill.unchecked.toLocaleString('en-US')} names have no ${COLUMNS[pill.column].label} to check` : undefined}>
					<span class="pill-label">{pill.label}</span>
					{#if pill.unchecked}<span class="unchecked">{pill.unchecked.toLocaleString('en-US')} unchecked</span>{/if}
					<button
						class="drop"
						aria-label="Remove filter {pill.label}"
						onclick={() => nav(screener.withoutFilter(i))}>×</button
					>
				</span>
			{:else}
				<span class="none">None: every listing</span>
			{/each}
			<button class="add" aria-expanded={open} onclick={() => (open = !open)}>
				{open ? 'Close' : '+ Filter'}
			</button>
		</div>
	</div>

	{#if open}
		<form class="builder" onsubmit={add}>
			<label class="field">
				<span class="sr">Column</span>
				<select value={column} onchange={(e) => chooseColumn(e.currentTarget.value as ScreenColumn)}>
					{#each Object.entries(COLUMNS) as [key, c] (key)}
						<option value={key}>{c.label}{c.warmed && floor ? ` (over ${floor})` : ''}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="sr">Operator</span>
				<select bind:value={op}>
					{#each ops as o (o)}
						<option value={o}>{OP_LABELS[o]}</option>
					{/each}
				</select>
			</label>
			<label class="field grow">
				<span class="sr">Value</span>
				{#if choices}
					<select bind:value>
						<option value="" disabled>Choose…</option>
						{#each choices as c (c)}
							<option value={c}>{c}</option>
						{/each}
					</select>
				{:else}
					<input bind:value placeholder={hint} inputmode={spec.kind === 'number' ? 'decimal' : 'text'} />
				{/if}
			</label>
			<button class="apply" type="submit">Add</button>
			{#if problem}<span class="problem" role="alert">{problem}</span>{/if}
		</form>
	{/if}
</div>

<style>
	.filters {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 7px;
		padding: 11px 16px 12px;
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	.row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.group-label {
		font-size: var(--text-micro);
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--ink-caption-dim);
		flex: none;
	}

	.row > .group-label:first-child {
		width: 56px;
	}

	.chips {
		display: flex;
		gap: 5px;
		flex: none;
	}

	.divider {
		width: 1px;
		height: 16px;
		background: var(--ink-rule);
		display: block;
		flex: none;
		margin: 0 4px;
	}

	/* Sideways rows scroll rather than wrap: one line each, every chip one tap away. */
	.row[data-sideways] {
		overflow-x: auto;
		scrollbar-width: none;
	}

	.row[data-sideways]::-webkit-scrollbar {
		display: none;
	}

	.pills {
		align-items: flex-start;
	}

	.pills > .group-label {
		padding-top: 5px;
	}

	.pill-list {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
		min-width: 0;
	}

	.pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: var(--text-small);
		padding: 2px 4px 2px 9px;
		border-radius: var(--r-chip);
		background: var(--accent-chip-active);
		color: var(--accent-text);
		max-width: 100%;
	}

	.pill-label {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.unchecked {
		font-size: var(--text-micro);
		color: var(--ink-caption);
		white-space: nowrap;
	}

	.drop {
		font-size: var(--text-row);
		line-height: 1;
		padding: 1px 5px;
		color: var(--ink-tertiary);
		border-radius: var(--r-chip);
	}

	.drop:hover {
		color: var(--ink-body);
		background: var(--ink-hover);
	}

	.none {
		font-size: var(--text-small);
		color: var(--ink-caption-dim);
		padding: 3px 0;
	}

	.add {
		font-size: var(--text-small);
		padding: 3px 9px;
		border-radius: var(--r-chip);
		border: 1px dashed var(--ink-border-soft);
		color: var(--ink-value);
		white-space: nowrap;
	}

	.add:hover {
		color: var(--accent-text);
		border-color: var(--accent);
	}

	.builder {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		padding-left: 66px;
	}

	.field {
		display: flex;
		min-width: 0;
	}

	.field.grow {
		flex: 1 1 140px;
		max-width: 260px;
	}

	select,
	input {
		font: inherit;
		font-size: var(--text-row);
		color: var(--ink-value);
		background: var(--panel);
		border: 1px solid var(--ink-border-soft);
		border-radius: var(--r-control);
		padding: 4px 7px;
		min-width: 0;
		width: 100%;
	}

	select:focus-visible,
	input:focus-visible {
		outline: 1px solid var(--accent);
		outline-offset: 0;
	}

	.apply {
		font-size: var(--text-row);
		padding: 4px 12px;
		border-radius: var(--r-control);
		border: 1px solid var(--accent);
		color: var(--accent-text);
	}

	.apply:hover {
		background: var(--accent-hover);
	}

	.problem {
		font-size: var(--text-small);
		color: var(--down);
		flex-basis: 100%;
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	@media (max-width: 767px) {
		.filters {
			padding: 9px 0 10px;
			gap: 6px;
		}

		.row,
		.builder {
			padding: 0 12px;
		}

		.row > .group-label:first-child {
			width: 44px;
		}
	}
</style>
