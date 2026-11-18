import { NONE } from './format';
import { SITE } from './shareCard';
import type { Rect } from './treemap';

/**
 * The map's share card (#271): the S&P 500 as the Map draws it, at 1600 × 900
 * — its title, each sector's strip and each tile's label. The card's
 * decisions, none of its figures.
 *
 * The figures are the Map's. The tree is `heatGroups` over the same live
 * overview, the rectangles are `mapLayout` at the card's size, each fill is
 * `heatColor` (or the panel, for a name with no move), the sector averages
 * are the tree's and the breadth is the overview's. What is decided here is
 * only what text a rectangle has room for, and that is decided from widths
 * the card measured (`textWidth` in the browser, any function in a test), so
 * the rules stay pure and testable.
 *
 * ## The rules (owner's board of 18 November 2026, "Share cards")
 *
 * A tile's ticker is set at the smallest of 30px, the tile's width ÷ 3.4, its
 * height ÷ 2.2 and the size at which the ticker fits with 3px clear each
 * side, and not at all under 8.5px. Its move goes under it at 0.74 of the
 * ticker, only at 8px or more and only where it too fits with 3px clear. The
 * width and height in the first two terms are the tile's treemap cell; the
 * clearance is measured inside the drawn tile, which is the cell less the
 * 1px seam each side the Map's tiles leave — so no label reaches its edge.
 *
 * A sector's strip carries its name in capitals and its average move beside
 * it; where that does not fit, a short form with the move; then the full
 * name alone, then the short form alone; then the short form cut with an
 * ellipsis; then nothing. Never past its own island, so never over a
 * neighbour's strip.
 */

/** Copy link, for the map. */
export const MAP_LINK = `${SITE}/map`;

/* ---- Tile labels -------------------------------------------------------- */

/** The largest ticker, px. */
export const TICKER_MAX = 30;
/** No ticker under this, px. */
export const TICKER_MIN = 8.5;
/** No move under this, px. */
export const MOVE_MIN = 8;
/** The move's size against the ticker's. */
export const MOVE_RATIO = 0.74;
/** Clear space either side of a line, px. */
export const LABEL_CLEAR = 3;
/** The seam between two tiles: each tile is drawn its cell less this, each side. */
export const TILE_SEAM = 1;
/** The width and height divisors: a ticker is at most width ÷ 3.4 and height ÷ 2.2. */
const WIDTH_DIV = 3.4;
const HEIGHT_DIV = 2.2;

/**
 * Where a label's lines sit against the tile's middle, in ems of the ticker:
 * the board's measured baselines. A ticker alone is centred on its capitals;
 * with a move, the pair is centred from the ticker's cap line to the move's
 * baseline.
 */
const ALONE_BASELINE = 0.36;
const PAIR_TICKER_BASELINE = -0.187;
const PAIR_MOVE_BASELINE = 0.956;
/** The capitals' height, in ems, for the label's top edge. */
export const CAP_EM = 0.74;

export interface TileLabelInput {
	/** The tile's treemap cell. */
	cell: Rect;
	/** The ticker's advance at 1px, measured in the face it is set in. */
	tickerEm: number;
	/** The move's advance at 1px, or absent where the tile has no move to set. */
	moveEm?: number;
}

export interface CardTileLabel {
	/** The tile as drawn: its cell less the seam. */
	tile: Rect;
	/** The middle the lines are set on. */
	x: number;
	ticker: { size: number; y: number; width: number };
	move?: { size: number; y: number; width: number };
}

/** The tile as the card draws it: its cell less `TILE_SEAM` each side. */
export function drawnTile(cell: Rect): Rect {
	return {
		x: cell.x + TILE_SEAM,
		y: cell.y + TILE_SEAM,
		w: Math.max(0, cell.w - 2 * TILE_SEAM),
		h: Math.max(0, cell.h - 2 * TILE_SEAM)
	};
}

/**
 * A tile's ticker and move, sized and placed, or nothing where the ticker
 * would be under `TICKER_MIN`. Baselines (`y`) are absolute; `x` is the
 * middle both lines are centred on.
 */
export function mapTileLabel({ cell, tickerEm, moveEm }: TileLabelInput): CardTileLabel | undefined {
	const tile = drawnTile(cell);
	const room = tile.w - 2 * LABEL_CLEAR;
	if (!(tickerEm > 0) || room <= 0) return undefined;

	const size = Math.min(TICKER_MAX, cell.w / WIDTH_DIV, cell.h / HEIGHT_DIV, room / tickerEm);
	if (!(size >= TICKER_MIN)) return undefined;

	const x = tile.x + tile.w / 2;
	const cy = tile.y + tile.h / 2;
	const moveSize = size * MOVE_RATIO;
	const moveFits =
		moveEm !== undefined &&
		moveEm > 0 &&
		moveSize >= MOVE_MIN &&
		moveEm * moveSize <= room &&
		cy + PAIR_MOVE_BASELINE * size <= tile.y + tile.h - LABEL_CLEAR &&
		cy + (PAIR_TICKER_BASELINE - CAP_EM) * size >= tile.y + LABEL_CLEAR;

	if (moveFits) {
		return {
			tile,
			x,
			ticker: { size, y: cy + PAIR_TICKER_BASELINE * size, width: tickerEm * size },
			move: { size: moveSize, y: cy + PAIR_MOVE_BASELINE * size, width: moveEm * moveSize }
		};
	}
	return { tile, x, ticker: { size, y: cy + ALONE_BASELINE * size, width: tickerEm * size } };
}

/* ---- Sector strips ------------------------------------------------------ */

/** The short forms the board uses where a sector's full name does not fit. */
export const SECTOR_SHORT: Record<string, string> = {
	'Information Technology': 'Technology',
	'Consumer Discretionary': 'Consumer Disc.',
	'Communication Services': 'Communication',
	'Consumer Staples': 'Staples',
	'Real Estate': 'Real Est.'
};

/** The strip's inner padding, each side, px — the Map's header's. */
export const STRIP_PAD = 8;
/** Between the name and the move, px. */
export const STRIP_GAP = 7;

export interface SectorStrip {
	/** The name as set, in capitals. */
	name: string;
	/** The move beside it, formatted; absent where it was dropped. */
	move?: string;
}

/**
 * What a sector's strip says in `width` px of island, or nothing.
 * `measureName` and `measureMove` are the card's (`textWidth` in its faces).
 */
export function sectorStrip(
	sector: { name: string; move: string },
	width: number,
	measureName: (text: string) => number,
	measureMove: (text: string) => number
): SectorStrip | undefined {
	// A hundredth of a pixel for the arithmetic, which nothing on screen resolves.
	const room = width - 2 * STRIP_PAD + 0.01;
	if (room <= 0.01) return undefined;
	const full = sector.name.toUpperCase();
	const short = (SECTOR_SHORT[sector.name] ?? sector.name).toUpperCase();
	// A sector with no average is a dash, as the Map's header says it.
	const move = sector.move || NONE;
	const moveW = measureMove(move) + STRIP_GAP;

	const names = full === short ? [full] : [full, short];
	for (const name of names) if (measureName(name) + moveW <= room) return { name, move };
	for (const name of names) if (measureName(name) <= room) return { name };

	// Cut, as the Map's header ellipsises: never a different word, never past the edge.
	for (let n = short.length - 1; n >= 2; n--) {
		const cut = `${short.slice(0, n).trimEnd()}…`;
		if (measureName(cut) <= room) return { name: cut };
	}
	return undefined;
}

/* ---- Title -------------------------------------------------------------- */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

/** `2026-11-13` → "Friday, November 13 2026". A calendar date: split, never moved by a zone. */
export function sessionLong(iso: string | undefined): string | undefined {
	const m = iso && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!m) return undefined;
	const y = Number(m[1]);
	const mo = Number(m[2]);
	const d = Number(m[3]);
	if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
	const day = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
	return `${WEEKDAYS[day]}, ${MONTHS[mo - 1]} ${d} ${y}`;
}

export interface MapCardTitle {
	title: string;
	/** The session's date beside a close's title; absent in the session, or when undated. */
	date?: string;
}

/**
 * The card's title. In the session the Map's colours are today's moves at the
 * tape's reading, so it says that time on the reader's clock ("The S&P 500 at
 * 2:32 PM PST", `time` from `readingTime`). Outside it they are the last
 * regular close, so it says so with that session's date — a market date,
 * which no zone moves. An undated close is said without a date, and a session
 * with no reading time without a time — never a guess.
 */
export function mapCardTitle(
	session: string | undefined,
	lastSession: string | undefined,
	time: string | undefined
): MapCardTitle {
	// In the session with no reading time there is no time to state: the index, unstamped.
	if (session === 'regular') return { title: time ? `The S&P 500 at ${time}` : 'The S&P 500' };
	return { title: 'The S&P 500 at the close', date: sessionLong(lastSession) };
}
