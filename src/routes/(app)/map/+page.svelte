<script lang="ts">
	import { goto } from '$app/navigation';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import SectorColumn from '$lib/map/SectorColumn.svelte';
	import { heatColor, heatGroups, mapSentence } from '$lib/domain/heat';
	import { selection } from '$lib/state/selection.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';

	/*
	 * `$derived`, not a plain `const`.
	 *
	 * This was `const sectors = heatGroups()` — evaluated once at mount, reading
	 * a module-level constant. The map therefore could not update, ever, which
	 * was invisible while its data was a literal and would be a live bug now. The
	 * shell starts the tape polling; these re-derive as it refreshes.
	 */
	const overview = $derived(tape.overview);
	const sectors = $derived(heatGroups(overview));
	const totalCap = $derived(sectors.reduce((sum, s) => sum + s.cap, 0));
	const tileCount = $derived(sectors.reduce((sum, s) => sum + s.tiles.length, 0));
	const sentence = $derived(mapSentence(overview));

	const advancing = $derived(overview?.advancing ?? 0);
	const declining = $derived(overview?.declining ?? 0);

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

{#if sectors.length}
	<div class="map">
		{#each sectors as sector (sector.name)}
			<SectorColumn {sector} {totalCap} {onopen} />
		{/each}
	</div>

	<div class="footnote">
		{tileCount} names across {sectors.length} sectors · breadth {advancing.toLocaleString('en-US')}
		up / {declining.toLocaleString('en-US')} down · tile size by market cap · colour by today's move ·
		click a tile to load it
	</div>
{:else if tape.error}
	<ErrorPanel title="The tape is unavailable" detail={tape.error} onretry={() => tape.load(true)} />
{:else}
	<!-- Skeletons rather than spinners, per the design. The map had nothing to
	     load before, which is why these components sat unused. -->
	<div class="loading">
		{#each Array(8) as _, i (i)}
			<Skeleton height="100%" />
		{/each}
	</div>
{/if}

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

	.loading {
		flex: 1;
		display: flex;
		gap: 6px;
		padding: 12px;
		min-height: 0;
	}
</style>
