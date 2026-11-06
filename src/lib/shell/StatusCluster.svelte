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
	 * · Thu, Nov 5" — the date alone, since "Closed · Close …" said it twice. Every headline is then the same market-wide close,
	 * so its date describes the market rather than any one name, and it is
	 * said once here instead of under each price (owner, 6 November 2026). The
	 * date is the overview's `lastSession`, the exchange's own, not converted.
	 * It is drawn at every width, phone included (owner, 6 November 2026): the
	 * terminal header no longer carries the market's close at all, only a
	 * close that is another session's (a name that did not trade;
	 * `domain/priceStamp.ts`). From 1280 it is one line; below, where the bar
	 * also holds the lockup, the search button and on tablets the five views,
	 * it is two right-aligned lines of the smallest step — the session word
	 * and its dot over "Thu, Nov 5" — which fits 360px without
	 * squeezing the wordmark. The date is never ellipsised.
	 */
	const close = $derived(marketCloseLabel(tape.overview?.lastSession, marketOpen, Date.now()));
</script>

<div class="cluster">
	{#if session}
		<span class="session">
			<span class="word"><span class="dot" class:closed={!marketOpen}></span>{session}</span
			>{#if close}<span class="close" title={close.title}
					><span class="sep">{' · '}</span>{close.text}</span
				>{/if}
		</span>
	{/if}

	<!-- The avatar, and the account menu it opens. -->
	<AccountMenu />
</div>

<style>
	/* `margin-left: auto` holds it to the right edge where the bar's spacer
	   is dropped (below 768, `TopBar`). */
	.cluster {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 14px;
		font-size: var(--text-row);
		color: var(--ink-label);
	}

	.session {
		display: flex;
		align-items: center;
		white-space: nowrap;
	}

	.word {
		display: flex;
		align-items: center;
		gap: 5px;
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

	/*
	 * Tight widths: the session and the close stack, right-aligned, in the
	 * smallest step — about 80px wide instead of 170, which is what the phone
	 * bar has left beside the lockup, the search button and the avatar. The
	 * dot rides the session word's line; the close sits under it. `flex: none`
	 * so the bar's shortfall never comes out of the date.
	 */
	@media (max-width: 1279px) {
		.cluster {
			gap: 10px;
		}

		.session {
			flex-direction: column;
			align-items: flex-end;
			gap: 1px;
			flex: none;
			font-size: var(--text-micro);
			line-height: 1.15;
		}

		.word {
			gap: 4px;
		}

		.sep {
			display: none;
		}
	}

	/* A phone: 360px is ~19px short of the lockup, the magnifier, the stack
	   and the avatar at the wider gaps, so they close up here and the bar's
	   spacer goes (`TopBar`). */
	@media (max-width: 767px) {
		.cluster {
			gap: 6px;
		}
	}
</style>
