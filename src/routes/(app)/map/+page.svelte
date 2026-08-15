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

	/*
	 * Twelve columns hold a 96px minimum, so the packed layout needs about
	 * 1240px. Below that it was overflowing a container with `overflow: hidden`
	 * — the last sectors were drawn outside the frame and simply not there, with
	 * no scrollbar to reach them. A portrait iPad lost five of twelve.
	 *
	 * So: stack below 1024, where a column of full-width sectors reads better
	 * than a squeezed treemap anyway, and let the packed layout scroll sideways
	 * between 1024 and its natural width rather than cropping itself.
	 */
	@media (min-width: 1024px) {
		.map {
			overflow-x: auto;
		}
	}

	@media (max-width: 1023px) {
		.map {
			flex-direction: column;
			overflow-y: auto;
			gap: 14px;
		}
	}

	/* A portrait tablet has width for two sectors abreast, which halves the
	 * scroll and keeps a tile from stretching to 800px of nothing. */
	@media (min-width: 640px) and (max-width: 1023px) {
		.map {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			/* `start`, not the default `stretch`: a stretched item takes the row's
			 * height, and `.column` carries `min-height: 0` from the packed
			 * layout, so its tiles drew straight through the sector below it —
			 * the same overlap the phone had, arriving by a different route. */
			align-items: start;
			align-content: start;
			/* The container has a definite height, which left the auto rows sharing
			 * it six ways at 150px each while the sectors stood 330px tall — every
			 * one of them drawing through the row below. The rows take their
			 * height from the sectors, and the container scrolls. */
			grid-auto-rows: max-content;
			gap: 14px 16px;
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
