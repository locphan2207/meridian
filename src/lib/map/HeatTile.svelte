<script lang="ts">
	import { heatColor, type TileBox } from '$lib/domain/heat';
	import type { Rect } from '$lib/domain/treemap';
	import { pct, pctOr } from '$lib/domain/format';

	interface Props {
		box: TileBox;
		/** The industry block this tile is positioned inside. */
		origin: Rect;
		onopen: (symbol: string) => void;
		/** The pointer or keyboard focus arrived on this tile, or left it. */
		onhover: (symbol: string, on: boolean) => void;
	}

	let { box, origin, onopen, onhover }: Props = $props();

	/*
	 * A touch has no hover, and a tap that briefly raised the card would only
	 * flash it on the way to the terminal. Pen and mouse both count.
	 */
	const enter = (event: PointerEvent) => {
		if (event.pointerType !== 'touch') onhover(box.tile.sym, true);
	};

	const rect = $derived(box.rect);
	/* A name with no established move is drawn on the panel colour, not the
	   scale's neutral: neutral says "flat", and this says nothing. */
	const fill = $derived(box.tile.pct === undefined ? 'var(--panel)' : heatColor(box.tile.pct));
</script>

<!--
	Every tile opens, and every tile is a button.

	This used to fork on `tile.covered` — whether the symbol appeared in the
	thirteen-name fixture — so five sixths of the map rendered as inert `div`s.
	That was never a product decision; it was the shape of a fixture showing
	through. Any listed symbol is fetched the same way, so the distinction has
	nothing left to express.

	The label is sized by `tileLabel`, not by a media query: what a tile can hold
	is a fact about that tile's rectangle, and on a treemap two tiles side by side
	differ by a factor of fifty. Neither line is set under 11px, the product's
	floor (#206): a tile too small for an 11px ticker draws no label rather than
	a clipped or unreadable one — a truncated ticker is a different, real ticker.
	It is still a button, its `aria-label` still names it and its move, and the
	hover card names it for the eye.

	No `title`: the map's hover card replaces it, and lists the tile's whole
	industry where the native tooltip showed one name after a delay. The
	`aria-label` stays, and is what a screen reader hears; the card is drawn for
	the eye only.

	`data-target-exempt` (#209): a tile's area is the name's index weight, so
	it cannot grow to 44px without the map misdrawing what it measures — the
	"essential" exception of SC 2.5.8. Every name is also reachable at full
	size from search and the screener.
-->
<button
	data-target-exempt
	class="tile"
	style:left="{rect.x - origin.x}px"
	style:top="{rect.y - origin.y}px"
	style:width="{rect.w}px"
	style:height="{rect.h}px"
	style:background={fill}
	onclick={() => onopen(box.tile.sym)}
	onpointerenter={enter}
	onpointerleave={() => onhover(box.tile.sym, false)}
	onfocus={() => onhover(box.tile.sym, true)}
	onblur={() => onhover(box.tile.sym, false)}
	aria-label="{box.tile.sym}, {box.tile.pct === undefined ? 'no move' : pct(box.tile.pct)}"
>
	{#if box.label}
		<span class="sym" style:font-size="{box.label.size}px">{box.tile.sym}</span>
		{#if box.label.moveSize}
			<span class="pct" style:font-size="{box.label.moveSize}px">{pctOr(box.tile.pct)}</span>
		{/if}
	{/if}
</button>

<style>
	.tile {
		position: absolute;
		box-sizing: border-box;
		/* The hairline between two tiles is the sector's island showing through,
		 * drawn as a border rather than a gap so it cannot accumulate rounding
		 * across a row of forty tiles and leave the last one a pixel short. */
		border: 1px solid var(--raised);
		border-radius: var(--r-tile-heat);
		padding: 0 1px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 1px;
		overflow: hidden;
		line-height: 1.04;
		color: rgb(var(--ink));
		cursor: pointer;
		/* The hairline lighting up under the cursor was a hard switch, which on a
		   map you sweep across reads as flicker rather than as tracking. Only the
		   border colour moves — the tile's rectangle is the datum and must not
		   change by a pixel on hover. */
		transition: border-color var(--dur-hover) var(--ease);
	}

	.tile:hover,
	.tile:focus-visible {
		border-color: rgb(var(--ink) / 0.85);
		outline: none;
	}

	/* The border is a pointer position, not an animation: it has to keep up with
	   the cursor, and a reader who has asked for less motion still needs to see
	   which of five hundred tiles they are on. Dropped to instant rather than
	   removed. */
	/* Replay only: a frame's colour eases in over `--dur-tick`, shorter than the
	   600 ms frame so each is held still before the next. Colour, never
	   position; the live map keeps snapping (design/heatmap-replay.md, Motion). */
	:global([data-replay]) .tile {
		transition:
			border-color var(--dur-hover) var(--ease),
			background-color var(--dur-tick) var(--ease);
	}

	@media (prefers-reduced-motion: reduce) {
		.tile,
		:global([data-replay]) .tile {
			transition: none;
		}
	}

	.sym {
		font-weight: 600;
		letter-spacing: -0.01em;
		white-space: nowrap;
	}

	/* Full ink, as the ticker is: the heat scale stops at a lightness where
	   `--ink` clears 4.5:1 on every step (`domain/heat.ts`), and a dimmer move
	   would give that margin back (#194). */
	.pct {
		font-family: var(--font-num);
		white-space: nowrap;
	}
</style>
