import { NONE } from './format';
import { SITE } from './shareCard';
import type { Rect } from './treemap';

/**
 * The map's share card (#271, revised for the feed in #293): the S&P 500 as
 * the Map draws it, at 1600 × 900 — its header, each sector's strip and each
 * tile's label. The card's decisions, none of its figures.
 *
 * The figures are the Map's. The tree is `heatGroups` over the same live
 * overview, the rectangles are `mapLayout` at the card's size, each fill is
 * `heatColor` (or the panel, for a name with no move), the sector averages
 * are the tree's and the breadth is the overview's. What is decided here is
 * only what text a rectangle has room for, and that is decided from widths
 * the card measured (`textWidth` in the browser, any function in a test), so
 * the rules stay pure and testable.
 *
 * ## The rules (owner's board of 22 November 2026, `Share-Map-X.dc.html`)
 *
 * X draws the card about 390px wide in a phone's feed, a quarter of its size,
 * so a label is only worth drawing where a quarter of it can still be read.
 * #271 labelled as many tiles as would take a ticker, down to 8.5px; #293
 * reverses that and labels only the tiles that can carry 26px.
 *
 * A tile's ticker is set at the smallest of 54px, the tile's width ÷ 3.4, its
 * height ÷ 2.2 and the size at which the ticker fits with 5px clear each
 * side, and not at all under 26px. Its move goes under it at 0.74 of the
 * ticker, only at 22px or more and only where it too fits with 5px clear.
 * The width and height in the first two terms are the tile's treemap cell;
 * the clearance is measured inside the drawn tile, which is the cell less the
 * 1px seam each side the Map's tiles leave — so no label reaches its edge.
 *
 * A sector's strip carries its name in capitals: the full name at 22px; where
 * that does not fit, the short form at 22px; where that does not, the short
 * form at 18px; else nothing. The average move follows the name, at the
 * name's size, only where both fit. Never past its own island, so never over
 * a neighbour's strip.
 */

/** Copy link, for the map. */
export const MAP_LINK = `${SITE}/map`;

/* ---- Tile labels -------------------------------------------------------- */

/** The largest ticker, px. */
export const TICKER_MAX = 54;
/** No ticker under this, px: about 6.5px in the feed. */
export const TICKER_MIN = 26;
/** No move under this, px. */
export const MOVE_MIN = 22;
/** The move's size against the ticker's. */
export const MOVE_RATIO = 0.74;
/** Clear space either side of a line, px (#293). */
export const LABEL_CLEAR = 5;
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
/** A sector name's size, px, and the one size it may step down to for the short form. */
export const STRIP_PX = 22;
export const STRIP_SMALL_PX = 18;

export interface SectorStrip {
	/** The name as set, in capitals. */
	name: string;
	/** The size both are set at, px. */
	size: number;
	/** The move beside it, formatted; absent where it was dropped. */
	move?: string;
}

/**
 * What a sector's strip says in `width` px of island, or nothing.
 * `measureName` and `measureMove` are the card's (`textWidth` in its faces),
 * taking the text and the size it is set at.
 */
export function sectorStrip(
	sector: { name: string; move: string },
	width: number,
	measureName: (text: string, size: number) => number,
	measureMove: (text: string, size: number) => number
): SectorStrip | undefined {
	// A hundredth of a pixel for the arithmetic, which nothing on screen resolves.
	const room = width - 2 * STRIP_PAD + 0.01;
	if (room <= 0.01) return undefined;
	const full = sector.name.toUpperCase();
	const short = (SECTOR_SHORT[sector.name] ?? sector.name).toUpperCase();
	// A sector with no average is a dash, as the Map's header says it.
	const move = sector.move || NONE;

	const tries: [string, number][] = [
		[full, STRIP_PX],
		[short, STRIP_PX],
		[short, STRIP_SMALL_PX]
	];
	const pick = tries.find(([name, size]) => measureName(name, size) <= room);
	if (!pick) return undefined;
	const [name, size] = pick;
	return measureName(name, size) + STRIP_GAP + measureMove(move, size) <= room ? { name, size, move } : { name, size };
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

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-11-13` → "Nov 13 2026", the header's date. A calendar date: split, never moved by a zone. */
export function sessionShort(iso: string | undefined): string | undefined {
	const m = iso && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!m) return undefined;
	const mo = Number(m[2]);
	const d = Number(m[3]);
	if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
	return `${SHORT_MONTHS[mo - 1]} ${d} ${m[1]}`;
}

export interface MapCardTitle {
	/** "S&P 500", set large. */
	title: string;
	/** When the colours are from, beside it ("at the close · Nov 13 2026"); absent when there is nothing to say. */
	when?: string;
	/** The session's date, long, for the card's accessible label; absent in the session, or when undated. */
	date?: string;
}

/**
 * The card's one-line header (#293). In the session the Map's colours are
 * today's moves at the tape's reading, so it says that time on the reader's
 * clock ("at 2:32 PM PST", `time` from `readingTime`). Outside it they are
 * the last regular close, so it says so with that session's date — a market
 * date, which no zone moves. An undated close is said without a date, and a
 * session with no reading time without a time — never a guess.
 */
export function mapCardTitle(
	session: string | undefined,
	lastSession: string | undefined,
	time: string | undefined
): MapCardTitle {
	const title = 'S&P 500';
	if (session === 'regular') return time ? { title, when: `at ${time}` } : { title };
	const short = sessionShort(lastSession);
	return { title, when: short ? `at the close · ${short}` : 'at the close', date: sessionLong(lastSession) };
}

/** The index funds the header names, in order (#293: DIA and IWM are not on the card). */
export const HEADER_FUNDS = ['SPY', 'QQQ'] as const;
