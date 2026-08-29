<script lang="ts">
	import { page } from '$app/state';
	import { selection } from '$lib/state/selection.svelte';
	import { viewport } from '$lib/state/viewport.svelte';

	const pathname = $derived(page.url.pathname);

	const items = $derived([
		{ label: 'Terminal', href: `/terminal/${selection.symbol}`, match: '/terminal' },
		{ label: 'Map', href: '/map', match: '/map' },
		{ label: 'Macro', href: '/macro', match: '/macro' },
		{ label: 'Screener', href: '/screener', match: '/screener' }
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
		/* Five equal targets on a 390px screen is 78px each, so the label has to
		 * be free to shrink rather than widen the bar past the viewport. */
		min-width: 0;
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
