<script lang="ts">
	import { page } from '$app/state';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
	import Logo from '$lib/ui/Logo.svelte';
	import StatusCluster from './StatusCluster.svelte';
	import { search } from '$lib/state/search.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import { WATCHLIST_ICON, destinations } from './destinations';

	const nav = $derived(destinations(selection.symbol));

	// `page` from `$app/state` is a rune-backed object — reading `page.url`
	// inside `$derived` re-runs this on every navigation, no subscription needed.
	const pathname = $derived(page.url.pathname);
</script>

<header class="topbar">
	<!-- Below 1280 the rail becomes an overlay opened from here — on a phone
	     too, so the list stays on the left where it is at every other width. -->
	{#if viewport.watchlistOverlay}
		<button
			class="rail-toggle"
			aria-label="Open watchlist"
			aria-expanded={viewport.watchlistOpen}
			onclick={() => viewport.toggleWatchlist()}
		>
			<WATCHLIST_ICON size={16} />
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
				<a
					href={item.href}
					class="nav-item"
					class:active={pathname.startsWith(item.match)}
					aria-label={item.label}
				>
					<item.icon size="1.2em" aria-hidden="true" />
					<span class="long">{item.label}</span>
					<span class="short">{item.short}</span>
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

	/* The bottom bar's icons, beside the label rather than over it. Sized in em
	 * so they track `--text-ui`, including its step up from 1600. */
	.nav-item {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: var(--text-ui);
		white-space: nowrap;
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

	.rail-toggle[aria-expanded='true'] {
		color: var(--accent-text);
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

		.hotkey {
			display: none;
		}
	}

	/*
	 * 768–1023: the bar has the logo, search, four views and the status cluster
	 * to fit, and it did not — "Market map" broke onto two lines and the cluster
	 * ran 62px past the right edge at 768, unseen because the frame clips rather
	 * than scrolls. So below 1024 the map takes the bottom bar's one word, and
	 * search becomes the magnifier it already is on a phone. ⌘K still opens it.
	 * The icons stay: they are what the bottom bar leads with below 768, so a
	 * view keeps its picture at every width. The room they need comes out of
	 * the items' padding and the bar's gaps rather than out of the glyphs.
	 */
	@media (max-width: 1023px) {
		.topbar {
			gap: 12px;
		}

		.nav-item {
			gap: 5px;
			padding: 5px 7px;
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

		/*
		 * The lockup is the mark alone wherever the type is lifted.
		 *
		 * On a phone, toggle, lockup, magnifier, status chip, countdown and
		 * avatar are 337px of fixed boxes with the lifted type, and the wordmark
		 * is 103 of them — so at 360 the bar ran 73px past its right edge and
		 * took the countdown and the account with it, unseen, because the frame
		 * clips rather than scrolls (at 360 it already clipped the avatar before
		 * the lift). From 768 to 1023 the four views are back, and with the same
		 * lift the bar ran past 768 again: the avatar was cut in half and the
		 * magnifier squeezed to 30px. Something had to go, and the chip and the
		 * countdown are the provenance disclosure and the views are the
		 * navigation. The mark is the brand's own minimum lockup, and the same
		 * 17px it is at every width.
		 */
		.topbar :global(.wordmark) {
			display: none;
		}
	}

	/* From 1600 the type is a tenth larger (`--type-scale`), and the field grows
	 * with it so the placeholder still reads whole rather than ending in "…". */
	@media (min-width: 1600px) {
		.search {
			width: 242px;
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

		/* The same 36px target as the magnifier beside it. */
		.rail-toggle {
			width: 36px;
			height: 36px;
		}
	}
</style>
