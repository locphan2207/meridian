<script lang="ts">
	import { viewTitle } from '$lib/domain/pageHead';
	import { onDestroy, untrack } from 'svelte';
	import { goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import ReplayBar from '$lib/map/ReplayBar.svelte';
	import { movesAt, playingSentence, replayBasis, replayTag } from '$lib/domain/mapReplay';
	import { replay } from '$lib/state/replay.svelte';
	import ViewHeader from '$lib/ui/ViewHeader.svelte';
	import ViewScroll from '$lib/ui/ViewScroll.svelte';
	import MarketMap from '$lib/map/MarketMap.svelte';
	import HeatLegend from '$lib/map/HeatLegend.svelte';
	import SectorBreadthRibbon from '$lib/map/SectorBreadthRibbon.svelte';
	import TileReadoutBar from '$lib/map/TileReadoutBar.svelte';
	import { breadthRemainder, heatGroups, mapSentence, overlayMoves } from '$lib/domain/heat';
	import {
		breadthSummary,
		findTileReadout,
		resolveFocusedSector,
		sectorBreadthItems,
		toggleFocusedSector
	} from '$lib/domain/mapBreadth';
	import { closeBasis, closeTag } from '$lib/domain/session';
	import { monthDay } from '$lib/domain/format';
	import { MAP_UNIVERSE } from '$lib/data/api';
	import { selection } from '$lib/state/selection.svelte';
	import { metrics } from '$lib/state/metrics.svelte';
	import { tape } from '$lib/state/tape.svelte';
	import { viewport } from '$lib/state/viewport.svelte';
	import ErrorPanel from '$lib/ui/ErrorPanel.svelte';
	import Skeleton from '$lib/ui/Skeleton.svelte';
	import { MapCard, ShareButton } from '$lib/share';
	import { MAP_LINK } from '$lib/domain/mapCard';
	import { indexFunds } from '$lib/state/indexFunds.svelte';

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

	const live = $derived(tape.overview);

	/*
	 * Replay (`design/heatmap-replay.md`): the address carries the session and
	 * the frame, so a link opens on the frame. Two effects, both the first job
	 * an effect has here — syncing an outside system: the address into state on
	 * every navigation, and state back into the address as the reader plays,
	 * steps or picks a session. `replaceState` rather than `goto`: a frame is
	 * not a page, and Back should leave the map, not rewind the film.
	 */
	$effect(() => {
		const params = page.url.searchParams;
		untrack(() => replay.fromUrl(params));
	});

	$effect(() => {
		const search = replay.search;
		untrack(() => {
			if (page.url.search !== search) replaceState(`${page.url.pathname}${search}`, page.state);
		});
	});

	// The page starts the loads; `load` is TTL-gated, so this reruns freely.
	$effect(() => {
		void replay.open;
		void replay.entry;
		untrack(() => replay.load());
	});

	onDestroy(() => replay.pause());

	/*
	 * In replay the map is today's members and weights with one frame's moves
	 * overlaid, and the sectors and breadth reduced again by the same function
	 * the server reduces the live map with (`overlayMoves`, `reduceTape`). The
	 * layout is the same tree, so no tile moves; until the frames land the live
	 * map stays as it is.
	 */
	const frame = $derived(replay.open ? replay.replay : undefined);
	const overview = $derived(live && frame ? overlayMoves(live, movesAt(frame, replay.index)) : live);

	/*
	 * How many names to draw, from how much room there is to draw them in.
	 *
	 * The whole index across a desk display is about 40px a side at the tail —
	 * readable, and clickable. The same five hundred on a phone is 9px, which is
	 * neither. So the narrow viewport draws the largest names only; it is the
	 * same decision the tile labels make one level down, taken before the layout
	 * rather than after it.
	 */
	const limit = $derived(width < 640 ? 120 : width < 1024 ? 260 : Infinity);

	const sectors = $derived(heatGroups(overview, limit));
	const tileCount = $derived(sectors.reduce((sum, s) => sum + s.count, 0));
	// While playing the sentence holds one line rather than rewriting itself 26
	// times in sixteen seconds; paused or scrubbed, it describes the frame (decision 8).
	const sentence = $derived(frame && replay.playing ? playingSentence(frame.date) : mapSentence(overview));

	/*
	 * Sector breadth ribbon & docked tile readout (#494). Both derive from
	 * `overview` (live or replay-overlaid) so replay frames update every pill,
	 * breadth count, and inspected tile in lockstep with the treemap.
	 */
	const breadth = $derived(breadthSummary(overview));
	const sectorRibbon = $derived(sectorBreadthItems(overview));
	const ribbonPending = $derived(!overview && !tape.error);
	const showRibbon = $derived(ribbonPending || sectorRibbon.length > 0);

	let rawFocusedSector = $state<string | undefined>(undefined);
	const focusedSector = $derived(resolveFocusedSector(rawFocusedSector, sectors));
	const focusedSectorItem = $derived(
		focusedSector ? sectorRibbon.find((s) => s.name === focusedSector) : undefined
	);

	let inspectedSymbol = $state<string | undefined>(undefined);
	const inspectedReadout = $derived(findTileReadout(overview, inspectedSymbol));

	function onfocussector(sector: string | undefined) {
		rawFocusedSector = toggleFocusedSector(focusedSector, sector);
	}

	function oninspect(symbol: string | undefined) {
		inspectedSymbol = symbol;
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !focusedSector || shareOpen || event.defaultPrevented) return;
		if (document.querySelector('[role="dialog"]')) return;
		rawFocusedSector = undefined;
	}

	const members = $derived(overview?.sectors.reduce((sum, s) => sum + s.names.length, 0) ?? 0);
	const advancing = $derived(overview?.advancing ?? 0);
	const declining = $derived(overview?.declining ?? 0);
	const unpriced = $derived(overview?.unpriced ?? 0);
	// What breadth leaves out, and which names: the footer says it in words and
	// a title lists the symbols, so 503 members and 79 + 423 meet.
	const remainder = $derived(
		breadthRemainder({ unchanged: overview?.unchanged, unpriced })
	);
	const remainderNames = $derived(
		(overview?.sectors ?? [])
			.flatMap((s) => s.names)
			.filter((n) => n.pct === undefined || n.pct === 0)
			.map((n) => n.symbol)
			.join(', ')
	);

	/*
	 * What the colours measure: the regular session's move, at every hour.
	 * During the session that is today's and nothing is added; outside it the
	 * eyebrow names the completed session the colours belong to — see
	 * `domain/session.ts`.
	 */
	const tag = $derived(closeTag(overview?.session, overview?.lastSession));
	const basis = $derived(closeBasis(overview?.session, overview?.lastSession));
	const eyebrow = $derived(
		// The replay's tag only once its frames are drawn: until then (or when the
		// store failed) the colours on screen are still the live map's.
		['Market map', MAP_UNIVERSE, frame ? replayTag(frame.date) : tag]
			.filter(Boolean)
			.join(' · ')
	);

	/**
	 * The box the treemap actually lays out into.
	 *
	 * On a phone this is the fixed canvas above and the container scrolls; at
	 * desk widths it is the container's own measured height and nothing does.
	 * Either way it is a plain `$derived` off the measured box, so a resize and
	 * a price move still take the same path.
	 */
	const canvasHeight = $derived(viewport.compact ? PHONE_MAP_H : height);

	/*
	 * Share (#271): the live map, never a replayed frame — `live`, not
	 * `overview` — so the button is off while Replay plays. The card's foot
	 * names the four index funds, which the top bar only holds from 1280, so
	 * the panel holds them on the poll for as long as it is open.
	 */
	let shareOpen = $state(false);
	const SHARE_OWNER = 'map-share';
	$effect(() => {
		if (!shareOpen) return;
		indexFunds.hold(SHARE_OWNER);
		return () => indexFunds.release(SHARE_OWNER);
	});
	const fundsIn = $derived(indexFunds.failed || indexFunds.rows.every((f) => !f.pending));

	function onopen(symbol: string) {
		metrics.track('map.tile_click');
		selection.select(symbol);
		goto(`/terminal/${symbol}`);
	}
</script>

<svelte:head><title>{viewTitle('map')}</title></svelte:head>
<svelte:window {onkeydown} />

<!-- One scroller on a phone, header included — see `ViewScroll`. -->
<ViewScroll>
	<div class="island head">
	<ViewHeader {eyebrow} {sentence}>
		{#snippet action()}
			<div class="actions">
				{#if replay.available && !replay.open}
					<button class="replay" onclick={() => replay.enter()}>Replay</button>
				{/if}
				<HeatLegend />
				{#if live?.sectors.length}
					<ShareButton
						title="Share the S&P 500 map"
						link={MAP_LINK}
						ready={fundsIn}
						disabled={replay.playing}
						bind:open={shareOpen}
					>
						{#snippet card()}<MapCard overview={live} funds={indexFunds.rows} />{/snippet}
					</ShareButton>
				{/if}
			</div>
		{/snippet}
	</ViewHeader>
	</div>

	{#if showRibbon}
		<div class="island ribbon-band">
			<SectorBreadthRibbon
				{breadth}
				sectors={sectorRibbon}
				{focusedSector}
				pending={ribbonPending}
				{onfocussector}
			/>
		</div>
	{/if}

	<!-- The map and everything about it — replay, readout, caption — are one island. -->
	<section class="island body" aria-label="S&P 500 by sector">

	{#if replay.open}
		<!-- Under the header at desk width, both halves; on a phone only the
		     chips, which scroll away with the header, and the transport is the
		     strip pinned below the view. -->
		<div class="replay-block">
			<ReplayBar part="chips" />
			{#if !viewport.compact}<ReplayBar part="transport" />{/if}
		</div>
	{/if}

	{#if sectors.length}
		<TileReadoutBar
			readout={inspectedReadout}
			focusedSector={focusedSectorItem}
			{breadth}
			compact={viewport.compact}
		/>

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
				{MAP_UNIVERSE}, {tileCount < members ? `largest ${tileCount} of ${members}` : `${members}`} names
				· {sectors.length} sectors · breadth {advancing.toLocaleString(
					'en-US'
				)} up / {declining.toLocaleString('en-US')} down{#each remainder as clause (clause)}{' '}· <span title={remainderNames}>{clause}</span>{/each} · area by index weight, color by {frame
					? `${replayBasis(replay.entry?.previous)} · today's members and weights`
					: basis} · members and sectors from State Street's SPDR
				holdings{overview?.membersAsOf ? ` of ${monthDay(overview.membersAsOf)}` : ''}, industries as
				Nasdaq files them{viewport.compact ? '' : ' on hover'} · {viewport.compact ? 'tap' : 'click'} a tile to load it
			</p>
		{/snippet}

		<!--
			The frame is the canvas's box, not the scroller's. At desk width the two
			are the same and nothing scrolls; on a phone the canvas is taller than
			the scroller by design — see `PHONE_MAP_H`.
		-->
		<div class="map" bind:clientWidth={width} bind:clientHeight={height}>
			<div class="canvas" style:height="{canvasHeight}px" data-replay={frame ? '' : undefined}>
				<MarketMap
					{sectors}
					frame={{ x: 0, y: 0, w: width, h: canvasHeight }}
					{focusedSector}
					{onopen}
					{oninspect}
				/>
			</div>

			{#if viewport.compact}{@render caption()}{/if}
		</div>

		{#if !viewport.compact}{@render caption()}{/if}
	{:else if overview?.mapError}
		<!-- The map's own failure, in the upstream's words. The rest of the tape —
		     the session chip, fear & greed — arrived in the same answer and is fine. -->
		<ErrorPanel
			title="The S&P 500 is unavailable"
			detail={overview.mapError.error}
			onretry={() => tape.load(true)}
		/>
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
	</section>
</ViewScroll>

{#if replay.open && viewport.compact}
	<!-- The one strip a phone pins: the control of what is being scrolled through. -->
	<div class="replay-strip">
		<ReplayBar part="transport" strip />
	</div>
{/if}

<style>
	.head,
	.ribbon-band {
		flex: none;
		min-width: 0;
	}

	.body {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow: clip;
	}

	@media (max-width: 767px) {
		.body {
			flex: none;
			overflow: visible;
		}
	}

	.map {
		flex: 1;
		min-height: 0;
		margin: 10px 12px;
		overflow: hidden;
	}

	/*
	 * The positioned ancestor the tiles lay out against, and the element whose
	 * height decides the treemap's aspect. `position: relative` used to sit on
	 * `.map`; it stays here, the box the tiles are drawn in, rather than on the
	 * box that holds the canvas and its caption.
	 */
	.canvas {
		position: relative;
		/* No surface of its own: the sectors are islands raised off the body's
		 * panel, and the 6px of panel between them is the map's grid (#206). */
		background: none;
	}

	.footnote {
		flex: none;
		margin: 0;
		padding: 8px 16px 12px;
		border-top: 1px solid var(--ink-line);
		font-size: var(--text-caption);
		color: var(--ink-label);
	}

	/*
	 * The phone: the map scrolls and takes its caption with it.
	 *
	 * The scroller is the view's (`ViewScroll`), not this box: the header and
	 * its legend scroll away with the map rather than staying pinned over it
	 * (owner, 6 November 2026). The canvas is laid out to this box's measured
	 * width, so there is nothing to reach sideways for.
	 */
	@media (max-width: 767px) {
		.map {
			flex: none;
			margin: 6px 12px 0;
			overflow: visible;
		}

		/* Inside the scroller it is the end of the content, not a rule under a
		 * panel — and it keeps the canvas's left edge rather than the view's. */
		.footnote {
			padding: 8px 2px 14px;
			border-top: none;
		}
	}

	.actions {
		display: flex;
		align-items: flex-end;
		gap: 16px;
	}

	.replay {
		font-size: var(--text-small);
		padding: 4px 12px;
		border-radius: var(--r-chip);
		color: var(--accent-text);
		background: var(--accent-chip);
		white-space: nowrap;
		transition: background var(--dur-hover) var(--ease);
	}

	.replay:hover {
		background: var(--accent-chip-active);
	}

	.replay-block {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 16px;
		border-bottom: 1px solid var(--ink-line);
	}

	.replay-strip {
		flex: none;
		padding: 0 12px;
		border-top: 1px solid var(--ink-line);
		background: var(--panel);
	}

	@media (max-width: 767px) {
		.replay-block {
			padding: 8px 12px;
		}

		/* Above the floating tab bar, clear of it (#209): the strip ends where
		   the bar's room begins, and the view's scroller ends above the strip. */
		.replay-strip {
			margin-bottom: var(--dock-clear);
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
