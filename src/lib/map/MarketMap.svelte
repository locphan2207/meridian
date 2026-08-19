<script lang="ts">
	import HeatTile from './HeatTile.svelte';
	import { mapLayout, type HeatSector } from '$lib/domain/heat';
	import type { Rect } from '$lib/domain/treemap';
	import { pct } from '$lib/domain/format';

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
-->
{#each boxes as box (box.sector.name)}
	<div
		class="sector"
		style:left="{box.rect.x}px"
		style:top="{box.rect.y}px"
		style:width="{box.rect.w}px"
		style:height="{box.rect.h}px"
	>
		{#if box.header}
			<div
				class="sector-head"
				style:left="{box.header.x - box.rect.x}px"
				style:top="{box.header.y - box.rect.y}px"
				style:width="{box.header.w}px"
				style:height="{box.header.h}px"
				title="{box.sector.name} · {box.sector.count} names drawn · {pct(
					box.sector.pct
				)} cap-weighted"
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
						style:left="{group.header.x - group.rect.x}px"
						style:top="{group.header.y - group.rect.y}px"
						style:width="{group.header.w}px"
						style:height="{group.header.h}px"
						title="{group.industry.name} · {group.industry.tiles.length} names · {pct(
							group.industry.pct
						)} cap-weighted"
					>
						<span>{group.industry.name}</span>
					</div>
				{/if}

				{#each group.tiles as tile (tile.tile.sym)}
					<HeatTile box={tile} origin={group.rect} {onopen} />
				{/each}
			</div>
		{/each}
	</div>
{/each}

<style>
	.sector,
	.industry {
		position: absolute;
		overflow: hidden;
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

	.sector-head {
		font-size: var(--text-label);
		letter-spacing: 0.1em;
		color: var(--ink-secondary);
	}

	.industry-head {
		font-size: 8px;
		letter-spacing: 0.07em;
		color: var(--ink-caption);
		padding: 0 3px;
	}
</style>
