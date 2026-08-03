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

<div class="column" style:flex-grow={sector.cap / totalCap}>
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
</style>
