<script lang="ts">
	import { page } from '$app/state';
	import {
		DOCK_ITEM_GAP_PX,
		DOCK_ITEM_SIZE_PX,
		activeNavIndex,
		navAriaLabel,
		navLensOffsetPx
	} from '$lib/domain/navRail';
	import { plus } from '$lib/state/plus.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import { destinations } from './destinations';

	const pathname = $derived(page.url.pathname);
	const items = $derived(destinations(selection.symbol));
	const activeIndex = $derived(activeNavIndex(pathname, items));
	const lensOffset = $derived(navLensOffsetPx(activeIndex, DOCK_ITEM_SIZE_PX, DOCK_ITEM_GAP_PX));
</script>

<!--
	Below 768 the primary navigation becomes this centered floating horizontal
	Liquid Glass pill capsule — the exact horizontal twin of desktop `NavRail`
	(#209, redesigned in #521 to match #515).

	All five primary destinations sit inside a smoked-glass pill as circular
	44×44 icon touch targets over a single spring-sliding glass active lens
	(which hides cleanly on non-destination routes such as `/plus` or `/account`
	and snaps instantaneously under `prefers-reduced-motion: reduce`). Behind
	the capsule, a `pointer-events: none` bottom fade skirt dissolves scrolled
	content smoothly into `--panel` so card text never peeks harshly underneath
	the floating corners. Each view's scroller ends `--dock-clear` lower so its
	last row clears the dock and safe-area home indicator. Where
	`backdrop-filter` is absent or `prefers-reduced-transparency: reduce` is
	active, the capsule and lens fall back to opaque `--raised` and
	`--surface-active`.

	A Plus view the reader lacks — Macro, Congress — carries an accent dot at
	its icon's shoulder (#359), and appends ", Plus" to its `aria-label`.
	Entitled, and while billing is off, there is none.

	The watchlist is not a tab. It is the toggle before the logo in the top bar,
	as it is from 1024 to 1279: on the left, where the rail is at desk width, and
	out of a bar whose tabs replace the view rather than open over it.
-->
<div class="dock-skirt" aria-hidden="true"></div>

<nav class="bottom-tabs" aria-label="Primary">
	<span
		class="lens"
		class:hidden={activeIndex < 0}
		style:transform="translateX({lensOffset}px)"
		aria-hidden="true"
	></span>

	{#each items as item, i (item.match)}
		{@const active = i === activeIndex}
		{@const locked = plus.locked(item.feature)}
		<a
			href={item.href}
			class="item"
			class:active
			aria-current={active ? 'page' : undefined}
			aria-label={navAriaLabel(item.label, locked)}
		>
			<span class="mark">
				<item.icon size={20} aria-hidden="true" />
				{#if locked}
					<span class="dot"><PlusChip form="dot" /></span>
				{/if}
			</span>
		</a>
	{/each}
</nav>

<style>
	.dock-skirt {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		/* Sits behind the floating capsule (5) and above the workspace / watchlist
		 * overlay (2), dissolving scrolled rows into `--panel` so nothing peeks
		 * harshly beneath the rounded pill corners. */
		z-index: 4;
		height: var(--dock-skirt-h);
		background: var(--dock-skirt-fill);
		pointer-events: none;
	}

	.bottom-tabs {
		position: absolute;
		left: 0;
		right: 0;
		bottom: calc(var(--dock-inset) + env(safe-area-inset-bottom));
		width: max-content;
		max-width: calc(100% - 2 * var(--dock-inset));
		margin-inline: auto;
		/* Over the views, bottom skirt and watchlist overlay; under the account
		 * menu (10), search panel (20) and share sheet / toast (30). */
		z-index: 5;
		height: var(--dock-h);
		display: flex;
		align-items: center;
		padding: var(--dock-capsule-pad);
		gap: var(--dock-item-gap);
		border-radius: var(--r-dock);
		background: var(--raised);
		box-shadow: var(--dock-shadow);
	}

	.lens {
		position: absolute;
		top: var(--dock-capsule-pad);
		left: var(--dock-capsule-pad);
		width: var(--dock-item-size);
		height: var(--dock-item-size);
		border-radius: var(--r-round);
		background: var(--surface-active);
		box-shadow: var(--nav-lens-shadow);
		pointer-events: none;
		transition:
			transform var(--dur-nav-lens) var(--ease-nav-spring),
			opacity var(--dur-hover) var(--ease);
	}

	.lens.hidden {
		opacity: 0;
	}

	@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
		@media not (prefers-reduced-transparency: reduce) {
			.bottom-tabs {
				background: var(--dock-fill);
				backdrop-filter: var(--dock-blur);
				-webkit-backdrop-filter: var(--dock-blur);
			}

			.lens {
				background: var(--nav-lens-fill);
			}
		}
	}

	.item {
		position: relative;
		z-index: 1;
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: var(--dock-item-size);
		height: var(--dock-item-size);
		border-radius: var(--r-round);
		color: var(--ink-tertiary);
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.item:not(.active):hover {
		background: var(--nav-item-hover);
		color: var(--ink-body);
	}

	/* Chosen nav destination uses body ink over the sliding glass lens rather
	 * than the accent (#446 A2): cyan stays reserved for primary actions and
	 * active selection. */
	.item.active {
		color: var(--ink-body);
	}

	.item:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
		color: var(--ink-body);
	}

	.mark {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
	}

	/* A Plus view the reader lacks (#359): an accent dot at the icon's
	 * upper-right shoulder inside the circular target. */
	.dot {
		position: absolute;
		top: -2px;
		right: -5px;
	}

	@media (prefers-reduced-motion: reduce) {
		.lens,
		.item {
			transition: none;
		}
	}
</style>
