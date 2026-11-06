<script lang="ts">
	import { marketCloseLabel } from '$lib/domain/priceStamp';
	import { tape } from '$lib/state/tape.svelte';
	import AccountMenu from './AccountMenu.svelte';

	/**
	 * The session, in the exchange's own word ("Open", "Closed", "Pre Market"),
	 * from the universe snapshot.
	 *
	 * That is all the top bar says about the data now. It used to carry a
	 * `DELAYED PX` chip, a countdown to the browser's next poll and the time on
	 * New York's clock, and all three read as if they applied to every price on
	 * screen, when the 20-second cadence is true of the price store's fast tier
	 * only — the 1,000 largest listings, the S&P 500, the funds and the open
	 * terminal — and the other ~4,300 listings are repriced every five minutes.
	 * The owner had them removed (November 2026): how current a price is, and
	 * how often it is repriced, is now said beside the price it describes — the
	 * terminal header's line (`domain/priceStamp.ts`), on the reader's own
	 * clock, and the watchlist rail's slow-row time. A feed that stops answering
	 * is still disclosed by the stale banner (`StaleBanner.svelte`), which the
	 * live feed raises through `state/feed.svelte.ts` independently of this.
	 */
	const session = $derived(tape.overview?.status ?? '');
	const marketOpen = $derived(session.toLowerCase() === 'open');

	/*
	 * Outside the session, which session's close the prices are — "After-Hours
	 * · Close Thu, Nov 5". Every headline is then the same market-wide close,
	 * so its date describes the market rather than any one name, and it is
	 * said once here instead of under each price (owner, 6 November 2026). The
	 * date is the overview's `lastSession`, the exchange's own, not converted.
	 * The terminal header still names a close that is another session's (a
	 * name that did not trade), and keeps the market's below 1280px, where
	 * this cluster drops the session word (`domain/priceStamp.ts`).
	 */
	const close = $derived(marketCloseLabel(tape.overview?.lastSession, marketOpen, Date.now()));
</script>

<div class="cluster">
	{#if session}
		<span class="session">
			<span class="dot" class:closed={!marketOpen}></span>
			{session}{#if close}<span class="close" title={close.title}>{` · ${close.text}`}</span>{/if}
		</span>
	{/if}

	<!-- The avatar, and the account menu it opens. -->
	<AccountMenu />
</div>

<style>
	.cluster {
		display: flex;
		align-items: center;
		gap: 14px;
		font-size: var(--text-row);
		color: var(--ink-label);
	}

	.session {
		display: flex;
		align-items: center;
		gap: 5px;
		white-space: nowrap;
	}

	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--up);
		display: block;
	}

	/* The session dot is green only when the exchange is actually open. It was
	   always green, because the label was always "Open". */
	.dot.closed {
		background: var(--ink-tertiary);
	}

	/* Tight widths: the session word gives way to the navigation. */
	@media (max-width: 1279px) {
		.cluster {
			gap: 10px;
		}

		.session {
			display: none;
		}
	}
</style>
