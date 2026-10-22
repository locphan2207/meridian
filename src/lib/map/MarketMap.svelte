<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import HeatTile from './HeatTile.svelte';
	import HeatCard from './HeatCard.svelte';
	import { mapLayout, type HeatSector } from '$lib/domain/heat';
	import type { Rect } from '$lib/domain/treemap';
	import { pctOr } from '$lib/domain/format';

	interface Props {
		sectors: HeatSector[];
		/** The box to fill, in the caller's own coordinates. */
		frame: Rect;
		onopen: (symbol: string) => void;
	}

	let { sectors, frame, onopen }: Props = $props();

	/*
	 * `$derived`, not an `$effect` writing to state.
	 *
	 * The layout is a pure function of the tree and the box it has to fill, and
	 * the box arrives from the parent's `bind:clientWidth`. So a resize is an
	 * ordinary state change and the map re-lays out on the same tick, with
	 * nothing to synchronise and no chance of a loop between size and content.
	 */
	const boxes = $derived(mapLayout(sectors, frame));

	/*
	 * The hover card, for pointers that can hover.
	 *
	 * On a phone a tap goes straight to the terminal, and a card there would be
	 * raised by the tap's focus and gone with the navigation. The query is read
	 * here rather than in `state/viewport` because it is a capability of the
	 * pointer, not a breakpoint: a touch laptop at desk width has none, a
	 * tablet with a trackpad has one.
	 */
	const canHover = new MediaQuery('(hover: hover)');

	/*
	 * Only the symbol is state, set from the tile's own pointer and focus
	 * events. The tile, its industry and its sector are looked up from the
	 * current layout, so a poll that re-prices the market while the pointer
	 * rests re-prices the card with it, and a resize moves the card with the
	 * tile.
	 */
	let active = $state<string | undefined>();

	function onhover(symbol: string, on: boolean) {
		if (on) active = symbol;
		else if (active === symbol) active = undefined;
	}

	const hovered = $derived.by(() => {
		if (!active || !canHover.current) return undefined;
		for (const sector of boxes) {
			for (const group of sector.industries) {
				const box = group.tiles.find((t) => t.tile.sym === active);
				if (box) return { box, industry: group.industry, sector: sector.sector };
			}
		}
		return undefined;
	});
</script>

<!--
	Three nested treemaps: sectors, then the industries inside each, then the
	tickers inside those. Grouping is the reading — a column of red under
	"SEMICONDUCTORS" is a sector rotation, the same tiles scattered across a flat
	map of five hundred names is noise.

	The DOM nests to match, so each level positions its children against its own
	origin and a sector can be hovered as a whole. Everything is absolutely
	positioned from one layout pass; no flexbox is involved and nothing reflows
	when a price moves.

	## The map assembles by sector, largest first

	Five hundred tiles appearing in a single frame is the least legible way to
	deliver a treemap: everything arrives at once and nothing tells the reader
	where to start. Sector blocks landing one after another on `--stagger` say the
	thing the map is actually organised around, and they say it in the order the
	treemap already sorted them — biggest weight first — so the sequence is a fact
	about the market rather than a flourish. Eleven sectors is ~550ms end to end.

	Staggering *sectors* rather than tiles is what keeps that honest. Per-tile
	delays would need a rank across five hundred names, and either the window
	stretches to something nobody waits through or the steps collapse to under a
	frame and it is a fade with extra arithmetic.

	It runs once, and the keys are what guarantee it. Every block is keyed by
	sector name and every tile by symbol, so a poll that re-prices the market
	updates the elements that already exist rather than replacing them — the
	animation has nothing to replay on. That matters more here than anywhere else
	in the product: the map repaints on the tape's own schedule, and a treemap
	that re-assembled itself every time a price moved would be exactly the
	"data moving on its own" the design rules out.
-->
{#each boxes as box, i (box.sector.name)}
	<div
		class="sector"
		style:--i={i}
		style:left="{box.rect.x}px"
		style:top="{box.rect.y}px"
		style:width="{box.rect.w}px"
		style:height="{box.rect.h}px"
	>
		{#if box.header}
			<div
				class="sector-head"
				data-small-type
				style:left="{box.header.x - box.rect.x}px"
				style:top="{box.header.y - box.rect.y}px"
				style:width="{box.header.w}px"
				style:height="{box.header.h}px"
				title="{box.sector.name} · {box.sector.count} names drawn · {pctOr(
					box.sector.pct
				)} by index weight"
			>
				<span>{box.sector.name}</span>
			</div>
		{/if}

		{#each box.industries as group (group.industry.name)}
			<div
				class="industry"
				style:left="{group.rect.x - box.rect.x}px"
				style:top="{group.rect.y - box.rect.y}px"
				style:width="{group.rect.w}px"
				style:height="{group.rect.h}px"
			>
				{#if group.header}
					<div
						class="industry-head"
						data-small-type
						style:left="{group.header.x - group.rect.x}px"
						style:top="{group.header.y - group.rect.y}px"
						style:width="{group.header.w}px"
						style:height="{group.header.h}px"
						title="{group.industry.name} · {group.industry.tiles.length} names · {pctOr(
							group.industry.pct
						)} by index weight"
					>
						<span>{group.industry.name}</span>
					</div>
				{/if}

				{#each group.tiles as tile (tile.tile.sym)}
					<HeatTile box={tile} origin={group.rect} {onopen} {onhover} />
				{/each}
			</div>
		{/each}
	</div>
{/each}

<!-- Outside the sector blocks, which clip, so it can sit over a neighbour. -->
{#if hovered}
	<HeatCard {...hovered} {frame} />
{/if}

<style>
	.sector,
	.industry {
		position: absolute;
		overflow: hidden;
	}

	/* Opacity only: the block is already at its final rectangle, and a treemap
	   whose cells slid or scaled into place would misreport the one thing its
	   geometry means. `backwards` holds it hidden through its own delay. */
	.sector {
		animation: assemble var(--dur-view) var(--ease) backwards;
		animation-delay: calc(var(--stagger) * var(--i));
	}

	@keyframes assemble {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.sector {
			animation: none;
		}
	}

	.sector-head,
	.industry-head {
		position: absolute;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		/* A header is a label, not a control: it must not eat the hover or the
		 * click meant for the tile that starts one pixel below it. */
		pointer-events: none;
	}

	/*
	 * The name is its own span so it can be truncated.
	 *
	 * `text-overflow` applies to the box the text overflows, and on a centred
	 * flex row that box is the item, not the container — so the container's own
	 * `overflow: hidden` cropped a long industry at *both* ends and left
	 * "RTMENT/SPECIALTY RETAIL ST" in the middle of the block. An inner span
	 * capped at the full width truncates at the end instead, and stays centred
	 * while it still fits.
	 */
	.sector-head span,
	.industry-head span {
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		text-transform: uppercase;
	}

	/*
	 * The block headers keep their drawn size on a phone: they are written on
	 * the scale and not on the lift, unlike every other size in the product.
	 *
	 * Their box is the treemap's, not the text's. The strip is a fixed height
	 * (`SECTOR_HEADER` and `INDUSTRY_HEADER` in `domain/heat.ts`) and the width
	 * is the sector's share of the index, so a lifted label has exactly the
	 * room it had before. At +2px "Communication Services", "Financials",
	 * "Consumer Discretionary" and "Materials" all ended in an ellipsis at
	 * 390, and a sector name cut short names no sector — the header's one job.
	 * At their own size only the narrowest block truncates, as it did before.
	 * Like the tile labels they are geometry, and `data-small-type` in the
	 * markup exempts them from the phone's 11px floor in `check:ui`.
	 */
	.sector-head {
		font-size: calc(10px * var(--type-scale));
		letter-spacing: 0.1em;
		color: var(--ink-secondary);
	}

	.industry-head {
		font-size: calc(8px * var(--type-scale));
		letter-spacing: 0.07em;
		color: var(--ink-caption);
		padding: 0 3px;
	}
</style>
