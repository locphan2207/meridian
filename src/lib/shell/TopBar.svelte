<script lang="ts">
	import { page } from '$app/state';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
	import SidebarSimple from 'phosphor-svelte/lib/SidebarSimple';
	import Logo from '$lib/ui/Logo.svelte';
	import IndexStrip from './IndexStrip.svelte';
	import StatusCluster from './StatusCluster.svelte';
	import { search } from '$lib/state/search.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import { WATCHLIST_ICON, destinations } from './destinations';

	const nav = $derived(destinations(selection.symbol));

	// `page` from `$app/state` is a rune-backed object — reading `page.url`
	// inside `$derived` re-runs this on every navigation, no subscription needed.
	const pathname = $derived(page.url.pathname);
	const onTerminal = $derived(pathname.startsWith('/terminal'));
</script>

<header class="topbar island">
	<!-- Below 1280 the rail becomes an overlay opened from here — on a phone
	     too, so the list stays on the left where it is at every other width.
	     From 1280 up the same slot collapses or restores the docked rail (#491). -->
	{#if viewport.watchlistOverlay}
		<button
			type="button"
			class="rail-toggle target"
			aria-label="Open watchlist"
			aria-expanded={viewport.watchlistOpen}
			onclick={() => viewport.toggleWatchlist()}
		>
			<WATCHLIST_ICON size={16} aria-hidden="true" />
		</button>
	{:else}
		<button
			type="button"
			class="rail-toggle target"
			aria-label={viewport.watchlistCollapsed ? 'Show watchlist' : 'Hide watchlist'}
			aria-expanded={!viewport.watchlistCollapsed}
			title={viewport.watchlistCollapsed ? 'Show watchlist' : 'Hide watchlist'}
			onclick={() => viewport.toggleWatchlistCollapsed()}
		>
			<SidebarSimple size={16} aria-hidden="true" />
		</button>
	{/if}

	<Logo size={17} wordmarkSize={14} />

	<!-- Below 768 search keeps its place beside the lockup: the phone's bar is
	     its own sub-issue of #185. From 768 it sits before the account (#203). -->
	{#if viewport.compact}
		{@render searchButton()}
	{/if}

	{#if !viewport.compact && !viewport.navRail}
		<nav aria-label="Primary">
			{#each nav as item (item.href)}
				{@const active = pathname.startsWith(item.match)}
				{@const locked = plus.locked(item.feature)}
				<a
					href={item.href}
					class="nav-item target"
					class:active
					aria-current={active ? 'page' : undefined}
					aria-label={locked ? `${item.label}, Plus` : item.label}
				>
					<item.icon size="1.2em" aria-hidden="true" />
					<span class="short">{item.short}</span>
					{#if locked}<span class="plus-dot"><PlusChip form="dot" /></span>{/if}
				</a>
			{/each}
		</nav>
	{/if}

	<!-- From 1024 up, primary navigation lives in `NavRail`, freeing this strip
	     for the live index funds at every desktop width (#484). -->
	{#if viewport.navRail}
		<IndexStrip />
	{:else}
		<div class="spacer"></div>
	{/if}

	{#if viewport.inspectorDock && onTerminal}
		<button
			type="button"
			class="rail-toggle inspector-toggle target"
			aria-label={viewport.inspectorCollapsed ? 'Show signal inspector' : 'Hide signal inspector'}
			aria-expanded={!viewport.inspectorCollapsed}
			title={viewport.inspectorCollapsed ? 'Show signal inspector' : 'Hide signal inspector'}
			onclick={() => viewport.toggleInspectorCollapsed()}
		>
			<SidebarSimple size={16} aria-hidden="true" />
		</button>
	{/if}

	<StatusCluster search={viewport.compact ? undefined : searchButton} />
</header>

<!-- Still a button, not an input: the overlay owns the field, and this only
     has to open it. The chip advertises the faster way in. -->
{#snippet searchButton()}
	<button class="search target" aria-label="Search" onclick={() => search.show()}>
		<MagnifyingGlass size={14} />
		<span class="placeholder">Search</span>
		<span class="hotkey">⌘K</span>
	</button>
{/snippet}

<style>
	.topbar {
		height: var(--topbar-h);
		flex: none;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 0 14px;
		background: var(--panel-chrome);
	}

	.search {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 26px;
		width: 190px;
		padding: 0 8px 0 10px;
		background: var(--raised);
		border: 1px solid var(--ink-line);
		border-radius: var(--r-control);
		color: var(--ink-label);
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
		font-family: var(--font-num);
		flex: none;
		padding: 1px 4px;
		border-radius: var(--r-tag);
		background: var(--ink-hover);
		color: var(--ink-label);
		font-size: var(--text-micro);
		font-variant-numeric: tabular-nums;
	}

	nav {
		display: flex;
		gap: 0;
		margin-left: 0;
	}

	/* Tablet 768–1023 compact horizontal nav: below 1024 there is no `NavRail`,
	 * so the bar keeps the five views inline with their icons and short labels. */
	.nav-item {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: var(--text-ui);
		white-space: nowrap;
		padding: 4px 4px;
		border-radius: var(--r-control);
		color: var(--ink-tertiary);
		text-decoration: none;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.nav-item:hover {
		background: var(--surface-hover);
	}

	/* Ink on a surface step, not the accent (#446 A2). */
	.nav-item.active {
		background: var(--surface-active);
		color: var(--ink-body);
	}

	/* A Plus view the reader lacks (#359): on the tablet bar (768–1023) the
	   dot sits at the item's corner where it takes no width from the row. */
	.plus-dot {
		display: block;
		position: absolute;
		top: 3px;
		right: 2px;
	}

	.spacer {
		flex: 1;
	}

	.rail-toggle {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: var(--r-control);
		color: var(--ink-tertiary);
		flex: none;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.rail-toggle:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	.rail-toggle[aria-expanded='true'] {
		background: var(--surface-active);
		color: var(--ink-body);
	}

	/* Mirror the sidebar glyph so its dock bar sits on the right, matching SignalInspector. */
	.inspector-toggle :global(svg) {
		transform: scaleX(-1);
	}

	/* 1024–1279: horizontal nav is in `NavRail`, so `Search ⌘K` stays whole
	   with a slightly trimmer width that leaves ample room for `IndexStrip`. */
	@media (max-width: 1279px) {
		.search {
			width: 164px;
		}
	}

	/*
	 * 768–1023: the bar has the logo, search, five views and the status cluster
	 * to fit, so search becomes the magnifier it already is on a phone. ⌘K
	 * still opens it. The icons stay: they are what the bottom bar leads with
	 * below 768, so a view keeps its picture at every width.
	 */
	@media (max-width: 1023px) {
		/*
		 * The lockup keeps its wordmark at every width: the owner overruled the
		 * mark-only bar #67 and #68 shipped below 1024, because on a phone the
		 * site was no longer named anywhere on screen.
		 */
		.topbar {
			gap: 8px;
		}

		/*
		 * The watchlist toggle's box is 36px, the magnifier's, with 10px of it
		 * given back each side, so it holds the glyph's 16px of the row and
		 * nothing moves (#189). The press is the box's centre plus `.target`.
		 */
		.rail-toggle {
			width: 36px;
			height: 36px;
			margin-inline: -10px;
			/* Over the lockup beside it, whose mark is positioned and would
			   otherwise take the press's right-hand 6px. */
			z-index: 1;
		}

		.search {
			width: 36px;
			height: 28px;
			justify-content: center;
			padding: 0;
			flex: none;
		}

		.placeholder,
		.hotkey {
			display: none;
		}
	}

	/*
	 * Below 768 the field collapses to its magnifier rather than disappearing.
	 */
	@media (max-width: 767px) {
		/*
		 * Every control on the phone's bar is 44px drawn, not only pressed
		 * (#209): the watchlist toggle and the magnifier are 44px boxes, the
		 * lockup and the session word hold a 44px row, and "Sign in" is a
		 * 44px button (`AccountMenu`). The bar's own padding gives way to
		 * them, since each box carries its own room round its glyph.
		 */
		.topbar {
			gap: 6px;
			padding: 0 4px;
			/* The watchlist glyph on the page's left edge: its 16px sits
			   centred in the 44px box, so the box starts that much short. */
			padding-left: calc(var(--phone-gutter) - (var(--target) - 16px) / 2);
		}

		/*
		 * A bare glyph, as the watchlist toggle beside it is: the glyph is the
		 * toggle's 16px and ink; the box's own room round it is the space from
		 * the lockup.
		 */
		.search {
			width: var(--target);
			height: var(--target);
			justify-content: center;
			padding: 0;
			background: none;
			border-color: transparent;
			color: var(--ink-tertiary);
		}

		.search:hover {
			border-color: transparent;
			color: var(--ink-body);
		}

		.search :global(svg) {
			width: 16px;
			height: 16px;
		}

		.placeholder {
			display: none;
		}

		.rail-toggle {
			width: var(--target);
			height: var(--target);
			margin-inline: 0;
			background: none;
		}

		.topbar :global(.lockup) {
			height: var(--target);
		}

		.spacer {
			display: none;
		}
	}
</style>
