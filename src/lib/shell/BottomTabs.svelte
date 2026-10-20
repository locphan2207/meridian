<script lang="ts">
	import { page } from '$app/state';
	import { selection } from '$lib/state/selection.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import { WATCHLIST_ICON, destinations } from './destinations';

	const pathname = $derived(page.url.pathname);
	const items = $derived(destinations(selection.symbol));
</script>

<!--
	Below 768 the top nav becomes this bar.

	It used to be five 12.5px labels on a transparent surface under a hairline —
	which put the app's top-level navigation in the same ink and the same size as
	the footnote every view ends with, one rule apart, so it read as a second
	footnote rather than as chrome. Three things changed and only one of them is
	size: the bar sits on `--raised` so it is a plane, the icon carries the
	recognition so the label can be quiet, and the active mark moved off the top
	edge — it was `inset 0 2px 0`, an accent rule on the boundary with the
	content, which underlined whatever was above it rather than marking the tab
	below.

	The active treatment is the top bar's, not a second invention: the same
	`--accent-chip` fill it gives `.nav-item.active` at desk width.

	The watchlist comes first because that is where it is everywhere else: the
	left rail at desk width, and the toggle before the logo from 1024 to 1279. It
	stays a button rather than a link — it opens over the current view instead of
	replacing it — so with the list open both it and the view under it are marked.
-->
<nav class="bottom-tabs">
	<button
		class:active={viewport.watchlistOpen}
		aria-expanded={viewport.watchlistOpen}
		onclick={() => viewport.toggleWatchlist()}
	>
		<span class="mark"><WATCHLIST_ICON size={20} aria-hidden="true" /></span>
		<span class="label">Watchlist</span>
	</button>

	{#each items as item (item.href)}
		{@const active = pathname.startsWith(item.match)}
		<a href={item.href} class:active aria-current={active ? 'page' : undefined}>
			<span class="mark"><item.icon size={20} aria-hidden="true" /></span>
			<span class="label">{item.short}</span>
		</a>
	{/each}
</nav>

<style>
	.bottom-tabs {
		flex: none;
		display: flex;
		align-items: center;
		/* A surface, not a strip of text on the workspace's own panel. */
		background: var(--raised);
		border-top: 1px solid var(--ink-border-faint);
		/* The bar is the last thing in the frame, so on a phone it is what sits
		 * under the home indicator. The inset is 0 everywhere else. */
		padding: 6px 0 calc(5px + env(safe-area-inset-bottom));
	}

	a,
	button {
		flex: 1;
		/* Five equal targets on a 390px screen is 78px each, so the label has to
		 * be free to shrink rather than widen the bar past the viewport. */
		min-width: 0;
		/* 47px of content inside the bar's own padding, so the target clears 44
		 * before the safe-area inset is counted. */
		min-height: 47px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3px;
		color: var(--ink-secondary);
		text-decoration: none;
		transition: color var(--dur-hover) var(--ease);
	}

	/* The pill sits behind the icon only — wider than it is tall, so it reads as
	 * marking the tab rather than boxing the glyph. */
	.mark {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 42px;
		height: 24px;
		border-radius: var(--r-round);
		transition: background var(--dur-hover) var(--ease);
	}

	.label {
		font-size: var(--text-label);
		font-weight: 500;
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	a.active,
	button.active {
		color: var(--accent-text);
	}

	a.active .mark,
	button.active .mark {
		background: var(--accent-chip);
	}
</style>
