<script lang="ts">
	import X from 'phosphor-svelte/lib/X';
	import type { SymbolView } from '$lib/data/view';
	import type { MeterRead } from '$lib/domain/signalRead';
	import { direction, NONE, numOr, pctOr } from '$lib/domain/format';
	import { rangeMarker } from '$lib/domain/quote';
	import type { Tick } from '$lib/state/live.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import RowMeter from './RowMeter.svelte';

	interface Props {
		quote: SymbolView;
		selected: boolean;
		/**
		 * No snapshot has come back for this row yet.
		 *
		 * A cold rail is the app's first impression, and it used to make the worst
		 * possible one: eight rows of `— —`, which in this app means "we asked and
		 * there is no price", held for as long as the first wave took and then
		 * replaced by eight live quotes. The symbol and the name are known from the
		 * list itself and stay put; only the two figures the feed owes are
		 * withheld.
		 */
		pending?: boolean;
		/**
		 * This row's last price change, from `live.tick()` — the same value the
		 * quote header is handed, so the rail and the terminal cannot flash a
		 * name differently from each other.
		 */
		tick?: Tick;
		/** The name's read as a meter — see `signalReads.get`. */
		signals?: MeterRead;
		signalsPending?: boolean;
		/** Why the read did not answer, in the route's words. */
		signalsFailure?: string;
		/** Callback props replace createEventDispatcher in Svelte 5. */
		onselect: (symbol: string) => void;
		onremove: (symbol: string) => void;
	}

	let {
		quote,
		selected,
		pending = false,
		tick,
		signals,
		signalsPending = false,
		signalsFailure,
		onselect,
		onremove
	}: Props = $props();

	const dir = $derived(quote.pct === undefined ? undefined : direction(quote.pct));
	/*
	 * Where today's price sits in the 52-week range, for the marker dot.
	 *
	 * Absent until the company record lands, because the range comes from there
	 * while the price comes from the snapshot. The marker is hidden rather than
	 * parked at one end: a dot at 0% is a claim that the stock is at its low.
	 */
	const dayPos = $derived(rangeMarker(quote));
</script>

<div class="row" class:selected>
	<!-- The row is one button so it's keyboard-reachable; the remove control is
	     a sibling positioned over the reserved 14px column, because nesting a
	     button inside a button is invalid HTML. -->
	<button class="hit" onclick={() => onselect(quote.symbol)}>
		<span class="grid">
			<span class="ident">
				<span class="symbol">{quote.symbol}</span>
				<span class="name">{quote.name ?? ''}</span>
			</span>
			{#if pending}
				<span class="last loading"><Skeleton width="42px" height="9px" /></span>
				<span class="pct loading"><Skeleton width="34px" height="9px" /></span>
			{:else}
				<!-- Rebuilt on each tick so the flash replays; the digits are
				     untouched, which is the design's first rule for this. -->
				{#key tick?.seq}
					<span class="last tick-flash" data-tick={tick?.dir}>{numOr(quote.px)}</span>
				{/key}
				<span class="pct" data-dir={dir}>{pctOr(quote.pct)}</span>
			{/if}
			<span></span>
		</span>

		<span class="track">
			{#if dayPos !== undefined}
				<span class="marker" data-dir={dir} style:left="{dayPos}%"></span>
			{/if}
		</span>

		<RowMeter
			symbol={quote.symbol}
			read={signals}
			pending={signalsPending}
			failure={signalsFailure}
		/>
	</button>

	<button
		class="remove"
		aria-label="Remove {quote.symbol} from watchlist"
		onclick={() => onremove(quote.symbol)}
	>
		<X size={11} />
	</button>
</div>

<style>
	.row {
		position: relative;
		border-bottom: 1px solid var(--ink-rule-faint);
		border-left: 2px solid transparent;
		transition: background var(--dur-hover) var(--ease);
	}

	.row:hover {
		background: var(--accent-hover);
	}

	.row.selected {
		border-left-color: var(--accent);
		background: var(--accent-selected);
	}

	.hit {
		display: block;
		width: 100%;
		padding: 6px 10px;
		text-align: left;
	}

	.grid {
		display: grid;
		grid-template-columns: 1fr 62px 52px 14px;
		gap: 0 6px;
		align-items: center;
	}

	.ident {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.symbol {
		font-size: var(--text-ui);
		font-weight: 600;
		letter-spacing: 0.01em;
	}

	.name {
		font-size: var(--text-micro);
		color: var(--ink-caption-dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.last {
		font-size: var(--text-figure);
		text-align: right;
	}

	.pct {
		font-size: var(--text-row);
		text-align: right;
	}

	/* `text-align` does nothing to a block child, so the placeholders are pushed
	   to the right edge the digits they stand in for would have sat against. */
	.last.loading,
	.pct.loading {
		display: flex;
		justify-content: flex-end;
		align-items: center;
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	.track {
		display: block;
		position: relative;
		margin-top: 5px;
		height: 3px;
		border-radius: 2px;
		background: rgb(var(--ink) / 0.13);
	}

	.marker {
		position: absolute;
		display: block;
		top: -1px;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		transform: translateX(-50%);
	}

	.marker[data-dir='up'] {
		background: var(--up);
	}

	.marker[data-dir='down'] {
		background: var(--down);
	}

	.remove {
		position: absolute;
		/* The row grid centres every column against the tallest cell — the
		 * two-line ident block — so the × has to match that centre, not the
		 * top of the row. */
		top: 6px;
		height: 28px;
		right: 10px;
		display: grid;
		place-items: center;
		opacity: 0.3;
		transition: opacity var(--dur-hover) var(--ease);
	}

	.remove:hover {
		opacity: 1;
	}

	/* 1280–1599: the rail narrows, so the company name goes and the row
	   collapses to a single line. The remove control re-centres with it. */
	@media (max-width: 1599px) and (min-width: 1280px) {
		.name {
			display: none;
		}

		.grid {
			grid-template-columns: 1fr 52px 46px 14px;
		}

		.remove {
			height: 16px;
		}
	}
</style>
