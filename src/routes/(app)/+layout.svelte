<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fly } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import { page } from '$app/state';

	import AppFrame from '$lib/shell/AppFrame.svelte';
	import TopBar from '$lib/shell/TopBar.svelte';
	import StaleBanner from '$lib/shell/StaleBanner.svelte';
	import BottomTabs from '$lib/shell/BottomTabs.svelte';
	import WatchlistRail from '$lib/shell/watchlist/WatchlistRail.svelte';
	import SearchOverlay from '$lib/shell/search/SearchOverlay.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import { feed } from '$lib/state/feed.svelte';
	import { live } from '$lib/state/live.svelte';

	let { children }: { children: Snippet } = $props();

	// The feed belongs to the app shell, not to any view: the rail shows prices
	// on every route, so a per-page subscription would tear the socket down and
	// rebuild it on each navigation. Starting here means one connection for the
	// session. No-ops when no key is configured.
	$effect(() => {
		void live.start();
		return () => live.stop();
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
	<StaleBanner />

	<div class="workspace" class:stale={feed.stale}>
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
		{:else}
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
</AppFrame>

<style>
	.workspace {
		flex: 1;
		display: flex;
		min-height: 0;
		position: relative;
	}

	/* Stale feed: values stay readable but visibly frozen. */
	.workspace.stale {
		opacity: 0.45;
	}

	.view {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}

	.view-inner {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}

	.overlay {
		position: absolute;
		inset: 0 auto 0 0;
		z-index: 2;
		background: var(--panel);
		box-shadow: 8px 0 24px rgb(0 0 0 / 0.4);
		display: flex;
	}

	.scrim {
		position: absolute;
		inset: 0;
		z-index: 1;
		background: rgb(0 0 0 / 0.4);
		cursor: default;
	}

	@media (prefers-reduced-motion: reduce) {
		.view-inner {
			animation: none;
		}
	}
</style>
