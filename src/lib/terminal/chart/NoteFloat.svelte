<script lang="ts">
	/**
	 * The glass surface the chart's note composer, card and list float on
	 * (`design/notes.md` §3): anchored beside the point or pin that opened it,
	 * or — opened by touch, or on a phone — the glass bottom sheet, over a
	 * scrim that closes it, moved to `<body>` so it sits above the tab bar (as
	 * the watchlist's sheet is).
	 *
	 * No entrance: it is there, as the ⌘K panel is since its animation went
	 * (§8). Esc closes it, unless something inside it already answered the key
	 * (the editor's own Esc, the delete confirm's Keep).
	 */
	import type { Snippet } from 'svelte';

	let {
		label,
		sheet,
		x,
		y,
		flip = false,
		width = 330,
		onclose,
		element = $bindable(),
		children
	}: {
		/** The surface's accessible name. */
		label: string;
		/** A bottom sheet rather than anchored. */
		sheet: boolean;
		/** The anchor, in the plot's pixels. */
		x: number;
		y: number;
		/** Open to the anchor's left, where the right would run off the plot. */
		flip?: boolean;
		width?: number;
		onclose: () => void;
		element?: HTMLElement;
		children: Snippet;
	} = $props();

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		event.preventDefault();
		onclose();
	}

	/** Moves a node to `<body>`, so the phone's sheet sits above the tab bar. */
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
</script>

{#snippet surface()}
	<div
		class="float"
		class:sheet
		class:flip
		role="dialog"
		aria-label={label}
		tabindex="-1"
		style:--x="{x}px"
		style:--y="{y}px"
		style:--w="{width}px"
		data-note-float
		bind:this={element}
		{onkeydown}
	>
		{#if sheet}<span class="grab" aria-hidden="true"></span>{/if}
		{@render children()}
	</div>
{/snippet}

{#if sheet}
	<div class="sheet-layer" data-note-layer use:portal>
		<button type="button" class="scrim" aria-label="Close" tabindex="-1" onclick={onclose}></button>
		{@render surface()}
	</div>
{:else}
	{@render surface()}
{/if}

<style>
	.float {
		position: absolute;
		z-index: 20;
		top: max(0px, calc(var(--y) - 24px));
		left: calc(var(--x) + 14px);
		width: var(--w);
		box-sizing: border-box;
		display: grid;
		gap: 8px;
		padding: 12px 14px;
		border-radius: var(--r-glass);
		background: var(--glass);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		box-shadow: var(--glass-shadow);
		color: var(--ink-body);
		font-size: var(--text-ui);
		text-align: left;
	}

	.float.flip {
		left: auto;
		right: calc(100% - var(--x) + 14px);
	}

	.float:focus {
		outline: none;
	}

	.sheet-layer {
		position: fixed;
		inset: 0;
		z-index: 25;
	}

	.scrim {
		position: absolute;
		inset: 0;
		background: var(--search-scrim);
		backdrop-filter: var(--search-scrim-blur);
		cursor: default;
	}

	/* The phone's sheet: the full width at the foot of the screen, its top
	   corners the search panel's. */
	.float.sheet {
		position: absolute;
		inset: auto 0 0 0;
		width: auto;
		max-height: 85dvh;
		overflow-y: auto;
		padding: 8px var(--phone-gutter) calc(18px + env(safe-area-inset-bottom, 0px));
		border-radius: var(--r-search) var(--r-search) 0 0;
		gap: 12px;
	}

	.grab {
		justify-self: center;
		width: 36px;
		height: 4px;
		border-radius: 2px;
		background: var(--ink-line-strong);
	}

	@media (prefers-reduced-transparency: reduce) {
		.float {
			background: var(--raised);
			backdrop-filter: none;
		}
	}
</style>
