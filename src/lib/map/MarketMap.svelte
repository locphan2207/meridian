<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import HeatTile from './HeatTile.svelte';
	import HeatCard from './HeatCard.svelte';
	import { mapLayout, type HeatSector } from '$lib/domain/heat';
	import type { Rect } from '$lib/domain/treemap';
	import { pctOr } from '$lib/domain/format';

	/* Flat is neither colour, and a sector with no established move is a dash. */
	const tone = (move: number | undefined) =>
		move === undefined ? undefined : move > 0 ? 'up' : move < 0 ? 'down' : undefined;

	interface Props {
		sectors: HeatSector[];
		/** The box to fill, in the caller's own coordinates. */
		frame: Rect;
		/** Optional focused sector name from the breadth ribbon; dims other sectors. */
		focusedSector?: string;
		onopen: (symbol: string) => void;
		/** Fired whenever pointer hover or keyboard focus moves onto or off a tile. */
		oninspect?: (symbol: string | undefined) => void;
	}

	let { sectors, frame, focusedSector, onopen, oninspect }: Props = $props();

	/*
	 * The size the sector header is set at — `--text-small`, which the touch
	 * lift raises to 13px under 1024 and the type scale to 13.2px from 1600
	 * (`tokens.css`) — so `sectorHeader` gives up the move before the name is
	 * cut. The breakpoints are the tokens', read as queries because a layout
	 * function cannot read a custom property.
	 */
	const lifted = new MediaQuery('(max-width: 1023px)');
	const scaled = new MediaQuery('(min-width: 1600px)');
	const headPx = $derived(lifted.current ? 13 : scaled.current ? 13.2 : 12);

	/*
	 * `$derived`, not an `$effect` writing to state.
	 *
	 * The layout is a pure function of the tree and the box it has to fill, and
	 * the box arrives from the parent's `bind:clientWidth`. So a resize is an
	 * ordinary state change and the map re-lays out on the same tick, with
	 * nothing to synchronise and no chance of a loop between size and content.
	 */
	const boxes = $derived(mapLayout(sectors, frame, headPx));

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
		oninspect?.(active);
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
	tickers inside those. Grouping is the reading — a run of red among the
	semiconductors is a sector rotation, the same tiles scattered across a flat
	map of five hundred names is noise.

	Each sector is an island (#206): a raised card behind its tiles, its name and
	move across the top, 6px of the panel between it and the next. An industry is
	a cluster of tiles with no strip of its own — the strips were 8px type and
	mostly cut short — so the clustering is kept and the hover card names it.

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
	{@const focus = focusedSector ? (box.sector.name === focusedSector ? 'active' : 'dim') : undefined}
	<div
		class="sector"
		data-sector={box.sector.name}
		data-focus={focus}
		style:--i={i}
		style:left="{box.rect.x}px"
		style:top="{box.rect.y}px"
		style:width="{box.rect.w}px"
		style:height="{box.rect.h}px"
	>
		{#if box.header}
			<div
				class="sector-head"
				style:height="{box.header.rect.h}px"
				title="{box.sector.name} · {box.sector.count} names drawn · {pctOr(
					box.sector.pct
				)} by index weight"
			>
				<span class="sector-name">{box.sector.name}</span>
				{#if box.header.move}
					<span class="sector-move" data-tone={tone(box.sector.pct)}>{pctOr(box.sector.pct)}</span>
				{/if}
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

	/* The island: a card on the map's panel, as every group of related content
	 * inside an island is (#193). Its surface is also the seam between two
	 * tiles and, twice as wide, between two industries. */
	.sector {
		background: var(--raised);
		border-radius: var(--r-control);
		transition:
			opacity var(--dur-hover) var(--ease),
			box-shadow var(--dur-hover) var(--ease);
	}

	/* Sector focus (#494): pressing an ETF pill in the breadth ribbon dims the
	 * rest of the tape and outlines the focused sector in the chrome accent. */
	.sector[data-focus='dim'] {
		opacity: 0.28;
	}

	.sector[data-focus='active'] {
		box-shadow: 0 0 0 1.5px var(--accent);
		z-index: 1;
	}

	.sector[data-focus='active'] .sector-head {
		color: var(--accent-text);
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
			transition: none;
		}
	}

	/*
	 * The board's header (#206): 12px semibold, sentence case as State Street
	 * writes it, and the move in the figure face and the gain or loss text
	 * tone where `sectorHeader` found room for it. Its box is the treemap's,
	 * not the text's — `SECTOR_HEADER` tall, the island's width — so the name
	 * ellipsises at its end and the move never does.
	 *
	 * A label, not a control: it must not eat the hover or the click meant for
	 * the tile that starts one pixel below it.
	 */
	.sector-head {
		position: absolute;
		left: 0;
		top: 0;
		right: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 0 8px;
		white-space: nowrap;
		pointer-events: none;
		font-size: var(--text-small);
		font-weight: 600;
		color: var(--ink-body);
	}

	.sector-name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.sector-move {
		flex: none;
		font-family: var(--font-num);
		font-weight: 400;
		color: var(--ink-secondary);
	}

	.sector-move[data-tone='up'] {
		color: var(--up-text);
	}

	.sector-move[data-tone='down'] {
		color: var(--down-text);
	}
</style>
