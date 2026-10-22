<script lang="ts">
	import type { QuoteView } from '$lib/domain/quote';
	import type { SymbolView } from '$lib/data/view';
	import type { Tick } from '$lib/state/live.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	interface Props {
		symbol: string;
		view: SymbolView | undefined;
		quote: QuoteView;
		/**
		 * The company record has not settled.
		 *
		 * Separate from the view's own `pending`, because the strip is fed by two
		 * requests that land at different times: the snapshot brings the session
		 * range, the company record brings market cap, the 52-week range and the
		 * earnings date. Each cell says which it wants (`StripCell.from`) so a
		 * settled half is never held back by an unsettled one.
		 */
		companyPending?: boolean;
		/**
		 * The symbol's last price change, from `live.tick()`.
		 *
		 * A prop rather than a store read, for the same reason the numbers are
		 * formatted upstream: this header has no opinion about where its data
		 * comes from. It is also the only way the header and the rail cannot
		 * flash differently — both are handed the one computation rather than
		 * each making their own.
		 */
		tick?: Tick;
	}

	// Formatted upstream by the page rather than derived here, so the header has
	// no opinion about where its numbers come from and stays testable as markup.
	let { view, quote: q, companyPending = false, tick }: Props = $props();

	/*
	 * The after-hours line only exists when there is an after-hours print.
	 *
	 * It used to render unconditionally, showing `signed(change * 0.12)` — twelve
	 * percent of the day's move. That was not a price anything traded at; it was a
	 * constant times another number, displayed in the position where a reader
	 * expects a real last sale. Mid-session, and for any name that did not trade
	 * outside hours, the correct thing to draw is nothing.
	 */
	const after = $derived(q.afterHours);

	/*
	 * This flag was computed here and never referenced — the header printed a
	 * dash for a price that had not arrived, which reads as "this symbol has no
	 * last sale" rather than "wait a moment". Wired to the skeletons below now.
	 */
	const pending = $derived(q.pricePending);

	const cellPending = (from: 'snapshot' | 'company'): boolean =>
		from === 'company' ? companyPending : pending;
</script>

<header class="quote">
	<div class="ident">
		<div class="line">
			<!-- No symbol is the terminal waiting to learn which one to open. The
			     sector would otherwise print a dash there, for a name nobody has
			     asked about. -->
			{#if q.symbol}
				<span class="symbol">{q.symbol}</span>
				<span class="name">{q.name}</span>
				<span class="sector">{q.sector}</span>
			{:else}
				<Skeleton width="96px" height="var(--text-symbol)" radius="3px" />
			{/if}
		</div>

		<div class="price-line">
			{#if pending}
				<Skeleton width="128px" height="30px" radius="3px" />
				<Skeleton width="104px" height="13px" />
			{:else}
				<!-- Keyed on the tick's sequence so the flash replays on every
				     change, including two the same way running. See `.tick-flash`
				     in `global.css` for why the animation, and not a timer, owns
				     how long it lasts. -->
				{#key tick?.seq}
					<span class="last tick-flash" data-tick={tick?.dir}>{q.last}</span>
				{/key}
				<span class="change" data-dir={q.dir}>{q.change} ({q.changePct})</span>
			{/if}
			{#if after}
				<span class="after-hours" data-dir={after.dir}>
					{after.session === 'pre' ? 'Pre-market' : 'After hours'}
					{after.last} ({after.changePct})
				</span>
			{/if}
		</div>
	</div>

	<div class="strip">
		{#each q.strip as stat (stat.k)}
			<div class="stat">
				<span class="k">{stat.k}</span>
				{#if cellPending(stat.from)}
					<Skeleton width="42px" height="10px" />
				{:else}
					<span class="v">{stat.v}</span>
				{/if}
			</div>
		{/each}
	</div>

	<div class="spacer"></div>

	<div class="actions">
		<button class="btn">Alert</button>
	</div>
</header>

<style>
	.quote {
		flex: none;
		padding: 10px 14px 9px;
		border-bottom: 1px solid var(--ink-rule);
		display: flex;
		align-items: flex-end;
		gap: 22px;
	}

	.ident {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.line {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.symbol {
		font-family: var(--font-display);
		font-size: var(--text-symbol);
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.name {
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
	}

	.sector {
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		border: 1px solid var(--ink-border-soft);
		border-radius: var(--r-pill);
		padding: 1px 5px;
		color: rgb(var(--ink) / 0.6);
		white-space: nowrap;
	}

	.price-line {
		display: flex;
		align-items: baseline;
		gap: 9px;
	}

	.last {
		font-family: var(--font-display);
		font-size: var(--text-price);
		font-weight: 600;
		letter-spacing: -0.015em;
	}

	.change {
		font-size: var(--text-control);
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	.after-hours {
		font-size: var(--text-small);
		color: rgb(var(--ink) / 0.4);
	}

	.strip {
		display: grid;
		grid-template-columns: repeat(4, auto);
		gap: 3px 22px;
		padding-bottom: 3px;
	}

	.stat {
		display: flex;
		gap: 6px;
		align-items: baseline;
	}

	.k {
		font-size: var(--text-micro);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: rgb(var(--ink) / 0.4);
	}

	.v {
		font-size: var(--text-row);
	}

	.spacer {
		flex: 1;
	}

	.actions {
		display: flex;
		gap: 6px;
		padding-bottom: 3px;
	}

	.btn {
		font-size: var(--text-ui);
		font-weight: 500;
		padding: 5px 12px;
		border-radius: var(--r-control);
		border: 1px solid var(--ink-border-soft);
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.btn:hover {
		background: rgb(var(--ink) / 0.11);
	}

	/* 1280–1599: the stat strip folds to two rows of four. */
	@media (max-width: 1599px) {
		.strip {
			grid-template-columns: repeat(4, auto);
			gap: 2px 14px;
		}
	}

	/* Below 768 only the quote itself survives. The strip's session cells are
	   Overview's Session block there; market cap and the 52-week range are in
	   Key statistics, and the earnings date is on the Earnings tab. */
	@media (max-width: 767px) {
		.quote {
			flex-wrap: wrap;
			gap: 10px;
		}

		.strip,
		.actions {
			display: none;
		}

		/*
		 * The move stays welded to the price; the after-hours line is what wraps.
		 *
		 * `.price-line` is one flex row, so the narrow screen broke it at whatever
		 * gap came first — which was between `+0.46` and `(+0.15%)`, splitting a
		 * single reading across two lines while the after-hours print sat beside
		 * it as though it were the day's. The break belongs before the second
		 * price, not inside the first.
		 */
		.price-line {
			flex-wrap: wrap;
			column-gap: 8px;
			row-gap: 2px;
		}

		.change {
			white-space: nowrap;
		}

		.after-hours {
			flex-basis: 100%;
		}

		/*
		 * The company name ends in an ellipsis rather than taking a second line.
		 *
		 * On the phone's lifted type, "Apple Inc. Common Stock" beside the symbol
		 * and the sector chip no longer fits a 360px screen, and wrapped it puts
		 * a two-line block between the ticker and its price. The symbol and the
		 * sector are the identity; the name is the gloss on it, and it is the
		 * cell that gives way.
		 */
		.ident,
		.line {
			min-width: 0;
			max-width: 100%;
		}

		.symbol,
		.sector {
			flex: none;
			white-space: nowrap;
		}

		.name {
			min-width: 0;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
	}
</style>
