<script lang="ts">
	import { page } from '$app/state';
	import Moon from 'phosphor-svelte/lib/Moon';
	import Sun from 'phosphor-svelte/lib/Sun';
	import {
		NAV_ITEM_GAP_PX,
		NAV_ITEM_SIZE_PX,
		activeNavIndex,
		navAriaLabel,
		navLensOffsetPx,
		navTooltipText
	} from '$lib/domain/navRail';
	import { themeToggleLabel } from '$lib/domain/theme';
	import { plus } from '$lib/state/plus.svelte';
	import { selection } from '$lib/state/selection.svelte';
	import { theme } from '$lib/state/theme.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import { destinations } from './destinations';

	const pathname = $derived(page.url.pathname);
	const items = $derived(destinations(selection.symbol));
	const activeIndex = $derived(activeNavIndex(pathname, items));
	const lensOffset = $derived(navLensOffsetPx(activeIndex, NAV_ITEM_SIZE_PX, NAV_ITEM_GAP_PX));
	const toggleLabel = $derived(themeToggleLabel(theme.mode));
</script>

<!--
	The Liquid Glass floating vertical capsule dock on the left edge of the
	workspace from 768px up (#484, redesigned in #515, lowered in #523).

	Sits inside a recessed `--canvas` gutter separated from `WatchlistRail` by
	the 1px `--seam` gap so the active destination never visually collides with
	the watchlist's selected row. All five primary destinations sit inside a
	smoked-glass pill capsule as circular 40×40 icon controls over a single
	spring-sliding glass active lens (which hides cleanly on non-destination
	routes such as `/plus` or `/account` and snaps instantaneously under
	`prefers-reduced-motion: reduce`). A matching circular theme utility anchor
	balances the foot of the rail.

	Overflow stays visible on both the gutter and the capsule so high-contrast
	pill tooltips float cleanly to the right over the adjacent watchlist or
	drawer on `:hover` and `:focus-visible`. Where `backdrop-filter` is absent
	or `prefers-reduced-transparency: reduce` is active, surfaces fall back to
	opaque `--raised` and `--surface-active`.
-->
<nav class="nav-rail" aria-label="Primary">
	<div class="capsule">
		<span
			class="lens"
			class:hidden={activeIndex < 0}
			style:transform="translateY({lensOffset}px)"
			aria-hidden="true"
		></span>

		{#each items as item, i (item.match)}
			{@const active = i === activeIndex}
			{@const locked = plus.locked(item.feature)}
			<a
				href={item.href}
				class="item target"
				class:active
				aria-current={active ? 'page' : undefined}
				aria-label={navAriaLabel(item.label, locked)}
			>
				<span class="mark">
					<item.icon size={18} aria-hidden="true" />
					{#if locked}
						<span class="dot"><PlusChip form="dot" /></span>
					{/if}
				</span>
				<span class="tooltip" aria-hidden="true">{navTooltipText(item.label, locked)}</span>
			</a>
		{/each}
	</div>

	<button
		type="button"
		class="utility target"
		aria-label={toggleLabel}
		aria-pressed={theme.light}
		onclick={() => theme.toggle()}
	>
		<span class="mark">
			{#if theme.light}
				<Moon size={18} aria-hidden="true" />
			{:else}
				<Sun size={18} aria-hidden="true" />
			{/if}
		</span>
		<span class="tooltip" aria-hidden="true">{toggleLabel}</span>
	</button>
</nav>

<style>
	.nav-rail {
		position: relative;
		/* Above WatchlistRail, the 768–1279 drawer overlay (2) and scrim (1),
		 * and main.view; below AccountMenu (10), SearchOverlay (20) and toast (30). */
		z-index: 4;
		width: var(--nav-rail-w);
		flex: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: var(--nav-rail-pad-y) var(--nav-rail-pad-x);
		gap: var(--nav-rail-pad-y);
		background: var(--canvas);
		/* Never `overflow-y: auto` or `hidden`: CSS promotes `overflow-x` to
		 * `auto` whenever `overflow-y` is non-visible, clipping right-hand tooltips. */
		overflow: visible;
	}

	@media (max-height: 420px) {
		.nav-rail {
			padding-block: var(--nav-rail-pad-y-short);
			gap: var(--nav-rail-pad-y-short);
		}
	}

	.capsule {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: var(--nav-capsule-pad);
		gap: var(--nav-item-gap);
		border-radius: var(--r-round);
		background: var(--raised);
		box-shadow: var(--nav-capsule-shadow);
		overflow: visible;
	}

	.lens {
		position: absolute;
		top: var(--nav-capsule-pad);
		left: var(--nav-capsule-pad);
		width: var(--nav-item-size);
		height: var(--nav-item-size);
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

	.item {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		width: var(--nav-item-size);
		height: var(--nav-item-size);
		border-radius: var(--r-round);
		color: var(--ink-tertiary);
		text-decoration: none;
		overflow: visible;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.item:not(.active):hover {
		background: var(--nav-item-hover);
		color: var(--ink-body);
	}

	/* Chosen nav destination uses body ink over the sliding glass lens rather
	 * than the accent (#446 A2): cyan at rest stays reserved for the open
	 * watchlist selection and primary actions. */
	.item.active {
		color: var(--ink-body);
	}

	.utility {
		margin-top: auto;
		position: relative;
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: var(--nav-item-size);
		height: var(--nav-item-size);
		border-radius: var(--r-round);
		background: var(--raised);
		box-shadow: var(--nav-capsule-shadow);
		color: var(--ink-tertiary);
		overflow: visible;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.utility:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
		@media not (prefers-reduced-transparency: reduce) {
			.capsule,
			.utility {
				background: var(--nav-capsule-fill);
				backdrop-filter: var(--nav-glass-blur);
				-webkit-backdrop-filter: var(--nav-glass-blur);
			}

			.utility:hover {
				background: var(--nav-capsule-hover-fill);
			}

			.lens {
				background: var(--nav-lens-fill);
			}

			.tooltip {
				background: var(--nav-tooltip-fill);
				backdrop-filter: var(--nav-glass-blur);
				-webkit-backdrop-filter: var(--nav-glass-blur);
			}
		}
	}

	.item:hover,
	.item:focus-visible,
	.utility:hover,
	.utility:focus-visible {
		z-index: 3;
		color: var(--ink-body);
	}

	.item:focus-visible,
	.utility:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.mark {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
	}

	.dot {
		position: absolute;
		top: -2px;
		right: -5px;
	}

	.tooltip {
		position: absolute;
		top: 50%;
		left: calc(100% + var(--nav-tooltip-gap));
		z-index: 6;
		padding: 6px 12px;
		border-radius: var(--r-round);
		background: var(--raised);
		box-shadow: var(--nav-tooltip-shadow);
		color: var(--ink-body);
		font-family: var(--font-ui);
		font-size: var(--text-small);
		font-weight: 500;
		line-height: 1.2;
		white-space: nowrap;
		pointer-events: none;
		opacity: 0;
		visibility: hidden;
		transform: translate(-4px, -50%);
		transition:
			opacity var(--dur-hover) var(--ease),
			transform var(--dur-hover) var(--ease);
	}

	.item:hover .tooltip,
	.item:focus-visible .tooltip,
	.utility:hover .tooltip,
	.utility:focus-visible .tooltip {
		opacity: 1;
		visibility: visible;
		transform: translate(0, -50%);
	}

	@media (prefers-reduced-motion: reduce) {
		.lens,
		.item,
		.utility,
		.tooltip {
			transition: none;
		}

		.tooltip {
			transform: translate(0, -50%);
		}
	}
</style>
