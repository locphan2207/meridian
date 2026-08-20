<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { selection } from '$lib/state/selection.svelte';
	import { viewport } from '$lib/state/viewport.svelte';

	const pathname = $derived(page.url.pathname);

	// Resolved against the base path, for the reason spelled out in `TopBar`:
	// `match` is compared against `page.url.pathname`, which carries the prefix a
	// GitHub Pages project site is served from.
	const items = $derived([
		{
			label: 'Terminal',
			href: resolve(`/terminal/${selection.symbol}`),
			match: resolve('/terminal')
		},
		{ label: 'Map', href: resolve('/map'), match: resolve('/map') },
		{ label: 'Screener', href: resolve('/screener'), match: resolve('/screener') }
	]);
</script>

<!-- Below 768 the top nav becomes a bottom tab bar with 44px targets. -->
<nav class="bottom-tabs">
	{#each items as item (item.href)}
		<a href={item.href} class:active={pathname.startsWith(item.match)}>{item.label}</a>
	{/each}
	<button class:active={viewport.watchlistOpen} onclick={() => viewport.toggleWatchlist()}>
		Watchlist
	</button>
</nav>

<style>
	.bottom-tabs {
		flex: none;
		display: flex;
		border-top: 1px solid var(--ink-rule);
		/* The bar is the last thing in the frame, so on a phone it is what sits
		 * under the home indicator. The inset is 0 everywhere else. */
		padding-bottom: env(safe-area-inset-bottom);
	}

	a,
	button {
		flex: 1;
		min-height: 44px;
		display: grid;
		place-items: center;
		font-size: var(--text-ui);
		color: var(--ink-tertiary);
		text-decoration: none;
	}

	a.active,
	button.active {
		color: var(--accent-text);
		box-shadow: inset 0 2px 0 var(--accent);
	}
</style>
