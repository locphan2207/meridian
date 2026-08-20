<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
	import List from 'phosphor-svelte/lib/List';
	import Logo from '$lib/ui/Logo.svelte';
	import StatusCluster from './StatusCluster.svelte';
	import { search } from '$lib/state/search.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { viewport } from '$lib/state/viewport.svelte';

	// The terminal link carries the selected symbol so switching away and back
	// returns you to the same name.
	//
	// `resolve` rather than a bare path because a GitHub Pages project site is
	// served from `/<repo>/`, and `page.url.pathname` carries that prefix. The
	// hrefs would still work without it — the browser would just leave the app —
	// but `match` is compared against a real pathname, so both sides have to be
	// resolved or every tab reads as inactive. See `vite.config.ts`.
	const nav = $derived([
		{
			label: 'Terminal',
			href: resolve(`/terminal/${selection.symbol}`),
			match: resolve('/terminal')
		},
		{ label: 'Market map', href: resolve('/map'), match: resolve('/map') },
		{ label: 'Screener', href: resolve('/screener'), match: resolve('/screener') }
	]);

	// `page` from `$app/state` is a rune-backed object — reading `page.url`
	// inside `$derived` re-runs this on every navigation, no subscription needed.
	const pathname = $derived(page.url.pathname);
</script>

<header class="topbar">
	<!-- 1024–1279: the rail becomes an overlay opened from here. -->
	{#if viewport.watchlistOverlay && !viewport.compact}
		<button
			class="rail-toggle"
			aria-label="Open watchlist"
			aria-expanded={viewport.watchlistOpen}
			onclick={() => viewport.toggleWatchlist()}
		>
			<List size={16} />
		</button>
	{/if}

	<Logo size={17} wordmarkSize={14} />

	<!-- Still a button, not an input: the overlay owns the field, and this only
	     has to open it. The chip advertises the faster way in. -->
	<button class="search" aria-label="Search" onclick={() => search.show()}>
		<MagnifyingGlass size={14} />
		<span class="placeholder">Symbol, option, or news…</span>
		<span class="hotkey">⌘K</span>
	</button>

	{#if !viewport.compact}
		<nav>
			{#each nav as item (item.href)}
				<a href={item.href} class="nav-item" class:active={pathname.startsWith(item.match)}>
					{item.label}
				</a>
			{/each}
		</nav>
	{/if}

	<div class="spacer"></div>

	<StatusCluster />
</header>

<style>
	.topbar {
		height: var(--topbar-h);
		flex: none;
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 0 14px;
		border-bottom: 1px solid var(--ink-rule);
	}

	.search {
		display: flex;
		align-items: center;
		gap: 7px;
		height: 28px;
		width: 220px;
		padding: 0 9px;
		background: var(--raised);
		border: 1px solid var(--ink-border-faint);
		border-radius: var(--r-control);
		color: var(--ink-caption);
		font-size: var(--text-ui);
		text-align: left;
		transition: border-color var(--dur-hover) var(--ease);
	}

	.search:hover {
		border-color: rgb(var(--accent-rgb) / 0.5);
	}

	.placeholder {
		flex: 1;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.hotkey {
		flex: none;
		padding: 1px 5px;
		border-radius: var(--r-pill);
		background: var(--ink-hover);
		color: var(--ink-label);
		font-size: var(--text-micro);
		font-variant-numeric: tabular-nums;
	}

	nav {
		display: flex;
		gap: 2px;
		margin-left: 4px;
	}

	.nav-item {
		font-size: var(--text-ui);
		padding: 5px 10px;
		border-radius: var(--r-control);
		color: var(--ink-tertiary);
		text-decoration: none;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.nav-item:hover {
		background: var(--ink-hover);
	}

	.nav-item.active {
		background: var(--accent-chip);
		color: var(--accent-text);
	}

	.spacer {
		flex: 1;
	}

	.rail-toggle {
		display: grid;
		place-items: center;
		color: var(--ink-tertiary);
		flex: none;
	}

	.rail-toggle:hover {
		color: var(--ink-body);
	}

	/* The search field is the first thing to go when width gets tight — the
	   hint chip goes first, since ⌘K still works without it. */
	@media (max-width: 1279px) {
		.search {
			width: 150px;
		}

		.hotkey {
			display: none;
		}
	}

	/*
	 * Below 768 the field collapses to its magnifier rather than disappearing.
	 *
	 * It used to be `display: none`, which took search off the product entirely
	 * on a phone: the placeholder and the ⌘K chip are the parts that need room,
	 * but the hotkey they advertise is not reachable without a keyboard, so
	 * hiding the whole control left no way in. The button keeps its 36px target
	 * and its label; only the words go.
	 */
	@media (max-width: 767px) {
		.search {
			width: 36px;
			height: 36px;
			justify-content: center;
			padding: 0;
		}

		.placeholder {
			display: none;
		}
	}
</style>
