<script lang="ts">
	import SignalPill from '$lib/ui/SignalPill.svelte';
	import { formatCap, type ScreenerName } from '$lib/domain/screenerQuery';
	import { direction, NONE, numOr, pctOr } from '$lib/domain/format';
	import type { Tick } from '$lib/state/live.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';

	interface Props {
		row: ScreenerName;
		selected: boolean;
		/**
		 * This name's last price change, from `live.tick()`.
		 *
		 * The same value the rail and the quote header are handed. A watchlisted
		 * name is on screen in two places at once here — this table and the rail
		 * beside it — and reading one computation is what stops the two flashing
		 * out of step. Absent for the great majority of rows, because the feed
		 * only polls what the app is actually following.
		 */
		tick?: Tick;
		onopen: (symbol: string) => void;
	}

	let { row, selected, tick, onopen }: Props = $props();

	const inList = $derived(watchlist.has(row.sym));

	/*
	 * Every row opens now.
	 *
	 * This used to be gated on `row.covered` — whether the symbol appeared in the
	 * thirteen-name fixture — so most rows were inert and the watch button was
	 * disabled with the tooltip "No modelled data for this name yet". There is no
	 * modelled data any more, and no fixture to be outside of.
	 */
	function open() {
		onopen(row.sym);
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
	{#key tick?.seq}
		<span class="n last tick-flash" data-tick={tick?.dir}>{numOr(row.px)}</span>
	{/key}
	<span class="n" data-dir={row.pct === undefined ? undefined : direction(row.pct)}>{pctOr(row.pct)}</span>
	<span class="n cap">{formatCap(row.cap)}</span>
	<!-- These five are the column warmer's, read for listings over $2B only.
	     A dash is "not read" below that, or "this listing has none" above it. -->
	<span class="n dim">{numOr(row.pe, 1)}</span>
	<span class="n dim">{row.dy ? `${row.dy.toFixed(2)}%` : NONE}</span>
	<span class="n dim">{row.rsi === undefined ? NONE : row.rsi.toFixed(0)}</span>
	<span class="n dim">{row.ivr === undefined ? NONE : `${row.ivr.toFixed(0)}%`}</span>
	<span class="cons" data-rank={row.ci}>{row.cons ?? NONE}</span>

	<SignalPill verdict={row.verdict ?? 'ABSENT'} />

	<button
		class="watch target"
		class:on={inList}
		title={inList ? `Remove ${row.sym} from watchlist` : `Add ${row.sym} to watchlist`}
		aria-label={inList ? `Remove ${row.sym} from watchlist` : `Add ${row.sym} to watchlist`}
		onclick={toggleWatch}
	>
		{inList ? '✓' : '+'}
	</button>
{/snippet}

<div class="row clickable" class:selected role="button" tabindex="0" onclick={open} {onkeydown}>
	{@render cells()}
</div>

<style>
	.row {
		display: grid;
		grid-template-columns: 150px 118px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
		align-items: center;
		gap: 0 10px;
		/* A row is a target: 34px on a desk, the touch floor below 1024 (#189). */
		height: max(34px, var(--target));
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
		font-size: var(--text-small);
		color: var(--ink-tertiary);
	}

	.n {
		font-family: var(--font-num);
		text-align: right;
		font-size: var(--text-row);
		color: var(--ink-secondary);
	}

	.last {
		font-size: var(--text-figure);
		color: var(--ink-body);
	}

	.cap {
		font-size: var(--text-figure);
		color: var(--ink-value);
	}

	[data-dir='up'] {
		color: var(--up-text);
		font-size: var(--text-figure);
	}

	[data-dir='down'] {
		color: var(--down-text);
		font-size: var(--text-figure);
	}

	.cons {
		font-size: var(--text-row);
	}

	/* Strong buy / Buy are full ink, Hold steps back, Reduce is a warning. The
	 * accent is for what can be pressed, never for a consensus. */
	.cons[data-rank='0'],
	.cons[data-rank='1'] {
		color: var(--ink-body);
	}

	.cons[data-rank='2'] {
		color: rgb(var(--ink) / 0.75);
	}

	.cons[data-rank='3'] {
		color: var(--down-text);
	}

	/* The column's 30px, the row's height, and `.target` takes the press out
	   to 44 into the gaps either side on touch (#189). It was 30×20. */
	.watch {
		align-self: stretch;
		font-size: var(--text-lead);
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

	/* The wide-desk name column; see `ScreenerTable`. */
	@media (min-width: 1600px) {
		.row {
			grid-template-columns: 180px 124px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
		}
	}

	/* Below 1100, eleven columns, and from 768 to 1023 eight. `ScreenerTable`'s
	 * header carries the identical templates and hides the identical cells, and
	 * says why these go. */
	@media (max-width: 1099px) {
		.row {
			grid-template-columns: 150px 84px 74px 84px 62px 68px 56px 62px 92px 86px 30px;
		}

		.row > :global(:nth-child(2)) {
			display: none;
		}
	}

	@media (max-width: 1023px) {
		.row {
			grid-template-columns: minmax(0, 1fr) 84px 74px 84px 62px 92px 86px 30px;
		}

		.row > :global(:nth-child(2)),
		.row > :global(:nth-child(n + 7):nth-child(-n + 9)) {
			display: none;
		}
	}

	/*
	 * The phone's four columns. `ScreenerTable`'s header carries the identical
	 * template and hides the identical cells — the two live apart because the
	 * header is one row of buttons and this is the row component, and Svelte
	 * scopes styles per file, so the shared template is duplicated rather than
	 * abstracted. Change one, change the other.
	 *
	 * `:global()` because the eleventh child is `SignalPill`'s root, which
	 * belongs to that component's scope and would not match a bare selector
	 * here. The row's own cells would match either way; the selector is written
	 * once for all of them rather than split into two rules that mean the same
	 * thing.
	 */
	@media (max-width: 767px) {
		.row {
			grid-template-columns: minmax(0, 1fr) 76px 66px 30px;
			gap: 0 8px;
			padding: 0 12px;
			height: 46px;
		}

		.row > :global(:nth-child(2)),
		.row > :global(:nth-child(n + 5):nth-child(-n + 11)) {
			display: none;
		}
	}
</style>
