<script lang="ts">
	import SignalPill from '$lib/ui/SignalPill.svelte';
	import { formatCap, type ScreenerName } from '$lib/domain/screenerQuery';
	import { num, pct, direction } from '$lib/domain/format';
	import { watchlist } from '$lib/state/watchlist.svelte';

	interface Props {
		row: ScreenerName;
		selected: boolean;
		/** Only called for covered names. */
		onopen: (symbol: string) => void;
	}

	let { row, selected, onopen }: Props = $props();

	const inList = $derived(watchlist.has(row.sym));

	function open() {
		// Only names with full data are clickable — the terminal has nothing
		// to show for the rest.
		if (row.covered) onopen(row.sym);
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			open();
		}
	}

	function toggleWatch(event: MouseEvent) {
		event.stopPropagation();
		watchlist.toggle(row.sym);
	}
</script>

<!--
	The cells are a snippet so the interactive and non-interactive wrappers can
	share them. Toggling role/tabindex on one element with a ternary looks
	tidier but is a genuine a11y bug: a div carrying tabindex without an
	interactive role is focusable with nothing to activate.
-->
{#snippet cells()}
	<div class="ident">
		<span class="sym">{row.sym}</span>
		<span class="name">{row.name}</span>
	</div>

	<span class="sector">{row.sector}</span>
	<span class="n last">{num(row.px)}</span>
	<span class="n" data-dir={direction(row.pct)}>{pct(row.pct)}</span>
	<span class="n cap">{formatCap(row.cap)}</span>
	<span class="n dim">{row.pe.toFixed(1)}</span>
	<span class="n dim">{row.dy > 0 ? `${row.dy.toFixed(2)}%` : '—'}</span>
	<span class="n dim">{row.rsi}</span>
	<span class="n dim">{row.ivr}%</span>
	<span class="cons" data-rank={row.ci}>{row.cons}</span>

	<SignalPill verdict={row.verdict} />

	<button
		class="watch"
		class:on={inList}
		disabled={!row.covered}
		title={row.covered
			? inList
				? `Remove ${row.sym} from watchlist`
				: `Add ${row.sym} to watchlist`
			: 'No modelled data for this name yet'}
		aria-label={inList ? `Remove ${row.sym} from watchlist` : `Add ${row.sym} to watchlist`}
		onclick={toggleWatch}
	>
		{inList ? '✓' : '+'}
	</button>
{/snippet}

{#if row.covered}
	<div class="row clickable" class:selected role="button" tabindex="0" onclick={open} {onkeydown}>
		{@render cells()}
	</div>
{:else}
	<div class="row" class:selected>
		{@render cells()}
	</div>
{/if}

<style>
	.row {
		display: grid;
		grid-template-columns: 150px 118px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
		align-items: center;
		gap: 0 10px;
		height: 34px;
		padding: 0 16px;
		border-bottom: 1px solid var(--ink-rule-faint);
		border-left: 2px solid transparent;
	}

	.clickable {
		cursor: pointer;
	}

	.row:hover {
		background: rgb(var(--ink) / 0.05);
	}

	.row.selected {
		border-left-color: var(--accent);
		background: rgb(var(--accent-rgb) / 0.1);
	}

	.ident {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.sym {
		font-size: var(--text-ui);
		font-weight: 600;
		letter-spacing: -0.005em;
	}

	.name {
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.sector {
		font-size: 11px;
		color: var(--ink-tertiary);
	}

	.n {
		text-align: right;
		font-size: var(--text-row);
		color: var(--ink-secondary);
	}

	.last {
		font-size: 12px;
		color: var(--ink-body);
	}

	.cap {
		font-size: 12px;
		color: var(--ink-value);
	}

	[data-dir='up'] {
		color: var(--up);
		font-size: 12px;
	}

	[data-dir='down'] {
		color: var(--down);
		font-size: 12px;
	}

	.cons {
		font-size: var(--text-row);
	}

	/* Strong buy / Buy read as accent; Hold is plain ink; Reduce is a warning. */
	.cons[data-rank='0'],
	.cons[data-rank='1'] {
		color: var(--accent-text);
	}

	.cons[data-rank='2'] {
		color: rgb(var(--ink) / 0.75);
	}

	.cons[data-rank='3'] {
		color: var(--down);
	}

	.watch {
		font-size: 13px;
		text-align: center;
		color: var(--ink-caption-dim);
		transition: color var(--dur-hover) var(--ease);
	}

	.watch:hover:not(:disabled) {
		color: var(--accent);
	}

	.watch.on {
		color: var(--accent);
	}

	.watch:disabled {
		opacity: 0.35;
		cursor: default;
	}
</style>
