<script lang="ts">
	import X from 'phosphor-svelte/lib/X';
	import type { SymbolView } from '$lib/data/view';
	import type { MeterRead } from '$lib/domain/signalRead';
	import { direction, NONE, numOr, pctOr, slowPriceTime } from '$lib/domain/format';
	import { priceStamp } from '$lib/domain/priceStamp';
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
		 * replaced by eight live quotes. The symbol is known from the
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
		/** This row's read is the one on the wire — see `signalReads.reading`. */
		signalsReading?: boolean;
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
		signalsReading = false,
		signalsFailure,
		onselect,
		onremove
	}: Props = $props();

	const dir = $derived(quote.pct === undefined ? undefined : direction(quote.pct));

	/**
	 * A slow-tier name's price time, "10:35" on the reader's own clock. The
	 * price store reprices it every five minutes rather than every twenty
	 * seconds, and a watchlist name is not promoted (owner, November 2026), so
	 * the row says how old its price is. A fast row shows nothing new. The
	 * title says it in full — the zone and the server's own cadence — with the
	 * terminal header's words (`domain/priceStamp.ts`).
	 */
	const pricedTime = $derived(pending ? undefined : slowPriceTime(quote.tier, quote.pricedAt));
	/**
	 * The row draws the ticker alone (owner, November 2026); the company's name
	 * stays reachable as the hover title, with the price's age when it has one.
	 */
	const title = $derived.by(() => {
		const who = quote.name ? `${quote.symbol} · ${quote.name}` : quote.symbol;
		if (!pricedTime) return who;
		const stamp = priceStamp({
			at: quote.pricedAt,
			now: Date.now(),
			basis: quote.basis,
			closeDate: quote.closeDate,
			refreshMs: quote.refreshMs
		});
		return stamp ? `${who} · ${stamp.text}` : who;
	});
</script>

<div class="row" class:selected>
	<!-- The row is one button so it's keyboard-reachable; the remove control is
	     a sibling positioned over the reserved 14px column, because nesting a
	     button inside a button is invalid HTML. -->
	<button class="hit" {title} onclick={() => onselect(quote.symbol)}>
		<span class="grid">
			<span class="ident">
				<span class="symbol">{quote.symbol}</span>
				{#if pricedTime}<span class="priced">{pricedTime}</span>{/if}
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

		<RowMeter
			symbol={quote.symbol}
			read={signals}
			pending={signalsPending}
			reading={signalsReading}
			failure={signalsFailure}
		/>
	</button>

	<button
		class="remove target"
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
		align-items: baseline;
		gap: 6px;
		min-width: 0;
	}

	.symbol {
		font-size: var(--text-ui);
		font-weight: 600;
		letter-spacing: 0.01em;
	}

	.priced {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		color: var(--ink-caption);
		white-space: nowrap;
	}

	.last {
		font-family: var(--font-num);
		font-size: var(--text-figure);
		text-align: right;
	}

	.pct {
		font-family: var(--font-num);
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
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}

	/* The row's own height, so the hit area below 1024 is the row's and no
	   more: a 44px area hung off a shorter row would reach into the next. */
	.hit {
		min-height: var(--target);
	}

	/*
	 * Remove: an 11px glyph with the `.target` area round it (#189), 24px on a
	 * desk. It used to be 11×16 and always drawn, at 30%, on every row.
	 */
	.remove {
		position: absolute;
		top: 6px;
		height: 16px;
		right: 10px;
		display: grid;
		place-items: center;
		opacity: 0.3;
		transition: opacity var(--dur-hover) var(--ease);
	}

	.remove:hover,
	.remove:focus-visible {
		opacity: 1;
	}

	/*
	 * With a mouse it is out of sight until the row is pointed at, or holds
	 * the keyboard's focus — Tab from the row lands on it, drawn at full ink
	 * with the focus ring. Eight faint crosses down the rail were eight
	 * invitations to lose a name; the row's hover is when one is wanted.
	 */
	@media (hover: hover) and (pointer: fine) {
		.remove {
			opacity: 0;
		}

		.row:hover .remove,
		.row:focus-within .remove {
			opacity: 0.3;
		}

		.row:hover .remove:hover,
		.row .remove:focus-visible {
			opacity: 1;
		}
	}

	/*
	 * Touch: there is no hover to reveal it, so it stays drawn, and its 44px
	 * is a box of its own at the row's right edge rather than an area round
	 * the glyph, which would hang past the scroller's edge and over the
	 * change column. The reserved column widens to match (`WatchlistRail`'s
	 * column heads carry the same template).
	 */
	@media (max-width: 1023px) {
		.remove {
			top: 0;
			right: 0;
			width: var(--target);
			height: var(--target);
		}

		.grid {
			grid-template-columns: 1fr 62px 52px 28px;
		}
	}

	/* The rail is one width from 1280 up (#193), so nothing here narrows: it
	   dropped the price's time from 1280 to 1599, when the rail was 184px. */
</style>
