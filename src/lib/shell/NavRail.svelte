<script lang="ts">
	import { page } from '$app/state';
	import { selection } from '$lib/state/selection.svelte';
	import { plus } from '$lib/state/plus.svelte';
	import PlusChip from '$lib/ui/PlusChip.svelte';
	import { destinations } from './destinations';

	const pathname = $derived(page.url.pathname);
	const items = $derived(destinations(selection.symbol));
</script>

<!--
	The 64px vertical navigation rail on the left edge of the workspace from
	1024px up (#484).

	Replaces the horizontal tab row in `TopBar`, freeing the top strip for the
	live index funds at every desktop width from 1024px and keeping all five
	destinations reachable in one glance with full, un-truncated labels.
	Driven by the shared `destinations()` list so the rail, tablet top bar and
	phone bottom dock cannot disagree about labels, icons or Plus locks.
-->
<nav class="nav-rail" aria-label="Primary">
	{#each items as item (item.href)}
		{@const active = pathname.startsWith(item.match)}
		{@const locked = plus.locked(item.feature)}
		<a
			href={item.href}
			class="item target"
			class:active
			aria-current={active ? 'page' : undefined}
			aria-label={locked ? `${item.label}, Plus` : item.label}
		>
			<span class="mark">
				<item.icon size={18} aria-hidden="true" />
				{#if locked}
					<span class="dot"><PlusChip form="dot" /></span>
				{/if}
			</span>
			<span class="label">{item.label}</span>
		</a>
	{/each}
</nav>

<style>
	.nav-rail {
		position: relative;
		z-index: 3;
		width: var(--nav-rail-w);
		flex: none;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		padding: 6px 0;
		gap: 2px;
		background: var(--panel-chrome);
		overflow-y: auto;
	}

	.item {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-height: 52px;
		padding: 8px 2px;
		color: var(--ink-tertiary);
		text-decoration: none;
		transition:
			background var(--dur-hover) var(--ease),
			color var(--dur-hover) var(--ease);
	}

	.item:hover {
		background: var(--surface-hover);
		color: var(--ink-body);
	}

	/* Left 2px cyan seam indicator over the chosen surface step: keeps AA
	   contrast well above 4.5:1 while clearly marking the active view. */
	.item.active {
		background: var(--surface-active);
		color: var(--ink-body);
		box-shadow: inset 2px 0 0 var(--accent);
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
		right: -6px;
	}

	/* Flat 11px floor (`--text-dock`) rather than the scaled ladder so all five
	   un-truncated labels (including "Screener", "Congress" and "Terminal") fit
	   comfortably inside 64px even at 1660px where `--type-scale` is 1.1. */
	.label {
		font-size: var(--text-dock);
		font-weight: 500;
		line-height: 1.2;
		text-align: center;
		white-space: nowrap;
	}
</style>
