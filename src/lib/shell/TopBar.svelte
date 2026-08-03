<script lang="ts">
	import { page } from '$app/state';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
	import List from 'phosphor-svelte/lib/List';
	import Logo from '$lib/ui/Logo.svelte';
	import StatusCluster from './StatusCluster.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { viewport } from '$lib/state/viewport.svelte';

	// The terminal link carries the selected symbol so switching away and back
	// returns you to the same name.
	const nav = $derived([
		{ label: 'Terminal', href: `/terminal/${selection.symbol}`, match: '/terminal' },
		{ label: 'Market map', href: '/map', match: '/map' },
		{ label: 'Screener', href: '/screener', match: '/screener' }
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

	<!-- Affordance only for now; the search overlay is a later step. -->
	<button class="search">
		<MagnifyingGlass size={14} />
		<span>Symbol, option, or news…</span>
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

	/* The search field is the first thing to go when width gets tight. */
	@media (max-width: 1279px) {
		.search {
			width: 150px;
		}
	}

	@media (max-width: 767px) {
		.search {
			display: none;
		}
	}
</style>
