<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Plus from 'phosphor-svelte/lib/Plus';
	import X from 'phosphor-svelte/lib/X';
	import { signInNudge } from '$lib/state/signInNudge.svelte';
	import { live, quoteOf, quotesOf } from '$lib/state/live.svelte';
	import { search } from '$lib/state/search.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { signalReads } from '$lib/state/signalReads.svelte';
	import { emptyView } from '$lib/data/view';
	import AgainstMarketBlock from '$lib/terminal/rail/AgainstMarketBlock.svelte';
	import IndexFundsBlock from '$lib/terminal/rail/IndexFundsBlock.svelte';
	import RatesBlock from '$lib/terminal/rail/RatesBlock.svelte';
	import Logo from '$lib/ui/Logo.svelte';
	import MarketMovers from './MarketMovers.svelte';
	import ViewingRow from './ViewingRow.svelte';
	import WatchlistRow from './WatchlistRow.svelte';

	// Reading through `quotesOf` is what makes these rows tick: it folds the live
	// price and the company record into one view, and touching the store here is
	// what registers the dependency. Every listed symbol qualifies now — the rail
	// used to be limited to names present in the fixture.
	const rows = $derived(quotesOf(watchlist.symbols));

	// Browsing an off-list name pins it provisionally above the list rather than
	// joining it. Uncovered names have nothing to draw, so they don't appear.
	const viewing = $derived(
		watchlist.has(selection.symbol) ? undefined : quoteOf(selection.symbol)
	);

	/*
	 * Kicking off fetches — the second of the two jobs an effect has. The
	 * loader is TTL-gated and queues its requests one at a time, the open name
	 * first (`state/signalReads.svelte.ts`), so this reruns freely on every
	 * add, remove and selection.
	 *
	 * The timer is what refreshes a list left open. It asks every minute and
	 * the TTL decides — fifteen minutes, or one for a read with a failed input —
	 * and it asks nothing while the tab is hidden. The rail is mounted only
	 * where it is drawn, so an overlay that is closed asks for nothing either.
	 */
	$effect(() => {
		signalReads.want(watchlist.symbols, selection.symbol);
	});

	$effect(() => {
		const timer = setInterval(() => {
			if (!document.hidden) signalReads.want(watchlist.symbols, selection.symbol);
		}, 60_000);
		return () => clearInterval(timer);
	});

	/*
	 * Below 1600 there is no right rail, so the market around the open name —
	 * the index funds, the name against its sector and SPY, rates — continues
	 * under the watchlist instead (#204), the same three components the right
	 * rail mounts. From 1600 they are the right rail's and not drawn here. The
	 * open name is the selection, which the rail keeps on every route.
	 */
	const context = $derived(viewport.railCollapsed);
	const subject = $derived(selection.symbol);
	const subjectView = $derived(subject ? quoteOf(subject) : emptyView(''));

	const onTerminal = $derived(page.url.pathname.startsWith('/terminal'));

	function onselect(symbol: string) {
		selection.select(symbol);
		// Picking a name from the rail opens it in the terminal from any route
		// (owner's choice, 2026-10-31; it used to only select on the map, screener
		// and macro). Off the terminal that changes the view, so it is a new
		// history entry and Back returns to the map or screener it was picked
		// from; on the terminal only the symbol changes, so it replaces.
		goto(`/terminal/${symbol}`, { replaceState: onTerminal, noScroll: true, keepFocus: true });
		// Below 1280 the rail is an overlay over the view; leave it open and the
		// terminal the click just asked for is hidden behind it.
		viewport.watchlistOpen = false;
	}

	function onremove(symbol: string) {
		watchlist.remove(symbol);
	}

	function onkeep(symbol: string) {
		watchlist.add(symbol);
	}

	// Dismissing falls back to the first name on the list. With nothing on it
	// there's nowhere to fall back to, so the row stays and the empty state
	// below it makes the offer.
	function ondismiss() {
		// Any listed symbol is openable, so the first on the list is the fallback —
		// this used to search for the first one present in the fixture.
		const [fallback] = watchlist.symbols;
		// Dismissing is not a way in: off the terminal it only moves the selection.
		if (fallback) onTerminal ? onselect(fallback) : selection.select(fallback);
	}
</script>

<!--
	One scroller, the watchlist first (#204): its island, then below 1600 the
	market around the open name in three islands, then the movers. Below 1280
	the overlay holds this same column.
-->
<aside class="rail" aria-label="Watchlist and markets">
	<section class="list island" aria-label="Watchlist">
		<div class="header">
			<span class="section-label">Watchlist · {watchlist.count}</span>
			<button
				class="add-toggle target"
				aria-label="Add a symbol"
				aria-haspopup="dialog"
				onclick={() => search.show(true)}
			>
				<Plus size={13} />
			</button>
		</div>

		<div class="rows">
			{#if viewing}
				<ViewingRow
					quote={viewing}
					pending={live.pending(viewing.symbol)}
					tick={live.tick(viewing.symbol)}
					{onkeep}
					{ondismiss}
				/>
			{/if}

			{#each rows as quote (quote.symbol)}
				<WatchlistRow
					{quote}
					selected={quote.symbol === selection.symbol}
					pending={live.pending(quote.symbol)}
					tick={live.tick(quote.symbol)}
					signals={signalReads.get(quote.symbol, selection.symbol)}
					signalsPending={signalReads.pending(quote.symbol)}
					signalsReading={signalReads.reading(quote.symbol)}
					signalsFailure={signalReads.failure(quote.symbol)?.message}
					{onselect}
					{onremove}
				/>
			{:else}
				<!-- Empty state offers the first action rather than apologising. -->
				<div class="empty">
					<Logo size={26} wordmark={false} color="rgb(var(--ink) / 0.3)" />
					<p class="empty-title">Nothing on the list yet.</p>
					<p class="empty-body">Add a symbol, or take the eight most-traded names to start with.</p>
					<button class="empty-action" onclick={() => watchlist.addTopEight()}>
						Add the top eight
					</button>
				</div>
			{/each}
		</div>

		{#if signInNudge.railShown}
			<!-- Said once a visit, after the first add; no motion on arrival. -->
			<div class="nudge" role="note">
				<p>
					<a href="/signin">Sign in</a> to save to your watchlist.
				</p>
				<button
					class="nudge-x target"
					aria-label="Dismiss"
					onclick={() => signInNudge.dismissRail()}
				>
					<X size={12} />
				</button>
			</div>
		{/if}
	</section>

	{#if context}
		<IndexFundsBlock onopen={onselect} />
		<AgainstMarketBlock symbol={subject} view={subjectView} />
		<RatesBlock />
	{/if}

	<MarketMovers {onselect} />
</aside>

<style>
	/*
	 * A column of islands on the desk, scrolled as one (#204): a list of
	 * twenty scrolls the context and the movers along with it rather than
	 * squeezing them, and nothing in it scrolls on its own. One width from
	 * 1280 (#193).
	 */
	.rail {
		width: var(--rail-w);
		flex: none;
		display: flex;
		flex-direction: column;
		gap: var(--island-gap);
		min-height: 0;
		overflow-y: auto;
	}

	/* The rows' fills reach the island's padding, not its edge: pills inside
	   it, as the board draws them. */
	.list {
		flex: none;
		padding: 0 6px 6px;
	}

	.header {
		height: 36px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 4px 0 6px;
	}

	.add-toggle {
		display: grid;
		place-items: center;
		color: var(--accent);
	}

	/* Touch: the header is the add control's 44px (#189), and the reserved
	   column under the remove control is its box (`WatchlistRow`). */
	@media (max-width: 1023px) {
		.header {
			height: var(--target);
			padding-right: 0;
		}

		.add-toggle {
			width: var(--target);
			height: var(--target);
		}
	}

	/* On a phone the rail is the watchlist's overlay, which runs under the
	   floating tab bar: its last rows scroll clear of it (#209). */
	@media (max-width: 767px) {
		.rail {
			padding-bottom: var(--dock-clear);
		}
	}

	.nudge {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 6px 0 0;
		padding: 8px 4px 8px 12px;
		background: var(--raised);
		border-radius: var(--r-tile);
	}

	.nudge p {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: var(--text-small);
		line-height: 1.4;
		color: var(--ink-secondary);
	}

	.nudge a {
		color: var(--accent-text);
	}

	.nudge-x {
		flex: none;
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: var(--r-control);
		color: var(--ink-label);
	}

	.nudge-x:hover {
		color: var(--ink-body);
		background: var(--ink-hover);
	}

	@media (max-width: 1023px) {
		.nudge-x {
			width: var(--target);
			height: var(--target);
		}
	}

	.empty {
		padding: 28px 16px;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
	}

	.empty-title {
		font-family: var(--font-display);
		font-size: var(--text-body);
		margin: 14px 0 6px;
	}

	.empty-body {
		font-size: var(--text-small);
		color: var(--ink-caption-dim);
		line-height: 1.4;
		margin: 0 0 14px;
	}

	.empty-action {
		height: 30px;
		padding: 0 12px;
		background: var(--accent);
		color: var(--desk);
		border-radius: var(--r-control);
		font-size: var(--text-figure);
		font-weight: 500;
		transition: background var(--dur-hover) var(--ease);
	}

	.empty-action:hover {
		background: var(--accent-text);
	}
</style>
