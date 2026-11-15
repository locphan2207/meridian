<script lang="ts">
	import {
		cardPlacement,
		cardWindow,
		heatColor,
		type HeatIndustry,
		type HeatSector,
		type TileBox
	} from '$lib/domain/heat';
	import type { Rect } from '$lib/domain/treemap';
	import { NONE, cap, num, pctOr } from '$lib/domain/format';

	interface Props {
		/** The tile being hovered or focused. */
		box: TileBox;
		industry: HeatIndustry;
		sector: HeatSector;
		/** The map's own box, which the card must stay inside. */
		frame: Rect;
	}

	let { box, industry, sector, frame }: Props = $props();

	/*
	 * The card's measured size, which is the one input to its placement that
	 * only the DOM knows: its width is a token times the type scale and its
	 * height is however many rows this industry has. `bind:` measures after
	 * layout and before paint, so a card that changes industry is placed for
	 * its new height in the frame it first appears in.
	 */
	let w = $state(0);
	let h = $state(0);

	const rows = $derived(
		cardWindow(
			industry.tiles,
			industry.tiles.findIndex((t) => t.sym === box.tile.sym)
		)
	);
	const at = $derived(cardPlacement(box.rect, { w, h }, frame));

	/* Flat is neither colour: "+0.00%" in green would claim a direction. Nor
	   is a move that could not be established, which reads as a dash. */
	const tone = (move: number | undefined) =>
		move === undefined ? undefined : move > 0 ? 'up' : move < 0 ? 'down' : undefined;
</script>

<!--
	The tile's own reading, and the group it reads against.

	The precedent is finviz.com/map, whose map is legible at its tail for one
	reason: hovering any tile lists that tile's whole industry with every move,
	so sweeping the pointer across a run of unlabelled slivers reads them. The
	native `title` this replaces showed one name at a time, after a delay, and
	nothing of the names around it.

	It is presentation only. `aria-hidden`, because the tile's `aria-label`
	already carries the ticker and the move to a screen reader, and the
	neighbours are one Tab away; `pointer-events: none`, because a card that
	caught the pointer would stop the sweep it exists for. It appears and moves
	with no transition — a hover is neither a change of workspace nor a
	measurement arriving, so the motion rules give it nothing.
-->
<div
	class="card"
	class:measuring={!w}
	style:left="{at.x}px"
	style:top="{at.y}px"
	bind:offsetWidth={w}
	bind:offsetHeight={h}
	aria-hidden="true"
>
	<!-- The tile itself (#206): the board's head — ticker and move, the name,
	     then what the tile no longer says on the map. -->
	<div class="id">
		<div class="title">
			<span class="title-sym">{box.tile.sym}</span>
			<span class="move title-move" data-tone={tone(box.tile.pct)}>{pctOr(box.tile.pct)}</span>
		</div>
		<div class="company">{box.tile.name}</div>
		<dl class="facts">
			<dt>Industry <span class="source">· Nasdaq</span></dt>
			<dd>{box.tile.nasdaqIndustry ?? NONE}</dd>
			<dt>Index weight</dt>
			<dd class="num">{num(box.tile.weight, 2)}%</dd>
			<dt>Market cap</dt>
			<dd class="num">{cap(box.tile.marketCap)}</dd>
		</dl>
	</div>

	<!-- And the group it reads against: its industry, every move. -->
	<div class="head">
		<span class="sector">{sector.name}</span>
		<span class="industry">
			<span class="industry-name">{industry.name}</span>
			<span class="move" data-tone={tone(industry.pct)}>{pctOr(industry.pct)}</span>
		</span>
	</div>

	{#if rows.before}
		<p class="more">+{rows.before} above</p>
	{/if}

	<ol class="rows">
		{#each rows.tiles as tile (tile.sym)}
			<li class:hovered={tile.sym === box.tile.sym}>
				<span class="swatch" style:background={tile.pct === undefined ? 'var(--panel)' : heatColor(tile.pct)}></span>
				<span class="sym">{tile.sym}</span>
				<span class="name">{tile.name}</span>
				<span class="move" data-tone={tone(tile.pct)}>{pctOr(tile.pct)}</span>
			</li>
		{/each}
	</ol>

	{#if rows.after}
		<p class="more">+{rows.after} more</p>
	{/if}
</div>

<style>
	/* Glass (#206): a floating element over five hundred colours, so the tiles
	 * under it show through as a blur rather than as shapes. The fill is
	 * opaque enough that every step of the scale under it leaves the card's
	 * text clear of AA — `check:ui`'s contrast suite measures it. */
	.card {
		position: absolute;
		z-index: 1;
		box-sizing: border-box;
		width: calc(268px * var(--type-scale));
		padding: 12px 0 6px;
		background: var(--glass);
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
		box-shadow: var(--glass-shadow);
		border-radius: var(--r-glass);
		pointer-events: none;
		font-size: var(--text-row);
		color: var(--ink-value);
	}

	.id {
		padding: 0 10px 10px;
	}

	.title {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 10px;
	}

	.title-sym {
		font-size: var(--text-hero-stat);
		font-weight: 600;
		color: var(--ink-body);
	}

	.title-move {
		font-size: var(--text-control);
	}

	.company {
		margin-top: 1px;
		overflow-wrap: anywhere;
		color: var(--ink-secondary);
	}

	.facts {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 5px 14px;
		margin: 10px 0 0;
		font-size: var(--text-small);
	}

	.facts dt {
		color: var(--ink-label);
	}

	.facts dd {
		margin: 0;
		text-align: right;
		color: var(--ink-body);
		overflow-wrap: anywhere;
	}

	.facts .num {
		font-family: var(--font-num);
	}

	/* Drawn but unseen for the one pass before its size is known, so it is
	 * never shown at a corner it was not placed at. */
	.measuring {
		visibility: hidden;
	}

	/* `minmax(0, 1fr)` rather than the default `auto` column, which grows to a
	 * long industry's full name and pushes its move off the card's edge. */
	.head {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		padding: 8px 10px 6px;
		margin-bottom: 3px;
		border-top: 1px solid var(--ink-rule-soft);
		border-bottom: 1px solid var(--ink-rule-soft);
	}

	.sector {
		font-family: var(--font-num);
		font-size: var(--text-tag);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-caption);
	}

	.industry {
		display: flex;
		align-items: baseline;
		gap: 8px;
		font-size: var(--text-ui);
		font-weight: 600;
		color: var(--ink-body);
	}

	/* Wrapped rather than truncated: it is the card's title, and the card is
	 * placed from its measured height, so a second line costs nothing. */
	.industry-name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.industry .move {
		align-self: flex-start;
	}

	.rows {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.rows li {
		display: grid;
		/* The symbol column is the width of "GOOGL" at the row's size, so it
		 * grows with the lift too, four pixels to each (46 / 11.5): the card only
		 * draws for a pointer that hovers, but a desk window narrower than 768
		 * is one. The name beside it is the cell that gives the room back. */
		grid-template-columns: auto calc(46px * var(--type-scale) + 4 * var(--type-lift)) minmax(0, 1fr) auto;
		align-items: center;
		gap: 7px;
		padding: 2px 10px;
	}

	.rows li.hovered {
		background: var(--accent-selected);
		color: var(--ink-body);
	}

	/* The tile's own fill, so a row can be matched back to its rectangle at a
	 * glance; the move beside it carries the direction in words and in hue. */
	.swatch {
		width: 8px;
		height: 8px;
	}

	.sym {
		font-weight: 600;
		color: var(--ink-body);
		white-space: nowrap;
	}

	.name {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		color: var(--ink-tertiary);
	}

	.hovered .name {
		color: var(--ink-secondary);
	}

	.move {
		font-family: var(--font-num);
		white-space: nowrap;
		text-align: right;
	}

	.move[data-tone='up'] {
		color: var(--up-text);
	}

	.move[data-tone='down'] {
		color: var(--down-text);
	}

	.more {
		margin: 0;
		padding: 2px 10px;
		font-size: var(--text-caption);
		color: var(--ink-caption-dim);
	}
</style>
