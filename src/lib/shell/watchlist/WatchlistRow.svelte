<script lang="ts">
	import Note from 'phosphor-svelte/lib/Note';
	import X from 'phosphor-svelte/lib/X';
	import type { SymbolView } from '$lib/data/view';
	import type { MeterRead } from '$lib/domain/signalRead';
	import { direction, NONE, numOr, pctOr, slowPriceTime } from '$lib/domain/format';
	import { priceStamp } from '$lib/domain/priceStamp';
	import type { Tick } from '$lib/state/live.svelte';
	import { notes } from '$lib/state/notes.svelte';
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

	/* A decorative mark: the name says it, the icon only draws it. Absent counts draw nothing. */
	const hasNotes = $derived((notes.count(quote.symbol) ?? 0) > 0);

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
	     a sibling positioned over the reserved column, because nesting a button
	     inside a button is invalid HTML. -->
	<button class="hit" {title} aria-current={selected ? 'true' : undefined} onclick={() => onselect(quote.symbol)}>
		<span class="ident">
			<span class="name">
				<span class="symbol">{quote.symbol}</span>
				{#if hasNotes}<Note class="notes" size={11} aria-hidden="true" /><span class="sr">, has notes</span>{/if}
				{#if pricedTime}<span class="priced">{pricedTime}</span>{/if}
			</span>
			<RowMeter
				symbol={quote.symbol}
				read={signals}
				pending={signalsPending}
				reading={signalsReading}
				failure={signalsFailure}
			/>
		</span>

		<span class="figures">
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
		</span>

		<span class="reserve" aria-hidden="true"></span>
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
	/*
	 * 50px (#204, the board's row): the symbol at 14px semibold over the mini
	 * meter, the price over the move against the right edge, so a six-figure
	 * price (BRK.A) and a five-digit move ("−10.71%") each have the row's
	 * width rather than a 62px and a 52px column. Rows are pills inside the
	 * island, not ruled lines. The open name takes the accent tint, and only
	 * the tint (#446 A2): it is the selection, one of the two things on a
	 * screen in the accent, and a tint across the whole pill reads at a
	 * glance where a 2px bar bent round its rounded corner is a sliver.
	 * Hover is the ink surface step, so the accent means "open" alone.
	 */
	.row {
		position: relative;
		border-radius: var(--r-field);
		transition: background var(--dur-hover) var(--ease);
	}

	.row:hover {
		background: var(--surface-hover);
	}

	.row.selected {
		background: var(--accent-selected);
	}

	.hit {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		height: 50px;
		padding: 0 10px;
		text-align: left;
		border-radius: inherit;
	}

	.ident {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.name {
		display: flex;
		align-items: baseline;
		gap: 6px;
		min-width: 0;
		line-height: 1;
	}

	.symbol {
		font-size: var(--text-control);
		font-weight: 600;
		letter-spacing: 0.01em;
	}

	.name :global(.notes) {
		flex: none;
		align-self: center;
		color: var(--ink-mark);
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	.priced {
		font-family: var(--font-num);
		font-size: var(--text-micro);
		color: var(--ink-label);
		white-space: nowrap;
	}

	.figures {
		flex: none;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 6px;
		font-family: var(--font-num);
		line-height: 1;
		white-space: nowrap;
	}

	.last {
		font-size: var(--text-figure);
	}

	.pct {
		font-size: var(--text-small);
	}

	.loading {
		display: flex;
		align-items: center;
	}

	[data-dir='up'] {
		color: var(--up-text);
	}

	[data-dir='down'] {
		color: var(--down-text);
	}

	/* The remove control's column, so the figures never sit under it. */
	.reserve {
		flex: none;
		width: 14px;
	}

	/*
	 * Remove: an 11px glyph with the `.target` area round it (#189), 24px on a
	 * desk, centred on the reserved column.
	 */
	.remove {
		position: absolute;
		top: 50%;
		right: 10px;
		width: 14px;
		height: 16px;
		margin-top: -8px;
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
	 * is a box of its own at the row's right edge, centred on the row's 50px,
	 * rather than an area round the glyph, which would hang past the island
	 * and over the figures. The reserved column widens to match: with the
	 * row's 10px of padding and the 8px gap, 26px keeps the figures clear.
	 */
	@media (max-width: 1023px) {
		.remove {
			right: 0;
			width: var(--target);
			height: var(--target);
			margin-top: calc(var(--target) / -2);
		}

		.reserve {
			width: calc(var(--target) - 18px);
		}
	}
</style>
