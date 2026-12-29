<script lang="ts">
	import { goto } from '$app/navigation';
	import { metrics } from '$lib/state/metrics.svelte';
	import { screener } from '$lib/state/screener.svelte';
	import type { ApiScreenFilter, ScreenColumn, ScreenOp } from '$lib/data/api';
	import {
		COLUMNS,
		OPS,
		OP_LABELS,
		PRESETS,
		SECTOR_LABEL,
		SECTOR_NOTE,
		describeParts,
		parseAmount,
		presetLabel
	} from '$lib/domain/marketScreen';

	/*
	 * The query bar (#208): one field holding every filter in force as a
	 * token, "Add a filter" (the builder, which writes one on any column), and
	 * at the right a Sector menu and Reset; under it, one quiet row of
	 * presets. It replaced 22 bordered chips in three labelled rows with the
	 * applied filters on a fourth. The tokens are a rendering of
	 * `screener.query.filters` and nothing else, so every filter a URL can
	 * carry — the builder's included — is a token with its own remove button.
	 * Every click is a new URL — the screener's state is its address
	 * (`state/screener.svelte.ts`) — so Back undoes it.
	 */
	const nav = (href: string) => goto(href, { keepFocus: true, noScroll: true });
	const applyFilter = (href: string) => {
		metrics.track('screener.filter');
		return nav(href);
	};

	const f = (column: ScreenColumn, op: ScreenOp, value: string): ApiScreenFilter => ({ column, op, value });

	const sector = $derived(
		screener.query.filters.find((x) => x.column === 'sector' && x.op === 'is' && !x.value.includes('|'))
			?.value
	);
	/** A sector filter the menu cannot show as one choice: several, or "is not". */
	const otherSectorFilters = $derived(sector === undefined && screener.query.filters.some((x) => x.column === 'sector'));
	const SEVERAL = '__several';

	function pickSector(name: string | undefined) {
		if (name === SEVERAL) return;
		if (name === undefined) {
			applyFilter(
				screener.href({
					...screener.query,
					filters: screener.query.filters.filter((x) => x.column !== 'sector'),
					page: 1
				})
			);
		} else {
			applyFilter(screener.withFilter(f('sector', 'is', name)));
		}
	}

	function resetAll() {
		if (screener.query.filters.length > 0) metrics.track('screener.filter');
		void nav(screener.resetHref());
	}

	/* ---- The builder ---------------------------------------------------- */

	let open = $state(false);
	const builderId = 'screener-builder';
	const n = (x: number) => x.toLocaleString('en-US');
	/** The filter whose removal would show the most names, while the result is empty. */
	const blocking = $derived(screener.result?.total === 0 ? screener.result.blocking?.index : undefined);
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
			: column === 'exchange' || column === 'today'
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
		applyFilter(screener.withFilter({ column, op, value: written }));
	}
</script>

<div class="filters">
	<!--
		The field. Tokens wrap onto a second line rather than scroll: every
		filter in force stays in view with its remove button. In the DOM the
		remove buttons come first, then "Add a filter", then the Sector menu and
		Reset, then the presets — the order they read in.
	-->
	<div class="bar">
		{#each screener.pills as pill, i (`${pill.column}:${pill.op}:${pill.value}`)}
			{@const words = describeParts(pill)}
			<span
				class="token"
				data-blocking={blocking === i || undefined}
				title={pill.unchecked
					? `${n(pill.unchecked)} names have no ${COLUMNS[pill.column].label} to check`
					: undefined}
			>
				<span class="t-label">{words.label}</span>
				<span class="t-op">{words.op}</span>
				<span class="t-value">{words.value}</span>
				{#if pill.unchecked}<span class="unchecked">· {n(pill.unchecked)} unchecked</span>{/if}
				<button class="remove" aria-label="Remove the filter {pill.label}" onclick={() => applyFilter(screener.withoutFilter(i))}>
					<svg viewBox="0 0 14 14" aria-hidden="true"><path d="m3.5 3.5 7 7M10.5 3.5l-7 7" /></svg>
				</button>
			</span>
		{/each}

		<button class="add" aria-expanded={open} aria-controls={builderId} onclick={() => (open = !open)}>
			<svg viewBox="0 0 14 14" aria-hidden="true"><path d={open ? 'm3.5 3.5 7 7M10.5 3.5l-7 7' : 'M7 2.5v9M2.5 7h9'} /></svg>
			{open ? 'Close' : 'Add a filter'}
		</button>

		<span class="grow"></span>

		<label class="sector" title={SECTOR_NOTE}>
			<span class="sr">{SECTOR_LABEL}</span>
			<select
				value={otherSectorFilters ? SEVERAL : (sector ?? '')}
				onchange={(e) => pickSector(e.currentTarget.value || undefined)}
			>
				<option value="">Nasdaq sectors</option>
				{#if otherSectorFilters}<option value={SEVERAL} disabled>Several Nasdaq sectors</option>{/if}
				{#each screener.sectors as name (name)}
					<option value={name}>{name}</option>
				{/each}
			</select>
			<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
		</label>

		<button class="reset" onclick={resetAll}>Reset</button>
	</div>

	{#if open}
		<form class="builder" id={builderId} onsubmit={add}>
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

	<!--
		The presets: plain text buttons, no borders, one row. A preset already
		in force is pressed, and pressing it again takes its token off. On a
		phone the row scrolls sideways rather than wrap into four lines of 44px
		targets, as the chip rows it replaced did.
	-->
	<div class="presets" data-sideways>
		<span class="try">Try</span>
		{#each PRESETS as f (`${f.column}:${f.op}:${f.value}`)}
			{@const on = screener.has([f])}
			<button class="preset" aria-pressed={on} onclick={() => applyFilter(screener.toggleFilters([f]))}>{presetLabel(f)}</button>
		{/each}
	</div>
</div>

<style>
	.filters {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 2px 16px 14px;
	}

	/* ---- The field ------------------------------------------------------ */

	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		min-height: 46px;
		padding: 6px 8px;
		border-radius: var(--r-field);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line-faint);
	}

	.token {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 32px;
		max-width: 100%;
		padding: 0 3px 0 12px;
		border-radius: var(--r-control);
		background: var(--accent-chip);
		font-size: var(--text-ui);
		white-space: nowrap;
	}

	/* The filter that emptied the result, while it is empty: the one the
	   no-matches offer would drop. */
	.token[data-blocking] {
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.t-label {
		color: var(--ink-secondary);
	}

	.t-op {
		font-family: var(--font-num);
		color: var(--ink-secondary);
	}

	.t-value {
		font-family: var(--font-num);
		font-weight: 500;
		color: var(--ink-body);
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.unchecked {
		font-family: var(--font-num);
		font-size: var(--text-caption);
		color: var(--ink-secondary);
	}

	svg {
		flex: none;
		width: 14px;
		height: 14px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* 26px inside a 32px token on a desk; the touch floor below 1024 (#189). */
	.remove {
		flex: none;
		display: grid;
		place-items: center;
		width: max(26px, var(--target));
		height: max(26px, var(--target));
		border-radius: var(--r-chip);
		color: var(--ink-secondary);
		transition: background var(--dur-hover) var(--ease);
	}

	.remove:hover {
		color: var(--ink-body);
		background: var(--ink-hover);
	}

	.add,
	.reset,
	.sector select {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: max(32px, var(--target));
		padding: 0 12px;
		border-radius: var(--r-control);
		font-size: var(--text-ui);
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.add {
		color: var(--accent-text);
		font-weight: 500;
	}

	.add:hover,
	.reset:hover,
	.sector select:hover {
		background: var(--ink-hover);
	}

	.grow {
		flex: 1 1 0;
	}

	/* A native menu dressed as the bar's buttons: the platform's own list,
	   keyboard and screen-reader behaviour, on a phone its wheel. */
	.sector {
		position: relative;
		display: inline-flex;
		align-items: center;
		min-width: 0;
	}

	.sector select {
		appearance: none;
		field-sizing: content;
		max-width: 220px;
		padding-right: 28px;
		font: inherit;
		font-size: var(--text-ui);
		color: var(--ink-secondary);
		background: none;
		border: 0;
		text-overflow: ellipsis;
		cursor: pointer;
	}

	.sector select:focus-visible {
		outline: 1px solid var(--accent);
		outline-offset: 0;
	}

	.chev {
		position: absolute;
		right: 10px;
		width: 12px;
		height: 12px;
		color: var(--ink-secondary);
		pointer-events: none;
	}

	.reset {
		font-weight: 500;
		color: var(--ink-body);
		box-shadow: inset 0 0 0 1px var(--ink-line);
	}

	/* ---- The presets ---------------------------------------------------- */

	.presets {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		padding: 0;
	}

	.try {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		color: var(--ink-label);
		margin-right: 4px;
		white-space: nowrap;
	}

	/* Quick-access preset pills on the flush seam grid (#492): `--raised`
	   surface, `--r-chip` micro-radius, `--target` hit floor (26px desk,
	   44px touch), and `--surface-active` + `--accent-text` when pressed. */
	.preset {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: max(26px, var(--target));
		padding: 0 10px;
		border-radius: var(--r-chip);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--ink-line-faint);
		font-size: var(--text-small);
		color: var(--ink-secondary);
		white-space: nowrap;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease),
			box-shadow var(--dur-hover) var(--ease);
	}

	.preset:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
		box-shadow: inset 0 0 0 1px var(--ink-line);
	}

	.preset[aria-pressed='true'] {
		background: var(--surface-active);
		color: var(--accent-text);
		box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.45);
		font-weight: 500;
	}

	/* ---- The builder ---------------------------------------------------- */

	.builder {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.field {
		display: flex;
		min-width: 0;
	}

	.field.grow {
		flex: 1 1 140px;
		max-width: 260px;
	}

	.field select,
	.field input {
		min-height: var(--target);
		font: inherit;
		font-size: var(--text-row);
		color: var(--ink-value);
		background: var(--panel);
		border: 1px solid var(--ink-line-strong);
		border-radius: var(--r-control);
		padding: 4px 8px;
		min-width: 0;
		width: 100%;
	}

	.field select:focus-visible,
	.field input:focus-visible {
		outline: 1px solid var(--accent);
		outline-offset: 0;
	}

	.apply {
		min-height: var(--target);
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
		color: var(--down-text);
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

	/*
	 * Below 768 the field takes the island's width, and the presets are one
	 * line that scrolls sideways (`data-sideways`): seven 44px targets wrapped
	 * at 390 were four lines before the first result.
	 */
	@media (max-width: 767px) {
		.filters {
			padding: 0 12px 10px;
			gap: 8px;
		}

		.bar {
			padding: 4px 6px;
			gap: 4px 6px;
		}

		.presets {
			flex-wrap: nowrap;
			overflow-x: auto;
			scrollbar-width: none;
			margin: 0 -12px;
			padding: 0 12px;
		}

		.presets::-webkit-scrollbar {
			display: none;
		}
	}
</style>
