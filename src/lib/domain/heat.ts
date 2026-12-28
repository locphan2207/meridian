import type { ApiOverview, ApiSectorHeat } from '$lib/data/api';
import type { ThemeMode } from './theme';
import { treemap, type Rect } from './treemap';

/**
 * The market map: colour, grouping and geometry.
 *
 * Everything the map is made of that isn't a DOM node lives here — the heat
 * scale, the sector → industry → ticker tree, and the treemap layout that turns
 * that tree into rectangles. `MarketMap.svelte` renders what these functions
 * return and decides nothing else.
 */

/**
 * The heat scale, saturating at ±3%.
 *
 * A function in OKLCH, built so every tile's label can be read on it (#194,
 * the owner's decision of 14 November 2026). It replaced a 41-step table
 * transcribed from finviz's ramp, on which 58% of the map's characters at 1440
 * missed WCAG AA — ink on its brightest red, `#f63538`, measured 2.8:1 — and
 * whose middle ran through a slate (`#414554`) that made a small gain and a
 * small loss nearly the same colour, so the calm half of the tape was the
 * hardest half to read.
 *
 * `t = min(|pct|, 3) / 3`; lightness `0.30 + 0.18t`, chroma `0.03 + 0.12t`;
 * hue 158 for a gain and 25 for a loss. OKLCH because its lightness is
 * perceptual: the two arms get brighter at the same rate, a 2% loss is as loud
 * as a 2% gain, and the sign is carried by hue alone from the first basis point.
 * Lightness stops at 0.48 so the full ink (`--ink`, `rgb(240 237 230)`) clears
 * 4.5:1 on every step — 4.98:1 at +3%, the brightest — and the labels need no
 * shadow and no second ink.
 *
 * Exactly flat is a colour of its own, `oklch(0.27 0.005 100)`: a flat name is
 * still a name that traded, and it has to be distinguishable from the gap
 * between two tiles (`--desk`) and from the panel a name with no move is drawn
 * on. `--up` and `--down` are deliberately not used. They are semantic tokens
 * for a single price's direction; this is a continuous scale over five hundred
 * of them, and the two jobs want different colour.
 *
 * The live map, replay's frames (through `overlayMoves`), the hover card's
 * swatches and the legend all colour through `heatColor`, so a stored session
 * and the live map colour alike.
 */
export interface Oklch {
	/** Lightness, 0–1. */
	l: number;
	/** Chroma. */
	c: number;
	/** Hue, in degrees. */
	h: number;
}

/** Where the scale saturates, in percent. Also the legend's outer ticks. */
export const HEAT_BOUND = 3;

/** The colour of a move of exactly zero, and of a figure that is not a number (Obsidian Night). */
export const HEAT_FLAT: Oklch = { l: 0.27, c: 0.005, h: 100 };

/** The flat tile tone on Daylight Broadsheet: warm archival stone distinct from paper panel and raised island. */
export const HEAT_FLAT_LIGHT: Oklch = { l: 0.88, c: 0.012, h: 85 };

/** The two arms' hues: green for a gain, red for a loss. */
export const HEAT_HUE = { gain: 158, loss: 25 } as const;

/**
 * A move of `pct` as a colour. Clamped, so ±20% is the end of the scale.
 *
 * Only `NaN` falls back to flat — an infinity still clamps to its own end,
 * because it at least carries a direction, and colouring it "flat" would state
 * something about the name that is not true.
 *
 * On Obsidian Night (`mode = 'dark'`), lightness rises 0.30 → 0.48 so light
 * `--ink` clears >= 4.5:1 on every step. On Daylight Broadsheet (`mode =
 * 'light'`), lightness deepens 0.90 → 0.73 as chroma rises 0.03 → 0.14 so
 * dark `--ink` (`#171513`) clears >= 7.1:1 on every step while keeping every
 * colour strictly inside the sRGB gamut.
 */
export function heatTone(pct: number, mode: ThemeMode = 'dark'): Oklch {
	if (Number.isNaN(pct) || pct === 0) return mode === 'light' ? HEAT_FLAT_LIGHT : HEAT_FLAT;
	const t = Math.min(Math.abs(pct), HEAT_BOUND) / HEAT_BOUND;
	if (mode === 'light') {
		return {
			l: round3(0.9 - 0.17 * t),
			c: round3(0.03 + 0.11 * t),
			h: pct > 0 ? HEAT_HUE.gain : HEAT_HUE.loss
		};
	}
	return {
		l: round3(0.3 + 0.18 * t),
		c: round3(0.03 + 0.12 * t),
		h: pct > 0 ? HEAT_HUE.gain : HEAT_HUE.loss
	};
}

const formatOklch = ({ l, c, h }: Oklch) => `oklch(${l} ${c} ${h})`;

/**
 * `heatTone` as theme-reactive CSS: `light-dark(oklch(…), oklch(…))`.
 *
 * Driven by CSS `color-scheme` (`:root` dark, `[data-theme='light']` light)
 * so heatmap tiles, hover-card swatches, the legend and share-card SVGs switch
 * themes without recomputing layout or touching the map components.
 */
export function heatColor(pct: number): string {
	return `light-dark(${formatOklch(heatTone(pct, 'light'))}, ${formatOklch(heatTone(pct, 'dark'))})`;
}

/* Three places is finer than a screen resolves, and keeps 0.30000000000000004
   out of the style attribute. */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The legend's swatches: the scale itself, sampled evenly across its domain. */
export function heatSwatches(steps = 21): string[] {
	return Array.from({ length: steps }, (_, i) =>
		heatColor(-HEAT_BOUND + (i * 2 * HEAT_BOUND) / (steps - 1))
	);
}

/* ---- The tape's reduction ---------------------------------------------- */

/** One member of the index as the map reduces it: where it sits, how big, how it moved. */
export interface TapeRow {
	symbol: string;
	name: string;
	/** The GICS sector, and the Select Sector SPDR that holds it. */
	sector: string;
	fund: string;
	/** Nasdaq's industry; blank where it has none. */
	industry: string;
	/** Index weight, in percent. */
	weight: number;
	/** The move the map colours it by; absent where none is known. */
	pct?: number;
	marketCap?: number;
}

/** The part of `ApiOverview` that is a reduction of the members' rows. */
export interface TapeReduction {
	sectors: ApiSectorHeat[];
	/** Members with no move. */
	unpriced: number;
	advancing: number;
	declining: number;
	/** Members whose move is exactly zero: priced, neither up nor down. */
	unchanged: number;
}

/**
 * The sector averages and breadth from one set of member rows — the live map's
 * (`server/tape.ts`) and each replayed frame's (`mapReplay.ts`), one function,
 * so a replay's last frame and the map after the close are the same arithmetic.
 *
 * A sector's move is weighted over the members that have one, and over every
 * member rather than the tiles a viewport draws: "which sector led" must not
 * change with the window size. Breadth is over the whole index for the same
 * reason. A name with no move is neither green nor red.
 */
export function reduceTape(rows: readonly TapeRow[]): TapeReduction {
	const bySector = new Map<string, TapeRow[]>();
	for (const row of rows) {
		const list = bySector.get(row.sector);
		if (list) list.push(row);
		else bySector.set(row.sector, [row]);
	}

	const sectors: ApiSectorHeat[] = [...bySector.entries()]
		.map(([name, members]) => {
			const ranked = [...members].sort((a, b) => b.weight - a.weight);
			return {
				name,
				// One fund per sector by construction: State Street's partition names
				// each member's sector after the fund that holds it.
				fund: ranked[0].fund,
				weight: ranked.reduce((sum, r) => sum + r.weight, 0),
				pct: weighted(ranked),
				names: ranked.map((r) => ({
					symbol: r.symbol,
					name: r.name,
					industry: r.industry,
					weight: r.weight,
					pct: r.pct,
					marketCap: r.marketCap
				}))
			};
		})
		.sort((a, b) => b.weight - a.weight);

	return {
		sectors,
		unpriced: rows.filter((r) => r.pct === undefined).length,
		advancing: rows.filter((r) => (r.pct ?? 0) > 0).length,
		declining: rows.filter((r) => (r.pct ?? 0) < 0).length,
		unchanged: rows.filter((r) => r.pct === 0).length
	};
}

/** An overview's members back as rows, in the order the wire holds them. */
export function tapeRows(overview: Pick<ApiOverview, 'sectors'>): TapeRow[] {
	return overview.sectors.flatMap((sector) =>
		sector.names.map((n) => ({
			symbol: n.symbol,
			name: n.name,
			sector: sector.name,
			fund: sector.fund,
			industry: n.industry,
			weight: n.weight,
			pct: n.pct,
			marketCap: n.marketCap
		}))
	);
}

/**
 * The same overview with every member's move replaced by `pctOf`'s, and the
 * sectors and breadth reduced again. Membership, weights, sectors and
 * industries are untouched, so the treemap lays out tile for tile as before
 * and only the colours change. `undefined` from `pctOf` is a name with no
 * move — uncoloured, never flat.
 */
export function overlayMoves(
	overview: ApiOverview,
	pctOf: (symbol: string) => number | undefined
): ApiOverview {
	const rows = tapeRows(overview).map((r) => ({ ...r, pct: pctOf(r.symbol) }));
	return { ...overview, ...reduceTape(rows) };
}

/* ---- The tree ----------------------------------------------------------- */

export interface HeatTile {
	sym: string;
	name: string;
	/** The group the tile is laid out in: Nasdaq's industry, else its sector's name. */
	industry: string;
	/**
	 * Nasdaq's industry as published, for the hover card to name as Nasdaq's;
	 * absent where Nasdaq publishes none, so the card says a dash rather than
	 * calling the sector's name Nasdaq's industry.
	 */
	nasdaqIndustry?: string;
	/** Index weight, in percent — the tile's area. See `ApiSectorHeat`. */
	weight: number;
	/** The last regular session's move; absent where it is not known. */
	pct?: number;
	/** The whole company's market cap, in whole currency units. */
	marketCap?: number;
}

export interface HeatIndustry {
	name: string;
	/** Total index weight of the tiles drawn under it — the treemap's area. */
	weight: number;
	/** Weighted move of those tiles that have one. */
	pct?: number;
	tiles: HeatTile[];
}

export interface HeatSector {
	name: string;
	/** Total index weight of the tiles drawn under it. */
	weight: number;
	pct?: number;
	industries: HeatIndustry[];
	/** How many tiles the sector holds, across its industries. */
	count: number;
}

/** Weighted over the rows that have a move; absent if none has. */
function weighted(rows: { weight: number; pct?: number }[]): number | undefined {
	let total = 0;
	let sum = 0;
	for (const r of rows) {
		if (r.pct === undefined) continue;
		total += r.weight;
		sum += r.weight * r.pct;
	}
	return total ? sum / total : undefined;
}

/**
 * The map's tree, from the live tape: sector → industry → ticker.
 *
 * Two things are deliberate here.
 *
 * **The `limit` is global, not per sector.** The wire sends the largest names
 * with their sectors already attached; taking the top `limit` of the whole
 * ranking is what gives technology four times the tiles energy has, which is
 * the market's actual shape and the shape the reference map shows. Slicing the
 * same number from each sector instead — which is what this did — drew eleven
 * equal columns and made a $4tn name the same size as a $60bn one two columns
 * over.
 *
 * **Every aggregate is over the tiles actually drawn.** A treemap's parent
 * rectangle is the union of its children, so a sector weighted by its *full*
 * constituent weight would be a rectangle its own tiles could not fill. The
 * market-wide figures — breadth, and the leader and laggard in the sentence
 * below — stay on `ApiOverview`, computed over every name the server priced,
 * however many of them this viewport draws.
 */
export function heatGroups(overview: ApiOverview | undefined, limit = Infinity): HeatSector[] {
	if (!overview) return [];

	const drawn = overview.sectors
		.flatMap((sector) =>
			sector.names.map((row) => ({
				sector: sector.name,
				tile: {
					sym: row.symbol,
					name: row.name,
					industry: row.industry || sector.name,
					nasdaqIndustry: row.industry || undefined,
					weight: row.weight,
					pct: row.pct,
					marketCap: row.marketCap
				}
			}))
		)
		.filter((entry) => entry.tile.weight > 0)
		.sort((a, b) => b.tile.weight - a.tile.weight)
		.slice(0, limit);

	const bySector = new Map<string, Map<string, HeatTile[]>>();
	for (const { sector, tile } of drawn) {
		let industries = bySector.get(sector);
		if (!industries) bySector.set(sector, (industries = new Map()));
		const tiles = industries.get(tile.industry);
		if (tiles) tiles.push(tile);
		else industries.set(tile.industry, [tile]);
	}

	return [...bySector.entries()]
		.map(([name, grouped]) => {
			const industries = [...grouped.entries()]
				.map(([industry, tiles]) => {
					const weight = tiles.reduce((sum, t) => sum + t.weight, 0);
					return { name: industry, weight, pct: weighted(tiles), tiles };
				})
				.sort((a, b) => b.weight - a.weight);

			const weight = industries.reduce((sum, i) => sum + i.weight, 0);

			return {
				name,
				weight,
				pct: weighted(industries),
				industries,
				count: industries.reduce((sum, i) => sum + i.tiles.length, 0)
			};
		})
		.sort((a, b) => b.weight - a.weight);
}

/* ---- The geometry ------------------------------------------------------- */

/**
 * The sector header: a strip of `SECTOR_HEADER` px across the top of its
 * island, the name at 12px semibold and, where the island is wide enough for
 * both, the sector's move beside it (#206). The values are the board's
 * (`project/Map.dc.html`): 23px tall, 8px of padding a side, the move shown
 * from 150px across.
 */
export const SECTOR_HEADER = 23;
/** From this width the header carries the sector's move beside its name. */
export const SECTOR_MOVE_MIN = 150;
/** Under this width a header has no room for a name worth reading. */
const SECTOR_NAME_MIN = 44;
/**
 * The header's text, for deciding whether the name and the move both fit.
 * The name is Onest at 600: "Communication Services" measured 138px at 12px,
 * 0.52em a character, so 0.55 leaves a margin. The move is Geist Mono, 0.6em
 * a glyph exactly. 16px of padding and 8px between the two.
 */
const HEAD_NAME_EM = 0.55;
const HEAD_MOVE_EM = 0.6;
const HEAD_CHROME = 24;
/** `--text-small` at the desk's scale of 1, with no lift. */
export const SECTOR_HEAD_PX = 12;
/** The smallest body a header may leave behind it. */
const MIN_BODY = 22;
/**
 * The desk between two sector islands, in px (#206; the board's 6px). Each
 * island is inset by half of it, so the map's outer edge keeps the same half.
 */
export const SECTOR_GAP = 6;
/**
 * The seam between two industries inside an island, in px: the island's own
 * surface showing through, twice the 1px each tile's border already leaves.
 * The industry strips were dropped (#206), so this seam and the hover card
 * are what still say where one industry ends — the clustering itself is kept.
 */
const INDUSTRY_GAP = 2;

export interface TileBox {
	tile: HeatTile;
	rect: Rect;
	/** Absent when the tile is too small for an 11px ticker. */
	label?: TileLabel;
}

export interface TileLabel {
	/** Font size for the ticker, in px. */
	size: number;
	/** Font size for the move under it, or absent when there is no room for it. */
	moveSize?: number;
}

export interface IndustryBox {
	industry: HeatIndustry;
	rect: Rect;
	tiles: TileBox[];
}

export interface SectorHeader {
	rect: Rect;
	/** Whether the sector's move is drawn beside its name. */
	move: boolean;
}

export interface SectorBox {
	sector: HeatSector;
	/** The island: the sector's treemap cell, inset by half of `SECTOR_GAP`. */
	rect: Rect;
	header?: SectorHeader;
	industries: IndustryBox[];
}

const inset = (rect: Rect, by: number): Rect => ({
	x: rect.x + by,
	y: rect.y + by,
	w: Math.max(0, rect.w - by * 2),
	h: Math.max(0, rect.h - by * 2)
});

/**
 * Widest advance per character in the UI face, at the weight tiles set their
 * ticker in.
 *
 * Measured rather than guessed: at 600 weight, `AAPL` runs 0.658em a character,
 * `COST` 0.680, `HSBC` 0.691, `GOOGL` 0.719. An earlier 0.62 was under all of
 * them, so a tile sized to "exactly fit" clipped the last letter — and a clipped
 * ticker is not a smaller ticker, it is a different, real one. `MMM` and `WWW`
 * still exceed this; they lose a hairline rather than the whole map losing a
 * fifth of its type size.
 *
 * Not measured at runtime, because that would make the layout depend on a DOM
 * and on fonts having loaded — and the layout is the part of this map that has
 * to stay a pure function.
 */
const GLYPH_EM = 0.72;

/**
 * `W` and `M` are the two capitals far wider than that: at 11px "NOW",
 * "PANW" and "WMB" lost a letter at both ends, since the label is centred.
 * Measured at 600 weight, W runs 0.93em and M 0.84em; both are given 0.94.
 */
const WIDE_GLYPH_EM = 0.94;

/**
 * Round capitals (`G`, `O`, `Q`) run wider than the `0.72em` average in Onest
 * 600 — `GOOG` has no narrow letters to offset them, so sizing it at `0.72em`
 * clipped the trailing `G` against narrow tile borders.
 */
const ROUND_GLYPH_EM = 0.78;

/** How wide a ticker sets, in em. Never under two characters' worth. */
const tickerWidth = (sym: string): number => {
	let em = 0;
	for (const ch of sym) {
		em +=
			ch === 'W' || ch === 'M'
				? WIDE_GLYPH_EM
				: ch === 'G' || ch === 'O' || ch === 'Q'
					? ROUND_GLYPH_EM
					: GLYPH_EM;
	}
	return Math.max(2 * GLYPH_EM, em);
};

/**
 * The same, for the move: digits are tabular, so they are narrower and even.
 * The move is set in Geist Mono since #198, every glyph 0.6em (measured), so
 * this is a margin over it rather than a measurement.
 */
const DIGIT_EM = 0.63;

/** The move is set smaller than the ticker, as on the reference map. */
const MOVE_RATIO = 0.68;

/** The 1px border on each side of a tile, which is not drawable area. */
const TILE_BORDER = 2;

/**
 * The type floor, for the ticker and the move alike (#206). Under it a tile
 * draws no label at all: it is still a button with its name and move in its
 * `aria-label`, and the hover card names it. The floor used to be 6.2px, and
 * the map carried `data-small-type` to stand outside the product's 11px floor;
 * at 1440, 76% of its characters were under 11px.
 */
export const MIN_LABEL = 11;

/** Nothing is set larger than this, however much room a $4tn name is given. */
const MAX_TICKER = 30;

/** Line height of a label, in em — `.tile`'s `line-height`. */
const LEADING = 1.04;

/** How wide the move renders, in characters: "+1.45%", "−13.03%", "+104.00%", "—". */
const moveChars = (pct: number | undefined): number => {
	if (pct === undefined) return 1;
	const size = Math.abs(pct);
	return size >= 100 ? 8 : size >= 10 ? 7 : 6;
};

/**
 * How a tile sets its own label, or nothing if it is too small for one.
 *
 * Two lines are preferred and the ticker is sized to make them fit, which is the
 * behaviour the reference map has and the reason its mid-size tiles carry a
 * number at all: sizing the ticker to fill the tile alone and *then* asking
 * whether a move fits under it always answers no, because a tile only tall
 * enough for one line of that size is, by construction, not tall enough for two.
 *
 * Neither line is set under `MIN_LABEL`. Where the move at `MOVE_RATIO` would
 * fall under it, the move is held at the floor and the ticker takes what is
 * left, still no smaller than the move; failing that, the ticker alone; failing
 * that, nothing. Both axes constrain every case, and the move constrains the
 * width more than the ticker does: "−13.03%" is seven characters against AMD's
 * three. A half-read move is the one thing on this map that would be worse than
 * no move, because "−1" and "−13" are both plausible days.
 */
export function tileLabel(rect: Rect, tile: { sym: string; pct?: number }): TileLabel | undefined {
	const usableW = rect.w - TILE_BORDER;
	const usableH = rect.h - TILE_BORDER;

	const tickerEm = tickerWidth(tile.sym);
	const moveEm = moveChars(tile.pct) * DIGIT_EM;

	// In proportion: 2.0em of height covers 1.04 leading on each line plus the
	// 1px between them.
	const both = Math.min(usableW / Math.max(tickerEm, moveEm * MOVE_RATIO), usableH / 2, MAX_TICKER);
	if (both * MOVE_RATIO >= MIN_LABEL) return { size: both, moveSize: both * MOVE_RATIO };

	// The move held at the floor, the ticker in what is left.
	if (moveEm * MIN_LABEL <= usableW) {
		const size = Math.min(
			usableW / tickerEm,
			(usableH - 1) / LEADING - MIN_LABEL,
			MAX_TICKER
		);
		if (size >= MIN_LABEL) return { size, moveSize: MIN_LABEL };
	}

	const alone = Math.min(usableW / tickerEm, usableH / 1.25, MAX_TICKER);
	return alone >= MIN_LABEL ? { size: alone } : undefined;
}

/**
 * A sector's header strip, or none: whether the island can spare the strip and
 * still have a body worth drawing, and whether it can carry the sector's move
 * beside the name — at least `SECTOR_MOVE_MIN` across, and room for the whole
 * name beside the move, because a sector name cut short to make room for a
 * figure names no sector ("Communicatio…" at 390). Otherwise the name alone,
 * ellipsised only if even that does not fit; never the move without the name.
 */
export function sectorHeader(
	island: Rect,
	sector: { name: string; pct?: number } = { name: '' },
	px = SECTOR_HEAD_PX
): SectorHeader | undefined {
	if (island.h < SECTOR_HEADER + MIN_BODY || island.w < SECTOR_NAME_MIN) return undefined;
	const both =
		(sector.name.length * HEAD_NAME_EM + moveChars(sector.pct) * HEAD_MOVE_EM) * px + HEAD_CHROME;
	return {
		rect: { x: island.x, y: island.y, w: island.w, h: SECTOR_HEADER },
		move: island.w >= SECTOR_MOVE_MIN && island.w >= both
	};
}

const below = (rect: Rect, header: Rect | undefined): Rect =>
	header ? { x: rect.x, y: rect.y + header.h, w: rect.w, h: rect.h - header.h } : rect;

/**
 * The whole map, as rectangles: sectors, then industries, then tiles.
 *
 * Three nested treemaps rather than one flat one over five hundred tickers,
 * because the grouping is the information. A flat map ranks the market by size;
 * a nested one shows that the semis moved together and the banks did not, which
 * is the reading anyone actually opens a market map for. Since #206 only the
 * sector is labelled — an island with its name across the top — and an
 * industry is a cluster of tiles with no strip of its own: the strip's height
 * goes back to the tiles, and the hover card names the industry.
 */
export function mapLayout(
	sectors: HeatSector[],
	frame: Rect,
	/** The size the sector header is set at, which the type scale and lift move. */
	headPx = SECTOR_HEAD_PX
): SectorBox[] {
	return treemap(sectors, (s) => s.weight, frame).map(({ item: sector, rect: cell }) => {
		const rect = inset(cell, SECTOR_GAP / 2);
		const header = sectorHeader(rect, sector, headPx);

		const industries = treemap(sector.industries, (i) => i.weight, below(rect, header?.rect)).map(
			({ item: industry, rect: iRect }) => ({
				industry,
				rect: iRect,
				tiles: treemap(industry.tiles, (t) => t.weight, inset(iRect, INDUSTRY_GAP / 2)).map(
					({ item: tile, rect: tRect }) => ({
						tile,
						rect: tRect,
						label: tileLabel(tRect, tile)
					})
				)
			})
		);

		return { sector, rect, header, industries };
	});
}

/**
 * The headline sentence above the map.
 *
 * Breadth is read off **the index** rather than the drawn tiles. The old version
 * counted tiles, which made "how many names are green" a fact about the map's
 * own layout — change how many tiles a column draws and the sentence changed
 * with it. `advancing`/`declining` come from the same rows the tiles do, over
 * every member of the index, which a phone draws fewer of.
 *
 * Names whose move could not be established are neither green nor red, so
 * they are not in the count; when they are most of the index the sentence says
 * that instead, because a breadth reading over a minority is not one.
 */
export function mapSentence(overview: ApiOverview | undefined): string {
	if (!overview) return 'Reading the tape…';

	const members = overview.sectors.reduce((sum, s) => sum + s.names.length, 0);
	if (!members) return 'No sector data on the tape right now.';
	if (overview.unpriced > members / 2) {
		return `The last session's move could not be established for ${overview.unpriced.toLocaleString('en-US')} of ${members.toLocaleString('en-US')} names, so most of the map is uncolored.`;
	}

	const ranked = overview.sectors
		.filter((s): s is typeof s & { pct: number } => s.pct !== undefined)
		.sort((a, b) => b.pct - a.pct);
	const leader = ranked[0];
	const laggard = ranked[ranked.length - 1];

	const total = overview.advancing + overview.declining;
	const breadth =
		total === 0
			? 'quiet'
			: overview.advancing > total * 0.6
				? 'broadly higher'
				: overview.advancing < total * 0.4
					? 'broadly lower'
					: 'mixed';

	// The denominator is the names that moved; a flat name is not in it, so it
	// is said, or 503 members read as 502 names with nothing to explain it.
	const flat = overview.unchanged ? ` (${overview.unchanged.toLocaleString('en-US')} unchanged)` : '';
	const count = total
		? `${overview.advancing.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} names green${flat}`
		: 'nothing trading';

	return `The tape is ${breadth} — ${count}, ${leader.name.toLowerCase()} leads and ${laggard.name.toLowerCase()} lags.`;
}

/**
 * What breadth leaves out, in words, so the member count and `up / down` meet
 * without a gap: members that closed exactly flat, and members whose move
 * could not be established. A clause is left out at zero, so up + down + the
 * clauses is every member.
 */
export function breadthRemainder(o: { unchanged?: number; unpriced?: number }): string[] {
	const n = (v: number) => v.toLocaleString('en-US');
	const out: string[] = [];
	if (o.unchanged) out.push(`${n(o.unchanged)} unchanged`);
	if (o.unpriced) out.push(`${n(o.unpriced)} without a move`);
	return out;
}

/* ---- The hover card ----------------------------------------------------- */

/**
 * How many of an industry's names the card lists at once.
 *
 * Enough that most industries on the map fit whole — the card's job is to read
 * the group the hovered tile sits in, not to be another screener — and few
 * enough that the card stays smaller than the sector block it floats beside.
 */
export const CARD_ROWS = 12;

/** The run of desk between the hovered tile and the card beside it, in px. */
export const CARD_GAP = 6;

export interface CardWindow {
	/** The rows to draw, in the industry's own (map) order. */
	tiles: HeatTile[];
	/** Index of the first drawn row within the industry. */
	start: number;
	/** How many of the industry's names sit above the window, and below it. */
	before: number;
	after: number;
}

/**
 * Which of an industry's names the card lists, given the one being hovered.
 *
 * The window starts at the top whenever the hovered name is inside the first
 * `max`, because the top of an industry is its largest names and those are the
 * ones that say what the group did. Past that, it is centred on the hovered
 * name and clamped to the end — the reader is in the tail and the card should
 * be too. Either way the hovered row is always in it; a card that described a
 * tile without listing it would answer a different question than the one the
 * pointer asked.
 *
 * A name that is not in the list (`index` of −1) gets the top of the industry.
 */
export function cardWindow(tiles: HeatTile[], index: number, max = CARD_ROWS): CardWindow {
	const count = Math.max(1, Math.floor(max));
	let start = 0;
	if (index >= count) {
		start = Math.min(index - Math.floor((count - 1) / 2), tiles.length - count);
	}
	const end = Math.min(tiles.length, start + count);
	return { tiles: tiles.slice(start, end), start, before: start, after: tiles.length - end };
}

export interface CardSize {
	w: number;
	h: number;
}

const clampTo = (value: number, lo: number, hi: number): number =>
	Math.max(lo, Math.min(value, hi));

/**
 * Where the card goes: its top-left corner, in the same coordinates as `tile`
 * and `box`.
 *
 * Beside the tile and never over it — the tile is what the reader is looking
 * at, and a card that covered it would hide the one thing it describes. Right
 * of the tile first, flipping to the left when that would cross the box's right
 * edge. Its top lines up with the tile's top, and flips to line its bottom up
 * with the tile's bottom when that would cross the box's floor; whatever is
 * left over is clamped inside the box.
 *
 * A tile too wide for the card to fit on either side — only the largest few
 * names, on a narrow map — takes it below, then above. Only if none of the four
 * sides has room does the card overlap the tile, pinned to whichever side of the
 * box is further from it; staying inside the map outranks staying off the tile,
 * because a card cut off by the map's edge is unreadable, where one over the
 * corner of a large tile hides a corner.
 */
export function cardPlacement(
	tile: Rect,
	card: CardSize,
	box: Rect,
	gap = CARD_GAP
): { x: number; y: number } {
	const boxRight = box.x + box.w;
	const boxBottom = box.y + box.h;

	const right = tile.x + tile.w + gap;
	const left = tile.x - gap - card.w;
	const fitsRight = right + card.w <= boxRight;
	const fitsLeft = left >= box.x;

	if (fitsRight || fitsLeft) {
		const top = tile.y + card.h <= boxBottom ? tile.y : tile.y + tile.h - card.h;
		return { x: fitsRight ? right : left, y: clampTo(top, box.y, boxBottom - card.h) };
	}

	const startX = tile.x + card.w <= boxRight ? tile.x : tile.x + tile.w - card.w;
	const x = clampTo(startX, box.x, boxRight - card.w);

	const under = tile.y + tile.h + gap;
	const over = tile.y - gap - card.h;
	if (under + card.h <= boxBottom) return { x, y: under };
	if (over >= box.y) return { x, y: over };

	const roomRight = boxRight - (tile.x + tile.w);
	const roomLeft = tile.x - box.x;
	return {
		x: roomRight >= roomLeft ? clampTo(boxRight - card.w, box.x, boxRight) : box.x,
		y: clampTo(tile.y, box.y, boxBottom - card.h)
	};
}
