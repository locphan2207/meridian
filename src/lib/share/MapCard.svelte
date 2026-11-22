<script lang="ts">
	import { onMount } from 'svelte';
	import type { ApiOverview } from '$lib/data/api';
	import { NONE, pctOr } from '$lib/domain/format';
	import { heatColor, heatGroups, mapLayout, SECTOR_HEADER } from '$lib/domain/heat';
	import {
		drawnTile,
		HEADER_FUNDS,
		MAP_LINK,
		mapCardTitle,
		mapTileLabel,
		sectorStrip,
		STRIP_GAP,
		STRIP_PAD,
		STRIP_PX
	} from '$lib/domain/mapCard';
	import { readingTime } from '$lib/domain/priceStamp';
	import { printedUrl } from '$lib/domain/shareCard';
	import { faces, loadFaces, textWidth, token, type TextFont } from './text.svelte';

	/**
	 * The map card (#271, revised for the feed in #293): the S&P 500 as the
	 * Map draws it, at 1600 × 900.
	 *
	 * One line of header — the index and when, SPY, QQQ and the breadth — the
	 * map, and the footer: the owner's board of 22 November 2026 ("Share
	 * cards", `Share-Map-X.dc.html`), whose positions are the numbers below.
	 * Nothing outside the tiles and strips is under 28px, because X draws the
	 * card about 390px wide in a phone's feed (#290).
	 *
	 * Nothing here is computed for the card. The tree is `heatGroups` over the
	 * Map's live overview, the rectangles are `mapLayout` — the Map's own
	 * function — into the card's 1500 × 728 frame, every fill is `heatColor`
	 * (the panel where the Map draws a name with no move), each sector's move
	 * is the tree's, as the Map's header prints it, and the breadth is the
	 * overview's. The funds' moves are `indexFunds`', which the top bar and
	 * the rail draw. What the card decides is only which words fit where
	 * (`domain/mapCard.ts`), from widths measured in the faces it is set in.
	 */
	interface Props {
		/** The live map's overview: never a replayed frame. */
		overview: ApiOverview;
		/** The index funds and their moves, as the top bar shows them; the header names SPY and QQQ. */
		funds: { symbol: string; pct?: number }[];
	}

	let { overview, funds }: Props = $props();

	onMount(loadFaces);

	/* ---- Faces, for measuring ------------------------------------------ */

	const families = $derived(
		faces.ready ? { ui: token('--font-ui'), num: token('--font-num') } : { ui: '', num: '' }
	);
	const ui = (size: number, weight = 400, tracking = 0): TextFont => ({ family: families.ui, size, weight, tracking });
	const mono = (size: number): TextFont => ({ family: families.num, size });
	const w = (text: string, font: TextFont) => (faces.ready ? textWidth(text, font) : 0);

	/* ---- The frame (the board's) --------------------------------------- */

	const X0 = 44;
	const X1 = 1556;
	/** The header's baseline, and the footer's; the footer's middle, for the mark. */
	const HEAD_BASE = 65;
	const MAP = { x: 50, y: 100, w: 1500, h: 728 };
	const FOOT_BASE = 860;
	const FOOT_MID = 852;
	/** Between the header's and the footer's items, px. */
	const HEAD_GAP = 22;
	const FOOT_GAP = 18;

	/* ---- Header -------------------------------------------------------- */

	const heading = $derived(
		mapCardTitle(
			overview.session,
			overview.lastSession,
			overview.at ? readingTime(overview.at, Date.now(), { seconds: false }) : undefined
		)
	);
	const headFunds = $derived(
		HEADER_FUNDS.map((symbol) => {
			const pct = funds.find((f) => f.symbol === symbol)?.pct;
			return { symbol, pct, move: pctOr(pct) };
		})
	);

	/* ---- The map ------------------------------------------------------- */

	const TRACK = 0.06;
	const boxes = $derived(mapLayout(heatGroups(overview), MAP, STRIP_PX));

	/** Each ticker and move at 1px, measured once a set of faces has loaded. */
	const em = (text: string, font: TextFont) => w(text, { ...font, size: 100 }) / 100;

	const sectors = $derived(
		faces.ready
			? boxes.map((box) => ({
					box,
					strip: box.header
						? sectorStrip(
								{ name: box.sector.name, move: box.sector.pct === undefined ? '' : pctOr(box.sector.pct) },
								box.rect.w,
								(t, size) => w(t, ui(size, 600, TRACK)),
								(t, size) => w(t, mono(size))
							)
						: undefined,
					tiles: box.industries.flatMap((g) =>
						g.tiles.map((t) => {
							const move = t.tile.pct === undefined ? undefined : pctOr(t.tile.pct);
							return {
								sym: t.tile.sym,
								pct: t.tile.pct,
								move,
								label: mapTileLabel({
									cell: t.rect,
									tickerEm: em(t.tile.sym, ui(1, 600)),
									moveEm: move === undefined ? undefined : em(move, mono(1))
								}),
								cell: t.rect
							};
						})
					)
				}))
			: []
	);

	const tone = (pct: number | undefined) =>
		pct === undefined || pct === 0 ? 'flat' : pct > 0 ? 'up' : 'down';

	/* ---- Footer (#293; the shared footer of #291 replaces this block) --- */

	const FOOT = 28;
	const MARK = 30;
	const markStroke = Math.max(1.5, MARK * 0.075); // `Logo.svelte`'s rule
	const WORD_X = X0 + MARK + FOOT_GAP;
	const WORD_TRACK = 0.18;
	/** The link after the wordmark, measured, the wordmark's trailing tracking included as the board sets it. */
	const linkX = $derived(WORD_X + w('MERIDIAN', { family: faces.ready ? token('--font-display') : '', size: FOOT, tracking: WORD_TRACK }) + FOOT_GAP);

	/** A dated close says its date in full here, where the header says it short. */
	const label = $derived.by(() => {
		const when = heading.date ? 'at the close' : heading.when;
		return `The S&P 500${when ? ` ${when}` : ''}${heading.date ? `, ${heading.date}` : ''}: every member by sector, sized by index weight and coloured by the session's move`;
	});
</script>

<svg data-share-card viewBox="0 0 1600 900" role="img" aria-label={label}>
	<rect width="1600" height="900" class="surface" />

	<!-- Header, one line: the index and when; SPY, QQQ and the breadth. -->
	<text x={X0} y={HEAD_BASE} class="base"
		><tspan font-size="48" font-weight="500" class="display">{heading.title}</tspan>{#if heading.when}<tspan
				dx={HEAD_GAP}
				font-size="32"
				class="secondary">{heading.when}</tspan
			>{/if}</text
	>
	<text x={X1} y={HEAD_BASE} text-anchor="end" font-size="32" class="base"
		>{#each headFunds as f, i (f.symbol)}<tspan dx={i ? HEAD_GAP : 0} font-weight="600">{f.symbol}</tspan><tspan
				dx="9"
				class="num"
				data-tone={f.move === NONE ? 'flat' : tone(f.pct)}>{f.move}</tspan
			>{/each}<tspan dx={HEAD_GAP} class="num" data-tone="up">{overview.advancing.toLocaleString('en-US')}</tspan
		><tspan>↑</tspan><tspan dx="9" class="num" data-tone="down">{overview.declining.toLocaleString('en-US')}</tspan><tspan>↓</tspan></text
	>

	<!-- The map: the Map's islands, tiles and strips, at the card's size. -->
	{#each sectors as s (s.box.sector.name)}
		<rect x={s.box.rect.x} y={s.box.rect.y} width={s.box.rect.w} height={s.box.rect.h} rx="6" class="island" />
		{#if s.strip}
			<text x={s.box.rect.x + STRIP_PAD} y={s.box.rect.y + SECTOR_HEADER / 2 + 0.5} font-size={s.strip.size} font-weight="600" letter-spacing="{TRACK}em" class="strip"
				>{s.strip.name}{#if s.strip.move}<tspan dx={STRIP_GAP} font-weight="400" letter-spacing="0" class="num" data-tone={tone(s.box.sector.pct)}>{s.strip.move}</tspan>{/if}</text
			>
		{/if}
		{#each s.tiles as t (t.sym)}
			{@const tile = drawnTile(t.cell)}
			<rect x={tile.x} y={tile.y} width={tile.w} height={tile.h} rx="2" class="tile" style:fill={t.pct === undefined ? 'var(--panel)' : heatColor(t.pct)} />
		{/each}
	{/each}
	<!-- Labels after every tile, one group, so no tile is painted over another's text. -->
	{#each sectors as s (s.box.sector.name)}
		{#each s.tiles as t (t.sym)}
			{#if t.label}
				<text x={t.label.x} y={t.label.ticker.y} font-size={t.label.ticker.size.toFixed(1)} font-weight="600" text-anchor="middle" class="tile-label">{t.sym}</text>
				{#if t.label.move}
					<text x={t.label.x} y={t.label.move.y} font-size={t.label.move.size.toFixed(1)} text-anchor="middle" class="tile-label num">{t.move}</text>
				{/if}
			{/if}
		{/each}
	{/each}

	<!-- Footer: the mark, MERIDIAN and the link; the sources. -->
	<g data-card-footer>
		<circle cx={X0 + MARK / 2} cy={FOOT_MID} r={(MARK - markStroke) / 2} stroke-width={markStroke} class="mark" />
		<rect x={X0 + markStroke} y={FOOT_MID - markStroke / 2} width={MARK - 2 * markStroke} height={markStroke} class="mark-bar" />
		<text x={WORD_X} y={FOOT_BASE} font-size={FOOT} letter-spacing="{WORD_TRACK}em" class="base display">MERIDIAN</text>
		<text x={linkX} y={FOOT_BASE} font-size={FOOT} class="base num secondary">{printedUrl(MAP_LINK)}</text>
		<text x={X1} y={FOOT_BASE} font-size={FOOT} text-anchor="end" class="base label">State Street · Nasdaq</text>
	</g>
</svg>

<style>
	/* Strips set on the centre line; the header, footer and tile labels on their measured baselines. */
	svg :global(text) {
		dominant-baseline: central;
		font-family: var(--font-ui);
		fill: var(--ink-body);
		font-variant-numeric: tabular-nums;
	}

	/* The header and footer on their measured baselines, as the board sets them. */
	text.base {
		dominant-baseline: alphabetic;
	}

	.surface {
		fill: var(--panel);
	}

	.mark {
		fill: none;
		stroke: var(--accent);
	}

	.mark-bar {
		fill: var(--accent);
	}

	text.display,
	tspan.display {
		font-family: var(--font-display);
	}

	text.num,
	tspan.num {
		font-family: var(--font-num);
	}

	.secondary {
		fill: var(--ink-secondary);
	}

	.label {
		fill: var(--ink-label);
	}

	/* The Map's island and its header (`MarketMap.svelte`). */
	.island {
		fill: var(--raised);
	}

	.strip {
		fill: var(--ink-body);
	}

	[data-tone='flat'] {
		fill: var(--ink-secondary);
	}

	[data-tone='up'] {
		fill: var(--up-text);
	}

	[data-tone='down'] {
		fill: var(--down-text);
	}

	/* Full ink on every heat step, as the Map's tiles set it (#194). */
	text.tile-label {
		dominant-baseline: alphabetic;
		fill: rgb(var(--ink));
	}

</style>
