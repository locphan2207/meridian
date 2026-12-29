<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { fly } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import { page } from '$app/state';
	import { afterNavigate, replaceState } from '$app/navigation';

	import AppFrame from '$lib/shell/AppFrame.svelte';
	import TopBar from '$lib/shell/TopBar.svelte';
	import IndexStrip from '$lib/shell/IndexStrip.svelte';
	import NavRail from '$lib/shell/NavRail.svelte';
	import StaleBanner from '$lib/shell/StaleBanner.svelte';
	import AccountNotice from '$lib/shell/AccountNotice.svelte';
	import BottomTabs from '$lib/shell/BottomTabs.svelte';
	import WatchlistRail from '$lib/shell/watchlist/WatchlistRail.svelte';
	import SearchOverlay from '$lib/shell/search/SearchOverlay.svelte';
	import UpgradeSheet from '$lib/plus/UpgradeSheet.svelte';
	import OfferCorner from '$lib/plus/OfferCorner.svelte';
	import PreviewControl from '$lib/plus/PreviewControl.svelte';
	import X from 'phosphor-svelte/lib/X';
	import { isBareTerminalPath } from '$lib/domain/metricsClient';
	import { CHECKOUT_CLOSED, closedCheckout } from '$lib/domain/upgrade';
	import { TAB_LABELS, terminal, type TabId } from '$lib/state/terminal.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import { feed } from '$lib/state/feed.svelte';
	import { live } from '$lib/state/live.svelte';
	import { metrics } from '$lib/state/metrics.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { universe } from '$lib/state/universe.svelte';
	import { watchlist } from '$lib/state/watchlist.svelte';
	import { session } from '$lib/state/session.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import { offer } from '$lib/state/offer.svelte';
	import { preview } from '$lib/state/preview.svelte';

	let { children }: { children: Snippet } = $props();

	onMount(() => {
		metrics.trackVisitOnce();
	});

	// Who is signed in, asked once. Everything downstream — the rail's contents,
	// the terminal's saved range, the avatar — follows from this one read, and
	// none of it blocks the first paint: the shell renders its defaults and the
	// account replaces them when it lands.
	//
	// Signed out, this is also where an anonymous visitor's `localStorage`
	// watchlist comes back, which is what makes the rail survive a refresh
	// without an account.
	$effect(() => {
		void session.restore();
	});

	// The feed belongs to the app shell, not to any view: the rail shows prices
	// on every route, so a per-page subscription would tear the socket down and
	// rebuild it on each navigation. Starting here means one connection for the
	// session.
	//
	// Deliberately reads nothing reactive. An earlier version passed
	// `watchlist.symbols` here, which made the rail's membership a dependency of
	// this effect — so adding one symbol tore the feed down and rebuilt it. The
	// tracked set is grown by the `track` effect below instead.
	$effect(() => {
		void live.start();
		return () => live.stop();
	});

	// The tape — sectors, breadth, session status, fear & greed — is one reading
	// for the whole market, wanted by the top bar on every route and by the map
	// on one. Started here so it is polled once rather than per consumer.
	$effect(() => {
		tape.start();
		return () => tape.stop();
	});

	// The universe backs the map, the screener, search and the rail's add-symbol
	// suggestions, so the shell loads it rather than whichever view happens to be
	// open. Idempotent and TTL-gated.
	$effect(() => {
		universe.load();
	});

	// Meridian Plus's terms (`GET /api/plus`): whether this build sells
	// anything, and the launch offer. The chrome's PLUS chips and every lock
	// card's button read them, on every route. Idempotent and TTL-gated.
	$effect(() => {
		plus.load();
	});

	// The owner's preview of Plus (`PLUS_PREVIEW`): read only in a browser the
	// server marked, which no other reader's ever is. Idempotent.
	$effect(() => {
		preview.load();
	});

	// E · a closed checkout (#364): Stripe's cancel_url is the page the upgrade
	// sheet opened on with `?checkout=closed`. One line says nothing was
	// charged, the marker leaves the address, and the tab the sheet was opened
	// on — kept in the browser for the round trip — is the one showing again.
	// Waits for the router (an effect on a fresh load runs before it can take
	// `replaceState`) and for the terms: billing off, nothing sells, so the
	// marker means nothing and is left alone, as it always was.
	let routed = $state(false);
	afterNavigate((nav) => {
		routed = true;
		const pathname = nav.to?.url.pathname;
		if (pathname && !isBareTerminalPath(pathname)) {
			metrics.trackPageView(pathname);
		}
		// The launch offer's corner card counts the stocks this browser opens
		// (#366). The route the page loaded on is remembered but is not an
		// open, so the card can never appear as a page loads.
		const symbol = nav.to?.params?.symbol;
		if (nav.to?.route.id?.startsWith('/(app)/terminal') && symbol) {
			offer.opened(symbol.toUpperCase(), nav.type === 'enter');
		}
	});

	$effect(() => {
		if (!routed || !plus.terms?.billable) return;
		const rest = closedCheckout(page.url);
		if (!rest) return;
		const kept = plus.takeReturn(rest.pathname);
		if (kept?.tab && kept.tab in TAB_LABELS) terminal.selectTab(kept.tab as TabId, { track: false });
		plus.toast = CHECKOUT_CLOSED;
		replaceState(rest, page.state);
	});

	// The toast goes by itself after a few seconds; the reader can close it sooner.
	$effect(() => {
		if (!plus.toast) return;
		const timer = setTimeout(() => (plus.toast = null), 6000);
		return () => clearTimeout(timer);
	});

	// The rail's membership changes as symbols are added and removed, and those
	// symbols need prices. `track` only ever adds, so this is cheap to rerun.
	$effect(() => {
		live.track(watchlist.symbols);
	});

	// Keying the transition on the route id is what makes a *view change*
	// animate while symbol changes inside a view do not — the design forbids
	// animating the chart on range change or rows on sort.
	const viewKey = $derived(page.url.pathname.split('/')[1] ?? '');

	// A CSS media query can't reach a JS-driven transition, so reduced motion
	// has to be read here. Under it the view change drops the 6px rise and the
	// fade entirely rather than just shortening.
	const motion = $derived(
		prefersReducedMotion.current ? { y: 0, duration: 0 } : { y: 6, duration: 220 }
	);
</script>

<!--
	Everything inside the (app) route group shares this shell. The parentheses
	keep the group out of the URL, so these routes are /terminal, /map and
	/screener — while (auth) renders completely different chrome.

	The rail lives here rather than in each page, which is what makes it
	persistent: switching views swaps only the workspace.
-->
<AppFrame>
	<TopBar />
	{#if viewport.compact}
		<IndexStrip variant="ribbon" />
	{/if}
	<StaleBanner />
	<AccountNotice />

	<div class="workspace" class:stale={feed.stale}>
		{#if viewport.navRail}
			<NavRail />
		{/if}

		{#if viewport.watchlistOverlay}
			{#if viewport.watchlistOpen}
				<div class="overlay" transition:fly={{ x: -240, duration: motion.duration }}>
					<WatchlistRail />
				</div>
				<button
					class="scrim"
					aria-label="Close watchlist"
					onclick={() => viewport.toggleWatchlist()}
				></button>
			{/if}
		{:else if !viewport.watchlistCollapsed}
			<WatchlistRail />
		{/if}

		<main class="view">
			{#key viewKey}
				<div class="view-inner" in:fly={{ y: motion.y, duration: motion.duration, opacity: 0 }}>
					{@render children()}
				</div>
			{/key}
		</main>
	</div>

	{#if viewport.compact}
		<BottomTabs />
	{/if}

	<!--
		Mounted unconditionally and last: it owns the ⌘K listener, so it has to
		be alive whether or not the overlay is showing, and it covers the whole
		frame when it is. Search is app chrome — the (auth) group has none.
	-->
	<SearchOverlay />

	<!-- The upgrade sheet (#364): drawn only while `plus.sheet` is set. -->
	<UpgradeSheet />

	<!-- The launch offer's corner card (#366): drawn only while `offer.corner`. -->
	<OfferCorner />

	<!-- The owner's "View as" control: drawn only while previewing Plus. -->
	<PreviewControl />

	{#if watchlist.removed}
		<div class="toast" role="status" aria-live="polite" aria-atomic="true">
			<span>Removed <strong>{watchlist.removed.symbol}</strong></span>
			<span class="toast-sep" aria-hidden="true">·</span>
			<button type="button" class="toast-action" onclick={() => watchlist.undoRemoval()}>
				Undo
			</button>
		</div>
	{:else if plus.toast}
		<div class="toast" role="status" aria-live="polite" aria-atomic="true">
			<span>{plus.toast}</span>
			<button type="button" class="toast-close" aria-label="Dismiss" onclick={() => (plus.toast = null)}>
				<X size="14" aria-hidden="true" />
			</button>
		</div>
	{/if}
</AppFrame>

<style>
	.workspace {
		flex: 1;
		display: flex;
		gap: var(--island-gap);
		min-height: 0;
		position: relative;
	}

	/* Stale feed: values stay readable but visibly frozen. */
	.workspace.stale {
		opacity: var(--opacity-stale);
	}

	.view {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		/* Its own stacking context. The overlay and scrim come first in the DOM,
		 * so a z-indexed child of the view (the drawer's stuck tab bar, the
		 * meter's tip) would otherwise paint above both. */
		isolation: isolate;
	}

	.view-inner {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}

	/* The slide-over watchlist drawer below 1280px. On desktop (>=768px) it sits
	   over `--seam` with a crisp right seam edge so sections divide cleanly. */
	.overlay {
		position: absolute;
		inset: 0 auto 0 0;
		z-index: 2;
		background: var(--panel-chrome);
		box-shadow: var(--drawer-shadow);
		display: flex;
	}

	@media (min-width: 768px) {
		.overlay {
			background: var(--seam);
			border-radius: var(--r-frame);
			box-shadow: 1px 0 0 var(--seam), var(--drawer-shadow);
		}

		.scrim {
			border-radius: var(--r-frame);
		}
	}

	/*
	 * On a phone the overlay is the view, not a panel beside it.
	 *
	 * At the rail's desk width of 232px it left a 158px sliver of terminal
	 * showing behind the scrim and truncated the company names it exists to
	 * show ("Apple Inc. C…"). It is reached from the Watchlist tab here, where
	 * nothing else is meant to be legible underneath.
	 */
	@media (max-width: 767px) {
		.overlay {
			right: 12%;
		}

		/* The rail is 248px by design; here the overlay's width is the one that
		 * matters and the rail fills it. */
		.overlay > :global(*) {
			width: 100%;
		}
	}

	/* E · one line over the bottom of the frame, above the phone's tab bar. */
	.toast {
		position: fixed;
		left: 0;
		right: 0;
		bottom: calc(var(--dock-clear) + 16px);
		width: max-content;
		margin-inline: auto;
		z-index: 30;
		display: flex;
		align-items: center;
		gap: 8px;
		max-width: calc(100vw - 32px);
		padding: 4px 4px 4px 14px;
		border-radius: var(--r-control);
		background: var(--overlay);
		box-shadow: var(--overlay-shadow);
		color: var(--ink-body);
		font-size: var(--text-ui);
	}

	.toast strong {
		font-weight: 600;
	}

	.toast-sep {
		color: var(--ink-label);
	}

	.toast-action {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 36px;
		padding: 0 12px;
		border: 0;
		border-radius: var(--r-control);
		background: transparent;
		color: var(--accent-text);
		font-size: var(--text-ui);
		font-weight: 600;
		cursor: pointer;
		transition: background var(--dur-hover) var(--ease);
	}

	.toast-action:hover {
		background: var(--accent-hover);
	}

	.toast-action:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-width: 1023px) {
		.toast-action {
			min-width: var(--target);
			min-height: var(--target);
			padding: 0 14px;
		}
	}

	.toast-close {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		padding: 0;
		border: 0;
		border-radius: var(--r-control);
		background: transparent;
		color: var(--ink-secondary);
		cursor: pointer;
	}

	.toast-close:hover {
		background: var(--surface-hover);
	}

	.toast-close:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.scrim {
		position: absolute;
		inset: 0;
		z-index: 1;
		background: var(--drawer-scrim);
		cursor: default;
	}

	/* 768–1279: `NavRail` occupies the left `--nav-rail-w` plus its 1px seam, so
	   the slide-over drawer and its scrim start beside it — keeping `NavRail`
	   unobstructed and clickable while the drawer is open (#484, #523). Placed
	   after `.scrim` so `left` wins over `.scrim`'s `inset: 0`. */
	@media (min-width: 768px) {
		.overlay,
		.scrim {
			left: calc(var(--nav-rail-w) + var(--island-gap));
		}
	}

	/*
	 * No `@media (prefers-reduced-motion)` block here, deliberately.
	 *
	 * One used to sit at the bottom of this file setting `.view-inner
	 * { animation: none }`, and it was a no-op the whole time: the view change is
	 * a compiler-driven `fly`, not a CSS animation, so there was never an
	 * `animation` on this element to cancel. It read as though CSS were honouring
	 * the preference while the only thing doing so was `motion` above — which is
	 * the kind of rule that outlives whatever it was written to guard and then
	 * quietly vouches for nothing.
	 */
</style>
