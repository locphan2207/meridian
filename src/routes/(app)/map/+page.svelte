<script lang="ts">
	import { goto } from '$app/navigation';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import MarketMap from '$lib/map/MarketMap.svelte';
	import HeatLegend from '$lib/map/HeatLegend.svelte';
	import { heatGroups, mapSentence } from '$lib/domain/heat';
	import { moveBasis, sessionTag } from '$lib/domain/session';
	import { MAP_NAMES } from '$lib/data/api';
	import { selection } from '$lib/state/selection.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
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

	/**
	 * The treemap's canvas height on a phone, where it scrolls.
	 *
	 * At desk widths the map fills the box the shell gives it and the whole tape
	 * is one glance, which is what a treemap is for. A phone cannot have both:
	 * 366×578 is every name the map draws, at a tail nothing can read. So the
	 * narrow layout takes the other side of the trade deliberately — the canvas
	 * is taller than the viewport and the view scrolls, which roughly doubles
	 * every tile.
	 *
	 * What that gives up is the glance, and the sentence above the map is why it
	 * is payable: "the tape is mixed, technology leads and health care lags" is
	 * the breadth reading in words, already on screen before a tile is drawn.
	 *
	 * A number rather than a token because `MarketMap` needs it as one — the
	 * frame is computed, not styled.
	 */
	const PHONE_MAP_H = 980;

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

	/*
	 * What the colours measure. Before the open and after the close the tape's
	 * moves run from the last close, so "today's move" would caption a day
	 * that has not started — see `domain/session.ts`. Nothing changes during
	 * the session itself, when there is no tag and the basis is the day.
	 */
	const tag = $derived(sessionTag(overview?.session));
	const basis = $derived(moveBasis(overview?.session));

	/**
	 * The box the treemap actually lays out into.
	 *
	 * On a phone this is the fixed canvas above and the container scrolls; at
	 * desk widths it is the container's own measured height and nothing does.
	 * Either way it is a plain `$derived` off the measured box, so a resize and
	 * a price move still take the same path.
	 */
	const canvasHeight = $derived(viewport.compact ? PHONE_MAP_H : height);

	function onopen(symbol: string) {
		selection.select(symbol);
		goto(`/terminal/${symbol}`);
	}
</script>

<ViewHeader eyebrow={tag ? `Market map · ${tag}` : 'Market map'} {sentence}>
	{#snippet action()}
		<HeatLegend />
	{/snippet}
</ViewHeader>

{#if sectors.length}
	<!--
		One caption, two homes. Pinned under the map at desk width, where the map
		fills its box and the note is the last line of a static view; inside the
		scroller on a phone, after the treemap, because there it is a note about
		something you have just finished scrolling through rather than a label
		fixed over the top of it.

		A snippet rather than the same markup twice — the text is the thing that
		must not drift, and `viewport.compact` is the flag for a genuine change
		of markup, which this is.
	-->
	{#snippet caption()}
		<p class="footnote">
			{tileCount} largest names by market cap · {sectors.length} sectors, {industryCount} industries
			· breadth {advancing.toLocaleString('en-US')} up / {declining.toLocaleString('en-US')} down ·
			area by market cap, colour by {basis} · {viewport.compact ? 'tap' : 'click'} a tile to load
			it
		</p>
	{/snippet}

	<!--
		The frame is the canvas's box, not the scroller's. At desk width the two
		are the same and nothing scrolls; on a phone the canvas is taller than
		the scroller by design — see `PHONE_MAP_H`.
	-->
	<div class="map" bind:clientWidth={width} bind:clientHeight={height}>
		<div class="canvas" style:height="{canvasHeight}px">
			<MarketMap {sectors} frame={{ x: 0, y: 0, w: width, h: canvasHeight }} {onopen} />
		</div>

		{#if viewport.compact}{@render caption()}{/if}
	</div>

	{#if !viewport.compact}{@render caption()}{/if}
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
		flex: 1;
		min-height: 0;
		margin: 10px 12px;
		overflow: hidden;
	}

	/*
	 * The positioned ancestor the tiles lay out against, and the element whose
	 * height decides the treemap's aspect. `position: relative` used to sit on
	 * `.map`; it has to be here now, because on a phone `.map` is the scroller
	 * and this is the thing being scrolled.
	 */
	.canvas {
		position: relative;
		/* The desk showing between tiles is the map's own grid, so the surface
		 * under it has to be the desk and not the panel. */
		background: var(--desk);
	}

	.footnote {
		flex: none;
		margin: 0;
		padding: 9px 16px 11px;
		border-top: 1px solid var(--ink-rule-soft);
		font-size: var(--text-caption);
		color: var(--ink-caption-dim);
	}

	/*
	 * The phone: the map scrolls and takes its caption with it.
	 *
	 * `overflow-x` is stated rather than left to `overflow-y` alone, which would
	 * compute it to `auto` and quietly grant sideways scrolling — the trap the
	 * `phone` suite in `check:ui` exists to catch. The canvas is laid out to the
	 * scroller's own measured width, so there is nothing to reach sideways for.
	 */
	@media (max-width: 767px) {
		.map {
			margin: 6px 12px 0;
			overflow-y: auto;
			overflow-x: hidden;
		}

		/* Inside the scroller it is the end of the content, not a rule under a
		 * panel — and it keeps the canvas's left edge rather than the view's. */
		.footnote {
			padding: 9px 2px 14px;
			border-top: none;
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
