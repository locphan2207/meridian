<script lang="ts">
	import { heatColor, type HeatTile } from '$lib/domain/heat';
	import { pct } from '$lib/domain/format';

	interface Props {
		tile: HeatTile;
		onopen: (symbol: string) => void;
	}

	let { tile, onopen }: Props = $props();

	// Only tiles holding more than 11% of their sector have room for a number.
	const showPct = $derived(tile.share > 0.11);
	const fill = $derived(heatColor(tile.pct));
</script>

{#snippet body()}
	<span class="sym">{tile.sym}</span>
	{#if showPct}
		<span class="pct">{pct(tile.pct)}</span>
	{/if}
{/snippet}

<!--
	Every tile opens now.

	This used to fork on `tile.covered` — whether the symbol appeared in the
	thirteen-name fixture — so five sixths of the map rendered as inert `div`s
	with no hairline. That was never a product decision; it was the shape of a
	fixture showing through. Any listed symbol is fetched the same way, so the
	distinction has nothing left to express.
-->
<button
	class="tile covered"
	style:flex-grow={Math.max(tile.share, 0.05)}
	style:background={fill}
	onclick={() => onopen(tile.sym)}
	title="{tile.name || tile.sym} · {pct(tile.pct)} — open in terminal"
>
	{@render body()}
</button>

<style>
	.tile {
		flex-basis: 0;
		min-height: 20px;
		border-radius: var(--r-tile-heat);
		padding: 4px 7px;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		/* Labels sit on the tile's vertical centre, as in the reference. */
		justify-content: center;
		overflow: hidden;
		text-align: left;
	}

	.covered {
		box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.1);
		cursor: pointer;
	}

	.covered:hover {
		box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.35);
	}

	.sym {
		font-size: var(--text-ui);
		font-weight: 600;
		line-height: 1.15;
		white-space: nowrap;
	}

	.pct {
		font-size: 11px;
		color: rgb(var(--ink) / 0.82);
		line-height: 1.2;
	}
</style>
