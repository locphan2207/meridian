<script lang="ts">
	import { goto } from '$app/navigation';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import SectorColumn from '$lib/map/SectorColumn.svelte';
	import { heatColor, heatGroups, mapSentence } from '$lib/domain/heat';
	import { selection } from '$lib/state/selection.svelte';

	const sectors = heatGroups();
	const totalCap = sectors.reduce((sum, s) => sum + s.cap, 0);
	const tileCount = sectors.reduce((sum, s) => sum + s.tiles.length, 0);
	const sentence = mapSentence(sectors);

	// The ±3% legend is the heat scale itself, sampled.
	const legend = Array.from({ length: 21 }, (_, i) => heatColor(-3 + (i * 6) / 20)).join(', ');

	function onopen(symbol: string) {
		selection.select(symbol);
		goto(`/terminal/${symbol}`);
	}
</script>

<ViewHeader eyebrow="Market map" {sentence}>
	{#snippet action()}
		<div class="legend">
			<span class="bound">−3%</span>
			<span class="ramp" style:background="linear-gradient(90deg, {legend})"></span>
			<span class="bound">+3%</span>
		</div>
	{/snippet}
</ViewHeader>

<div class="map">
	{#each sectors as sector (sector.name)}
		<SectorColumn {sector} {totalCap} {onopen} />
	{/each}
</div>

<div class="footnote">
	{tileCount} large caps · {sectors.length} sectors · tile size by market cap · colour by today's move
	· outlined tiles are covered by the terminal — click one to load it
</div>

<style>
	.map {
		flex: 1;
		min-height: 0;
		display: flex;
		gap: 5px;
		padding: 14px 16px 16px;
		overflow: hidden;
	}

	.legend {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 3px;
	}

	.bound {
		font-size: var(--text-label);
		color: var(--ink-caption-dim);
	}

	.ramp {
		width: 190px;
		height: 6px;
		border-radius: 3px;
		display: block;
	}

	.footnote {
		flex: none;
		padding: 9px 16px 11px;
		border-top: 1px solid var(--ink-rule-soft);
		font-size: 10.5px;
		color: var(--ink-caption-dim);
	}

	/* Below 768 the map scrolls sectors vertically instead of packing columns. */
	@media (max-width: 767px) {
		.map {
			flex-direction: column;
			overflow-y: auto;
			gap: 14px;
		}
	}
</style>
