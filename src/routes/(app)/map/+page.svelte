<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import MarketMap from '$lib/map/MarketMap.svelte';
	import HeatLegend from '$lib/map/HeatLegend.svelte';
	import { heatGroups, mapSentence } from '$lib/domain/heat';
	import { MAP_NAMES } from '$lib/data/api';
	import { selection } from '$lib/state/selection.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * The page composes and derives; `MarketMap` renders.
	 *
	 * It owns the measured box because it owns the element that has one — a
	 * treemap needs a width and a height before it can place anything, and
	 * `bind:clientWidth` is how those arrive without an effect or a resize
	 * observer. Everything below is `$derived` from the tape and that box, so a
	 * resize and a price move take the same path.
	 */
	let width = $state(0);
	let height = $state(0);

	const overview = $derived(tape.overview);

	/*
	 * How many names to draw, from how much room there is to draw them in.
	 *
	 * Five hundred tiles across a desk display is about 40px a side at the tail —
	 * readable, and clickable. The same five hundred on a phone is 9px, which is
	 * neither. So the narrow viewport draws the largest names only; it is the
	 * same decision the tile labels make one level down, taken before the layout
	 * rather than after it.
	 */
	const limit = $derived(width < 640 ? 120 : width < 1024 ? 260 : MAP_NAMES);

	const sectors = $derived(heatGroups(overview, limit));
	const tileCount = $derived(sectors.reduce((sum, s) => sum + s.count, 0));
	const industryCount = $derived(sectors.reduce((sum, s) => sum + s.industries.length, 0));
	const sentence = $derived(mapSentence(overview));

	const advancing = $derived(overview?.advancing ?? 0);
	const declining = $derived(overview?.declining ?? 0);

	function onopen(symbol: string) {
		selection.select(symbol);
		goto(resolve(`/terminal/${symbol}`));
	}
</script>

<ViewHeader eyebrow="Market map" {sentence}>
	{#snippet action()}
		<HeatLegend />
	{/snippet}
</ViewHeader>

{#if sectors.length}
	<!--
		The frame is the element's own box, so the treemap fills whatever the
		shell gives it. `overflow: hidden` is belt and braces: the layout tiles
		the frame exactly and nothing should ever reach past it.
	-->
	<div class="map" bind:clientWidth={width} bind:clientHeight={height}>
		<MarketMap {sectors} frame={{ x: 0, y: 0, w: width, h: height }} {onopen} />
	</div>

	<div class="footnote">
		{tileCount} largest names by market cap · {sectors.length} sectors, {industryCount} industries ·
		breadth {advancing.toLocaleString('en-US')} up / {declining.toLocaleString('en-US')} down · area
		by market cap, colour by today's move · click a tile to load it
	</div>
{:else if tape.error}
	<ErrorPanel title="The tape is unavailable" detail={tape.error} onretry={() => tape.load(true)} />
{:else}
	<!-- Skeletons rather than spinners, per the design. -->
	<div class="loading">
		{#each Array(8) as _, i (i)}
			<Skeleton height="100%" />
		{/each}
	</div>
{/if}

<style>
	.map {
		position: relative;
		flex: 1;
		min-height: 0;
		margin: 10px 12px;
		overflow: hidden;
		/* The desk showing between tiles is the map's own grid, so the surface
		 * under it has to be the desk and not the panel. */
		background: var(--desk);
	}

	.footnote {
		flex: none;
		padding: 9px 16px 11px;
		border-top: 1px solid var(--ink-rule-soft);
		font-size: 10.5px;
		color: var(--ink-caption-dim);
	}

	.loading {
		flex: 1;
		display: flex;
		gap: 6px;
		padding: 12px;
		min-height: 0;
	}
</style>
