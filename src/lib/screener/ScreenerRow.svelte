<script lang="ts">
	import type { ScreenColumn } from '$lib/data/api';
	import {
		formatCap,
		formatMobileMetric,
		TODAY_WORD,
		type ScreenerName
	} from '$lib/domain/screenerQuery';
	import { direction, NONE, numOr, pctOr } from '$lib/domain/format';
	import { rsiTrack } from '$lib/domain/rsiTrack';
	import type { Tick } from '$lib/state/live.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import { signInNudge } from '$lib/state/signInNudge.svelte';

	interface Props {
		row: ScreenerName;
		/** The row's place in the whole result, for `aria-rowindex`; the head is 1. */
		index: number;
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
		/** Hidden mobile columns currently in play from active filters/sort (#458). */
		mobileColumns?: readonly ScreenColumn[];
		/** Whether this row is currently inspected in the desktop quick-preview drawer (#492). */
		selected?: boolean;
		/**
		 * Desktop-only in-place selection handler (#492). When supplied, an
		 * unmodified primary click previews the match without leaving `/screener`;
		 * double-click and modifier/middle clicks still navigate to `/terminal/[symbol]`.
		 */
		onselect?: (row: ScreenerName) => void;
		onopen: (symbol: string) => void;
	}

	let { row, index, tick, mobileColumns = [], selected = false, onselect, onopen }: Props = $props();

	const inList = $derived(watchlist.has(row.sym));
	// The + adds to the list on show in the rail (#317), and says which.
	const listName = $derived(
		watchlist.active.name === 'Watchlist' ? 'the watchlist' : watchlist.active.name
	);
	const track = $derived(rsiTrack(row.rsi));
	const mobileMetrics = $derived(mobileColumns.map((col) => formatMobileMetric(row, col)));

	/*
	 * Every row opens or previews. The symbol is the row's real `<a href="/terminal/...">`
	 * link so middle-click and Cmd/Ctrl/Shift-click keep native new-tab semantics
	 * and keyboard users have one focusable entry per row. On desktop (`>= 1280px`),
	 * primary unmodified clicks select the row in the quick-preview drawer without
	 * leaving `/screener`; double-clicking navigates straight to `/terminal/[symbol]`.
	 */
	function follow(event: MouseEvent) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
		event.preventDefault();
		if (onselect) onselect(row);
		else onopen(row.sym);
	}

	function rowClick(event: MouseEvent) {
		if ((event.target as Element).closest('a, button')) return;
		if (onselect) onselect(row);
		else onopen(row.sym);
	}

	function rowDblClick(event: MouseEvent) {
		if ((event.target as Element).closest('button')) return;
		onopen(row.sym);
	}

	function toggleWatch(event: MouseEvent) {
		event.stopPropagation();
		const adding = !watchlist.has(row.sym);
		watchlist.toggle(row.sym);
		// The tip belongs to the visit's first add; it goes on the next click
		// anywhere (this one's own bubble is stopped above) or after a few seconds.
		if (adding && signInNudge.noteAdd()) {
			tip = true;
			clearTimeout(tipTimer);
			tipTimer = setTimeout(() => (tip = false), TIP_MS);
		}
	}

	const TIP_MS = 4000;
	let tip = $state(false);
	let tipTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(tipTimer));
</script>

<svelte:window onclick={() => (tip = false)} />

<!--
	The keyboard reaches the row through its symbol link, so the row's own
	click is a pointer convenience over the same action, not a second control.
-->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
<div
	class="row clickable"
	class:selected
	class:has-mobile-metrics={mobileMetrics.length > 0}
	data-selected={selected || undefined}
	role="row"
	aria-rowindex={index}
	onclick={rowClick}
	ondblclick={rowDblClick}
>
	<div class="ident" role="cell">
		<a
			class="open"
			href="/terminal/{row.sym}"
			aria-current={selected ? 'true' : undefined}
			onclick={follow}
		>
			<span class="sym">{row.sym}</span>
			<span class="name">{row.name}</span>
			{#if mobileMetrics.length}
				<span class="mobile-metrics">
					{#each mobileMetrics as m (m.column)}
						<span class="mobile-metric">
							<span class="mobile-metric-label">{m.label}</span>
							<span
								class="mobile-metric-val"
								class:num={m.numeric}
								data-absent={m.absent || undefined}
								data-dir={m.dir}
							>{m.value}</span>
						</span>
					{/each}
				</span>
			{/if}
		</a>
	</div>

	<span class="sector" role="cell">{row.sector}</span>
	{#key tick?.seq}
		<span class="n last tick-flash" role="cell" data-tick={tick?.dir}>{numOr(row.px)}</span>
	{/key}
	<span class="n" role="cell" data-dir={row.pct === undefined ? undefined : direction(row.pct)}>{pctOr(row.pct)}</span>
	<span class="n" role="cell">{formatCap(row.cap)}</span>
	<!-- These four are the column warmer's, read for listings over $2B only.
	     A dash is "not read" below that, or "this listing has none" above it. -->
	<span class="n" role="cell" data-absent={row.pe === undefined || undefined}>{numOr(row.pe, 1)}</span>
	<span class="n" role="cell" data-absent={row.dy === undefined || undefined}
		>{row.dy === undefined ? NONE : `${row.dy.toFixed(2)}%`}</span
	>
	<span class="n rsi" role="cell" data-absent={track ? undefined : true}>
		{#if track && row.rsi !== undefined}
			<span
				class="track"
				aria-hidden="true"
				style:--band-from="{track.band.from * 100}%"
				style:--band-width="{track.band.width * 100}%"
				style:--at="{track.at * 100}%"
			>
				<span class="band"></span>
				<span class="marker"></span>
			</span>
			<span>{row.rsi.toFixed(0)}</span>
		{:else}
			{NONE}
		{/if}
	</span>
	<span class="cons" role="cell" data-absent={row.cons ? undefined : true}>{row.cons ?? NONE}</span>

	<!-- Today: the day's move as an arrow and a word (#417). Not Signal Read's
	     mark or words — an arrow in the gain or loss ink, a level dash for
	     Mixed, a dash alone where there is no move. Decorative; the word says it. -->
	<span class="today" role="cell" data-today={row.today} data-absent={row.today ? undefined : true}>
		{#if row.today}
			<svg class="move" viewBox="0 0 10 10" aria-hidden="true">
				{#if row.today === 'UP'}
					<path d="M5 1.5 8.5 6h-2.25v2.5h-2.5V6H1.5z" />
				{:else if row.today === 'DOWN'}
					<path d="M5 8.5 1.5 4h2.25V1.5h2.5V4H8.5z" />
				{:else}
					<rect x="1.5" y="4.25" width="7" height="1.5" rx="0.75" />
				{/if}
			</svg>
			<span>{TODAY_WORD[row.today]}</span>
		{:else}
			{NONE}
		{/if}
	</span>

	<span class="watch-cell" role="cell">
		<button
			class="watch target"
			class:on={inList}
			title={inList ? `Remove ${row.sym} from ${listName}` : `Add ${row.sym} to ${listName}`}
			aria-label={inList ? `Remove ${row.sym} from ${listName}` : `Add ${row.sym} to ${listName}`}
			aria-pressed={inList}
			onclick={toggleWatch}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true">
				<path d={inList ? 'M3.5 8.5 6.5 11.5 12.5 4.5' : 'M8 3.5v9M3.5 8h9'} />
			</svg>
		</button>
		{#if tip}
			<span class="tip" role="note">
				<a href="/signin">Sign in</a> to save to your watchlist.
			</span>
		{/if}
	</span>
</div>

<style>
	.row {
		display: grid;
		grid-template-columns: minmax(140px, 1.35fr) minmax(100px, 1fr) 80px 72px 72px 58px 62px 72px 96px 84px 36px;
		align-items: center;
		gap: 0 10px;
		/* 44px (#208); a row is a target, and below 1024 the touch floor (#189). */
		height: max(44px, var(--target));
		padding: 0 16px 0 18px;
		border-bottom: 1px solid var(--ink-line-faint);
		font-size: var(--text-ui);
		transition: background var(--dur-hover) var(--ease);
	}

	.clickable {
		cursor: pointer;
	}

	.row:hover:not(.selected) {
		background: var(--surface-hover);
	}

	.row.selected {
		background: var(--accent-selected);
		box-shadow: inset 2px 0 0 var(--accent);
	}

	.ident {
		min-width: 0;
		align-self: stretch;
	}

	/* The link fills its cell, so the symbol's press is the cell's height. */
	.open {
		display: flex;
		flex-direction: column;
		justify-content: center;
		height: 100%;
		min-width: 0;
		color: var(--ink-body);
		text-decoration: none;
	}

	.open:focus-visible {
		outline: 1px solid var(--accent);
		outline-offset: -1px;
	}

	.sym {
		font-size: var(--text-lead);
		font-weight: 600;
		line-height: 1.2;
		letter-spacing: -0.005em;
	}

	.name {
		font-size: var(--text-small);
		line-height: 1.3;
		color: var(--ink-label);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.sector {
		min-width: 0;
		color: var(--ink-secondary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* Every figure at 13px in the figures' face (#208). */
	.n {
		font-family: var(--font-num);
		font-size: var(--text-figure);
		text-align: right;
		color: var(--ink-body);
		white-space: nowrap;
	}

	[data-absent] {
		color: var(--ink-label);
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}

	/* The RSI track (#208): 0 to 100, the 30–70 band shaded, a marker at the
	   value; the geometry is `domain/rsiTrack.ts`. */
	.rsi {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
	}

	.track {
		position: relative;
		flex: none;
		width: 34px;
		height: 4px;
		border-radius: var(--r-round);
		background: var(--ink-line);
	}

	.band {
		position: absolute;
		top: 0;
		bottom: 0;
		left: var(--band-from);
		width: var(--band-width);
		background: var(--ink-line);
	}

	.marker {
		position: absolute;
		top: -2px;
		left: var(--at);
		width: 3px;
		height: 8px;
		margin-left: -1.5px;
		border-radius: var(--r-round);
		background: var(--ink-body);
	}

	/* A plain ink word (#208); the accent clean-up is #188's. Left gutter keeps
	   this left-aligned column clear of the right-aligned figure beside it (#449). */
	.cons {
		min-width: 0;
		padding-left: 16px;
		color: var(--ink-body);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.cons[data-absent] {
		color: var(--ink-label);
	}

	.today {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		color: var(--ink-secondary);
		white-space: nowrap;
	}

	.today[data-absent] {
		color: var(--ink-label);
	}

	.today[data-today='UP'] {
		color: var(--up-text);
	}

	.today[data-today='DOWN'] {
		color: var(--down-text);
	}

	.move {
		flex: none;
		width: 10px;
		height: 10px;
		fill: currentColor;
	}

	.today[data-today='MIXED'] .move {
		fill: var(--ink-label);
	}

	.watch-cell {
		position: relative;
		display: flex;
		justify-content: center;
	}

	/* Beside the pressed button, inside its own row's height: it never covers
	   another row. Glass, because it floats over this row's figures. */
	.tip {
		position: absolute;
		right: calc(100% + 4px);
		top: 50%;
		transform: translateY(-50%);
		z-index: 2;
		padding: 6px 10px;
		white-space: nowrap;
		font-size: var(--text-small);
		color: var(--ink-body);
		background: var(--glass);
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
		border-radius: var(--r-control);
		box-shadow: var(--glass-shadow);
	}

	.tip a {
		color: var(--accent-text);
	}

	/* 32px (#208): an accent tick on the watchlist, a plus off it. `.target`
	   takes the press out to 44 into the gaps either side on touch (#189). */
	.watch {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: var(--r-control);
		color: var(--ink-label);
		transition:
			color var(--dur-hover) var(--ease),
			background var(--dur-hover) var(--ease);
	}

	.watch svg {
		width: 16px;
		height: 16px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.watch:hover {
		color: var(--accent-text);
		background: var(--ink-hover);
	}

	.watch.on {
		color: var(--accent);
	}

	/* The wide-desk name column when the table itself has room; see `ScreenerTable`. */
	@media (min-width: 1600px) {
		@container screener-table (min-width: 1120px) {
			.row {
				grid-template-columns: minmax(180px, 1.35fr) minmax(124px, 1fr) 80px 72px 72px 58px 62px 72px 96px 84px 36px;
			}
		}
	}

	/* Container-responsive column drops (`ScreenerTable` holds the identical
	 * templates and hides the identical header cells) so the table adapts both
	 * to narrow viewports and to toggling the 320px Quick-Preview Drawer (#492). */
	@container screener-table (max-width: 1079px) {
		.row {
			grid-template-columns: minmax(140px, 1fr) 80px 72px 72px 58px 62px 72px 96px 84px 36px;
		}

		.row > :nth-child(2) {
			display: none;
		}
	}

	@container screener-table (max-width: 909px) {
		.row {
			grid-template-columns: minmax(0, 1fr) 80px 72px 72px 58px 96px 84px 36px;
		}

		.row > :nth-child(2),
		.row > :nth-child(n + 7):nth-child(-n + 8) {
			display: none;
		}
	}

	@container screener-table (max-width: 759px) {
		.row {
			grid-template-columns: minmax(0, 1fr) 76px 70px 68px 54px 76px 36px;
		}

		.row > :nth-child(2),
		.row > :nth-child(n + 7):nth-child(-n + 9) {
			display: none;
		}
	}

	/*
	 * The phone's four columns. `ScreenerTable`'s header carries the identical
	 * template and hides the identical cells — the two live apart because the
	 * header is one row of buttons and this is the row component, and Svelte
	 * scopes styles per file, so the shared template is duplicated rather than
	 * abstracted. Change one, change the other. Every cell is this file's own
	 * element now, the Today cell's arrow included, so no `:global()`.
	 */
	.mobile-metrics {
		display: none;
	}

	@media (max-width: 767px) {
		.row {
			grid-template-columns: minmax(0, 1fr) 76px 70px 36px;
			gap: 0 8px;
			padding: 0 12px;
			height: 46px;
		}

		.row.has-mobile-metrics {
			height: auto;
			min-height: 60px;
			padding-top: 6px;
			padding-bottom: 6px;
		}

		.mobile-metrics {
			display: flex;
			flex-wrap: wrap;
			align-items: baseline;
			gap: 2px 10px;
			margin-top: 2px;
			font-size: var(--text-caption);
			line-height: 1.25;
			min-width: 0;
		}

		.mobile-metric {
			display: inline-flex;
			align-items: baseline;
			gap: 4px;
			min-width: 0;
			max-width: 100%;
		}

		.mobile-metric-label {
			color: var(--ink-label);
			white-space: nowrap;
		}

		.mobile-metric-val {
			color: var(--ink-value);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}

		.mobile-metric-val.num {
			font-family: var(--font-num);
		}

		.mobile-metric-val[data-absent] {
			color: var(--ink-label);
		}

		.mobile-metric-val[data-dir='up'] {
			color: var(--up-text);
		}

		.mobile-metric-val[data-dir='down'] {
			color: var(--down-text);
		}

		.row > :nth-child(2),
		.row > :nth-child(n + 5):nth-child(-n + 10) {
			display: none;
		}
	}
</style>
