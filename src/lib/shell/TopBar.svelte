<script lang="ts">
	import { page } from '$app/state';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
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
</script>

<header class="topbar island">
	<!-- Below 1280 the rail becomes an overlay opened from here — on a phone
	     too, so the list stays on the left where it is at every other width. -->
	{#if viewport.watchlistOverlay}
		<button
			class="rail-toggle target"
			aria-label="Open watchlist"
			aria-expanded={viewport.watchlistOpen}
			onclick={() => viewport.toggleWatchlist()}
		>
			<WATCHLIST_ICON size={16} />
		</button>
	{/if}

	<Logo size={17} wordmarkSize={14} />

	<!-- Below 768 search keeps its place beside the lockup: the phone's bar is
	     its own sub-issue of #185. From 768 it sits before the account (#203). -->
	{#if viewport.compact}
		{@render searchButton()}
	{/if}

	{#if !viewport.compact}
		<nav>
			{#each nav as item (item.href)}
				{@const locked = plus.locked(item.feature)}
				<a
					href={item.href}
					class="nav-item target"
					class:active={pathname.startsWith(item.match)}
					aria-label={locked ? `${item.label}, Plus` : item.label}
				>
					<item.icon size="1.2em" aria-hidden="true" />
					<span class="long">{item.label}</span>
					<span class="short">{item.short}</span>
					{#if locked}<span class="plus-chip"><PlusChip /></span><span class="plus-dot"><PlusChip form="dot" /></span>{/if}
				</a>
			{/each}
		</nav>
	{/if}

	<!-- From 1280 the index funds take the room the spacer held (#203). -->
	{#if viewport.watchlistOverlay}
		<div class="spacer"></div>
	{:else}
		<IndexStrip />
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
		gap: 16px;
		padding: 0 14px;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 28px;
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
		gap: 2px;
		margin-left: 4px;
	}

	/* The bottom bar's icons, beside the label rather than over it. Sized in em
	 * so they track `--text-ui`, including its step up from 1600. */
	.nav-item {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: var(--text-ui);
		white-space: nowrap;
		padding: 4px 10px;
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

	/* A Plus view the reader lacks (#359): the PLUS chip after the word from
	   1280. Below that the bar has no room to give — measured, it had none at
	   1024 or 768 before the chips, and they ran it 117px and 73px past its
	   edge — so the mark is the phone bar's dot, placed over the item's
	   corner where it takes no width from the row. */
	.plus-chip {
		display: inline-flex;
	}

	.plus-dot {
		display: none;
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
		color: var(--ink-tertiary);
		flex: none;
	}

	.rail-toggle:hover {
		color: var(--ink-body);
	}

	.rail-toggle[aria-expanded='true'] {
		color: var(--ink-body);
	}

	.short {
		display: none;
	}

	/* The search field is the first thing to go when width gets tight — the
	   hint chip goes first, since ⌘K still works without it. */
	@media (max-width: 1279px) {
		.search {
			width: 150px;
		}

		/* Five views since Congress: the items give up 2px a side. */
		.nav-item {
			padding: 4px 8px;
		}

		.plus-chip {
			display: none;
		}

		.plus-dot {
			display: block;
		}

		.hotkey {
			display: none;
		}
	}

	/*
	 * 768–1023: the bar has the logo, search, five views and the status cluster
	 * to fit, and it did not — "Market map" broke onto two lines and the cluster
	 * ran 62px past the right edge at 768, unseen because the frame clips rather
	 * than scrolls. So below 1024 the map takes the bottom bar's one word, and
	 * search becomes the magnifier it already is on a phone. ⌘K still opens it.
	 * The icons stay: they are what the bottom bar leads with below 768, so a
	 * view keeps its picture at every width. The room they need comes out of
	 * the items' padding and the bar's gaps rather than out of the glyphs.
	 */
	@media (max-width: 1023px) {
		/*
		 * The lockup keeps its wordmark at every width: the owner overruled the
		 * mark-only bar #67 and #68 shipped below 1024, because on a phone the
		 * site was no longer named anywhere on screen. The 95px it needs at
		 * 14px, the brand's floor, comes out of chrome rather than out of the
		 * navigation: this gap (12px before). The status chip and the refresh
		 * countdown that once shared the cluster are gone (November 2026 — how
		 * current a price is now sits beside the price, see `StatusCluster`).
		 * What the cluster keeps beside the avatar at every width is the
		 * session word and, outside the session, the market's close, stacked
		 * on two lines of `--text-micro` below 1280 so they fit beside the
		 * lockup and the magnifier at 360px (owner, 6 November 2026).
		 */
		.topbar {
			gap: 8px;
		}

		/*
		 * The watchlist toggle's box is 36px, the magnifier's, with 10px of it
		 * given back each side, so it holds the glyph's 16px of the row and
		 * nothing moves (#189). The press is the box's centre plus `.target`:
		 * centred on the 16px glyph alone, its 44px ran past the top bar's
		 * island at its left edge, onto the desk (#193).
		 */
		.rail-toggle {
			width: 36px;
			height: 36px;
			margin-inline: -10px;
			/* Over the lockup beside it, whose mark is positioned and would
			   otherwise take the press's right-hand 6px. */
			z-index: 1;
		}

		nav {
			gap: 0;
			margin-left: 0;
		}

		.nav-item {
			gap: 4px;
			padding: 4px 4px;
		}

		.long {
			display: none;
		}

		.short {
			display: inline;
		}

		.search {
			width: 36px;
			justify-content: center;
			padding: 0;
		}

		.placeholder,
		.hotkey {
			display: none;
		}

		/* `flex: none`, or the bar's shortfall comes out of the target: it was
		 * being squeezed to 16px wide whenever the cluster ran long. */
		.search {
			flex: none;
		}

	}

	/*
	 * 768–1023, with "After-Hours" in the cluster: still 6px past the bar after
	 * the session word and "Sign in" went to the micro size, so the items give
	 * back 1px of padding each side. The words keep their 5px gap to the icon.
	 */
	@media (min-width: 768px) and (max-width: 1023px) {
		.nav-item {
			padding-inline: 4px;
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
		/*
		 * Every control on the phone's bar is 44px drawn, not only pressed
		 * (#209): the watchlist toggle and the magnifier are 44px boxes, the
		 * lockup and the session word hold a 44px row, and "Sign in" is a
		 * 44px button (`AccountMenu`). The bar's own padding gives way to
		 * them, since each box carries its own room round its glyph.
		 */
		.topbar {
			padding: 0 4px;
			/* The watchlist glyph on the page's left edge: its 16px sits
			   centred in the 44px box, so the box starts that much short. */
			padding-left: calc(var(--phone-gutter) - (var(--target) - 16px) / 2);
		}

		/*
		 * A bare glyph, as the watchlist toggle beside it is: the field's
		 * `--raised` fill and outline drew a 44px box here, the only bordered
		 * control on the bar, butting the wordmark and the bar's rule. The
		 * glyph is the toggle's 16px and ink; the box's own room round it is
		 * the space from the lockup.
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
		}

		.topbar :global(.lockup) {
			height: var(--target);
		}

		/*
		 * Room for the session and the market's close beside the avatar
		 * (`StatusCluster`, two stacked lines): at 360 the bar was ~19px short
		 * with them. The spacer cost two gaps for nothing — the cluster holds
		 * the right edge with `margin-left: auto` — and the gaps close to 6px,
		 * which the 36px targets' own padding still reads as space.
		 */
		.topbar {
			gap: 6px;
		}

		.spacer {
			display: none;
		}
	}
</style>
