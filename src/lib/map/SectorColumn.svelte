<script lang="ts">
	import HeatTile from './HeatTile.svelte';
	import { pct, direction } from '$lib/domain/format';
	import type { HeatSector } from '$lib/domain/heat';

	interface Props {
		sector: HeatSector;
		/** Total universe cap, so columns can be weighted against each other. */
		totalCap: number;
		onopen: (symbol: string) => void;
	}

	let { sector, totalCap, onopen }: Props = $props();
</script>

<!--
	`--tiles` is the tile count, not a size.

	It exists for the phone layout, where the sectors stack and each one has to
	claim a height of its own. CSS cannot count children, so the number crosses
	into the stylesheet here and `SectorColumn`'s media query turns it into a
	height — enough rows that every tile clears its 20px minimum, which is what
	keeps the stack from overlapping.
-->
<div class="column" style:flex-grow={sector.cap / totalCap} style:--tiles={sector.tiles.length}>
	<div class="head">
		<span class="name">{sector.name}</span>
		<span class="pct" data-dir={direction(sector.pct)}>{pct(sector.pct)}</span>
	</div>

	<div class="tiles">
		{#each sector.tiles as tile (tile.sym)}
			<HeatTile {tile} {onopen} />
		{/each}
	</div>
</div>

<style>
	.column {
		flex-basis: 0;
		min-width: 96px;
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-height: 0;
	}

	.head {
		flex: none;
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 6px;
	}

	.name {
		font-size: var(--text-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-tertiary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.pct {
		font-size: var(--text-label);
		white-space: nowrap;
	}

	[data-dir='up'] {
		color: var(--up);
	}

	[data-dir='down'] {
		color: var(--down);
	}

	.tiles {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-height: 0;
	}

	/*
	 * Below 1024 the map stacks, and a stacked column cannot keep sizing itself
	 * by market cap the way it does across the top of a desk display.
	 *
	 * The page switches `.map` to `flex-direction: column` there, which left
	 * `flex-basis: 0` and `flex-grow: cap/total` splitting the *height* between
	 * twelve sectors instead of the width: Technology got about thirty pixels
	 * for twenty tiles, each tile held its 20px minimum, and the overflow drew
	 * straight through the sector below it. The symbols in the shot overlapped
	 * their own sector headings.
	 *
	 * So here each sector takes a height from its tile count and the page
	 * scrolls. Cap still decides the split *within* a sector — the biggest name
	 * is still the biggest tile — and 26px a row leaves the smallest ones above
	 * their minimum, which is what removes the overlap rather than hiding it.
	 */
	@media (max-width: 1023px) {
		.column {
			flex: none;
		}

		.tiles {
			flex: none;
			height: calc(var(--tiles) * 26px);
		}
	}
</style>
