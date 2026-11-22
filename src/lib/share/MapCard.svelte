<script lang="ts">
	import { onMount } from 'svelte';
	import type { ApiOverview } from '$lib/data/api';
	import { NONE, pctOr } from '$lib/domain/format';
	import { heatColor, heatGroups, mapLayout, SECTOR_HEADER } from '$lib/domain/heat';
	import { drawnTile, MAP_LINK, mapCardTitle, mapTileLabel, sectorStrip, STRIP_GAP, STRIP_PAD } from '$lib/domain/mapCard';
	import { readingTime } from '$lib/domain/priceStamp';
	import { printedUrl } from '$lib/domain/shareCard';
	import { faces, loadFaces, textWidth, token, type TextFont } from './text.svelte';

	/**
	 * The map card (#271): the S&P 500 as the Map draws it, at 1600 × 900.
	 *
	 * Header, the map, and a foot with the index funds, the breadth, the
	 * sources and the link — the owner's board of 18 November 2026 ("Share
	 * cards", `Share-Map-X.dc.html`), whose positions are the numbers below:
	 * the geometry of a fixed-size image, as the company card's are.
	 *
	 * Nothing here is computed for the card. The tree is `heatGroups` over the
	 * Map's live overview, the rectangles are `mapLayout` — the Map's own
	 * function — into the card's 1500 × 744 frame, every fill is `heatColor`
	 * (the panel where the Map draws a name with no move), each sector's move
	 * is the tree's, as the Map's header prints it, and the breadth is the
	 * overview's. The funds' moves are `indexFunds`', which the top bar and
	 * the rail draw. What the card decides is only which words fit where
	 * (`domain/mapCard.ts`), from widths measured in the faces it is set in.
	 */
	interface Props {
		/** The live map's overview: never a replayed frame. */
		overview: ApiOverview;
		/** SPY, QQQ, DIA, IWM and their moves, as the top bar shows them. */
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
	const HEAD_Y = 49;
	const MAP = { x: 50, y: 88, w: 1500, h: 744 };
	const FOOT_Y = 858;
	const MARK = 26;
	const markStroke = Math.max(1.5, MARK * 0.075); // `Logo.svelte`'s rule

	/* ---- Header -------------------------------------------------------- */

	const heading = $derived(
		mapCardTitle(
			overview.session,
			overview.lastSession,
			overview.at ? readingTime(overview.at, Date.now(), { seconds: false }) : undefined
		)
	);

	/* ---- The map ------------------------------------------------------- */

	const STRIP_PX = 11;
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
								(t) => w(t, ui(STRIP_PX, 600, TRACK)),
								(t) => w(t, mono(STRIP_PX))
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

	/* ---- Foot ---------------------------------------------------------- */

	const FOOT = 17;
	const fundRow = $derived.by(() => {
		let x = X0;
		return funds.map((f) => {
			const move = pctOr(f.pct);
			const at = x;
			x += w(f.symbol, ui(FOOT, 600)) + 6 + w(move, mono(FOOT)) + 24;
			return { ...f, move, x: at, next: x };
		});
	});
	/** Where the funds end, measured, with 24px a mismeasure runs into before the rule. */
	const ruleX = $derived(fundRow.length ? fundRow[fundRow.length - 1].next : X0);
	const label = $derived(
		`${heading.title}${heading.date ? `, ${heading.date}` : ''}: every member by sector, sized by index weight and coloured by the session's move`
	);
</script>

<svg data-share-card viewBox="0 0 1600 900" role="img" aria-label={label}>
	<rect width="1600" height="900" class="surface" />

	<!-- Header: the mark; the title and its session. -->
	<circle cx={X0 + MARK / 2} cy={HEAD_Y} r={(MARK - markStroke) / 2} stroke-width={markStroke} class="mark" />
	<rect x={X0 + markStroke} y={HEAD_Y - markStroke / 2} width={MARK - 2 * markStroke} height={markStroke} class="mark-bar" />
	<text x="82" y={HEAD_Y} font-size="19" letter-spacing="0.2em" class="display">MERIDIAN</text>
	<text x={X1} y={HEAD_Y} text-anchor="end"
		><tspan font-size="30" font-weight="500" class="display">{heading.title}</tspan>{#if heading.date}<tspan
				dx="12"
				font-size="17"
				class="secondary">· {heading.date}</tspan
			>{/if}</text
	>

	<!-- The map: the Map's islands, tiles and strips, at the card's size. -->
	{#each sectors as s (s.box.sector.name)}
		<rect x={s.box.rect.x} y={s.box.rect.y} width={s.box.rect.w} height={s.box.rect.h} rx="6" class="island" />
		{#if s.strip}
			<text x={s.box.rect.x + STRIP_PAD} y={s.box.rect.y + SECTOR_HEADER / 2 + 0.5} font-size={STRIP_PX} font-weight="600" letter-spacing="{TRACK}em" class="strip"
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

	<!-- Foot: the funds and the breadth; the sources and the link. -->
	{#each fundRow as f (f.symbol)}
		<!-- The move follows its symbol as the renderer sets it, never at a measured x. -->
		<text x={f.x} y={FOOT_Y} font-size={FOOT}
			><tspan font-weight="600">{f.symbol}</tspan><tspan dx="6" class="num" data-tone={f.move === NONE ? 'flat' : tone(f.pct)}>{f.move}</tspan></text
		>
	{/each}
	<line x1={ruleX + 0.5} x2={ruleX + 0.5} y1={FOOT_Y - 12} y2={FOOT_Y + 12} class="rule" />
	<text x={ruleX + 24} y={FOOT_Y} font-size={FOOT}
		><tspan class="num" data-tone="up">{overview.advancing.toLocaleString('en-US')}</tspan> rose · <tspan class="num" data-tone="down"
			>{overview.declining.toLocaleString('en-US')}</tspan
		> fell</text
	>
	<text x={X1} y={FOOT_Y} text-anchor="end"
		><tspan font-size="14" class="label">Sized by index weight · State Street, Nasdaq</tspan><tspan dx="24" font-size="15" class="num secondary"
			>{printedUrl(MAP_LINK)}</tspan
		></text
	>
</svg>

<style>
	/* Set on the centre line, as the company card's text is; tile labels on their measured baselines. */
	svg :global(text) {
		dominant-baseline: central;
		font-family: var(--font-ui);
		fill: var(--ink-body);
		font-variant-numeric: tabular-nums;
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

	.rule {
		stroke: var(--ink-rule-faint);
	}
</style>
