import type { ApiBar, ApiSectorHeat } from '$lib/data/api';
import { positions } from './chart';
import { direction } from './format';
import { dayValue } from './macro';
import { sessionTag, type TapeSession } from './session';

/**
 * The market around the open name: the terminal's right rail.
 *
 * Nothing else on the terminal answers "is this name moving, or is the market
 * moving it?" — the quote header says how far it went, and the read says what
 * eleven checks make of it, but neither says against what. The rail does, with
 * three day moves read from one feed: the name's, its sector's and the
 * market's. The sentence under the bars is built here so it can be tested.
 *
 * ## Funds, not indices
 *
 * Every figure is a fund's quote. SPY trades at about a tenth of the S&P 500's
 * level, so its price is not the index's and the rail never presents it as
 * one; its *move* tracks the index's to within the fund's costs, which is why
 * comparing day moves against it is fair. The sector is the Select Sector SPDR
 * that holds the name, as State Street partitions SPY — the same membership
 * the map draws — and never a mapping from Nasdaq's sector label, which is a
 * different scheme.
 */

/** The benchmark, and the fund every comparison here is made against. */
export const MARKET = 'SPY';

/** The four index funds the rail opens with, in the order it draws them. */
export const INDEX_FUNDS = [
	{ symbol: 'SPY', index: 'S&P 500' },
	{ symbol: 'QQQ', index: 'Nasdaq 100' },
	{ symbol: 'DIA', index: 'Dow 30' },
	{ symbol: 'IWM', index: 'Russell 2000' }
] as const;

/**
 * The word each context block's heading ends on: "Today" while the session is
 * open, the session's own word outside it ("After hours", "Market closed"),
 * and nothing before the tape has said which. One function so the index
 * funds and the name against its market cannot label one moment two ways.
 */
export function contextTag(session: TapeSession | undefined): string | undefined {
	return session === 'regular' ? 'Today' : sessionTag(session);
}

/**
 * Whether a fund with no line should draw a dash. Only during the session,
 * where a failed or empty read means "absent"; before the open, after the
 * close and overnight no line is *expected* for a fund the session has not
 * traded, so the cell is left empty, not dashed. Before the tape has named
 * the session, a missing line is still an absence.
 */
export function dashForNoLine(session: TapeSession | undefined): boolean {
	return session === undefined || session === 'regular';
}

/**
 * The caption's clause about the lines, outside the session: the lines are
 * the regular session's, so with none drawn it says when they start rather
 * than describing a line that is not there.
 */
export function linesCaption(drawn: boolean): string {
	return drawn
		? 'the lines are the regular session only'
		: "the lines are the regular session's, drawn from the open";
}

/** The Select Sector SPDR that holds a name, and the GICS sector it is. */
export interface SectorOf {
	fund: string;
	sector: string;
}

/**
 * State Street writes a share class `BRK.B`; Nasdaq writes `BRK/B`, and a URL
 * may carry either. Compared with the separator ignored.
 */
const spelling = (symbol: string) => symbol.toUpperCase().replace(/[./-]/g, '');

/**
 * The sector fund for a symbol, from the tape's S&P 500 membership.
 *
 * A sector fund is its own sector's fund, so XLF answers XLF. Anything else
 * not in the membership answers nothing — SPY, QQQ, a listing outside the
 * index — and the caller says so rather than guessing: a name outside the
 * S&P 500 has no GICS sector in this data at all.
 */
export function sectorOf(
	symbol: string,
	sectors: Pick<ApiSectorHeat, 'name' | 'fund' | 'names'>[]
): SectorOf | undefined {
	if (!symbol) return undefined;
	const sym = spelling(symbol);

	const own = sectors.find((s) => spelling(s.fund) === sym);
	if (own) return { fund: own.fund, sector: own.name };

	const holder = sectors.find((s) => s.names.some((n) => spelling(n.symbol) === sym));
	return holder ? { fund: holder.fund, sector: holder.name } : undefined;
}

/* ---- The sentence ------------------------------------------------------ */

export interface RelativeInput {
	symbol: string;
	/** The name's own move, in percent. */
	pct?: number;
	/** The name's sector fund, when it has one; its move may still be absent. */
	sector?: { fund: string; pct?: number };
	/**
	 * Membership is known and the name is not in the S&P 500. Distinct from
	 * `sector` merely being absent, which is also what a tape that has not
	 * answered looks like — and that is not a fact about the name.
	 */
	outside?: boolean;
	/** SPY's move, in percent. */
	market?: number;
}

/** Closer than this, in points, and two moves read as the same move at one decimal. */
const IN_LINE = 0.05;

const points = (diff: number) => Math.abs(diff).toFixed(1);

/** `ahead of its sector by 0.4`, or `in line with the market`. */
function clause(diff: number, what: string): { text: string; numeric: boolean } {
	if (Math.abs(diff) < IN_LINE) return { text: `in line with ${what}`, numeric: false };
	return { text: `${diff > 0 ? 'ahead of' : 'behind'} ${what} by ${points(diff)}`, numeric: true };
}

/**
 * One sentence: how the name's move compares with its sector's and the
 * market's, in percentage points.
 *
 * "AAPL is behind its sector by 0.4 points and ahead of the market by 0.8."
 * The unit is said once, on the first figure. A comparison with a missing
 * side is not made and the sentence says which side is missing, because
 * "in line with the market" from a market with no quote would be a verdict on
 * nothing. Pending is not this function's business — the rail draws a
 * skeleton until the inputs settle — so everything absent here is absent.
 */
export function relativeSentence(input: RelativeInput): string {
	const { symbol, pct, sector, outside, market } = input;

	if (symbol === MARKET) {
		return `${MARKET} is the market here: the S&P 500 fund every name is measured against.`;
	}
	if (pct === undefined) return `${symbol} has no move to compare.`;

	const isFund = sector?.fund === symbol;
	const clauses: { text: string; numeric: boolean }[] = [];
	const notes: string[] = [];

	if (sector && !isFund) {
		if (sector.pct === undefined) notes.push(`${sector.fund} has no move to compare.`);
		else clauses.push(clause(pct - sector.pct, 'its sector'));
	}
	if (market === undefined) notes.push(`${MARKET} has no move to compare.`);
	else clauses.push(clause(pct - market, 'the market'));

	const first = clauses.findIndex((c) => c.numeric);
	if (first >= 0) clauses[first] = { ...clauses[first], text: `${clauses[first].text} points` };

	const lead = isFund ? `${symbol} is its sector's fund` : symbol;
	let main = '';
	if (clauses.length) {
		const said = clauses.map((c) => c.text).join(' and ');
		main = isFund ? `${lead}, and it is ${said}.` : `${lead} is ${said}.`;
	} else if (isFund) {
		main = `${lead}.`;
	}

	if (outside) {
		notes.unshift(
			`${main ? 'It' : symbol} is not in the S&P 500, so there is no sector fund to compare.`
		);
	}

	return [main, ...notes].filter(Boolean).join(' ');
}

/* ---- The bars ---------------------------------------------------------- */

/**
 * The half-width of the bars' scale, in percent: the largest move drawn, and
 * never less than one point.
 *
 * Without the floor a quiet session fills the bars edge to edge — a 0.04% move
 * would look like a rout — and the bars exist to compare three moves, not to
 * magnify one.
 */
export function barExtent(moves: (number | undefined)[]): number {
	return Math.max(1, ...moves.filter((m): m is number => m !== undefined).map(Math.abs));
}

/* ---- The sparklines --------------------------------------------------- */

export interface Spark {
	/** `[x, y]` per close, each from 0 to 1, `y` from the top. */
	points: [number, number][];
	/** Where the previous close sits, from the top; absent when it is not known. */
	base?: number;
	/** The last close against the previous one; absent without a previous close. */
	dir?: 'up' | 'down';
}

/**
 * An index fund's session as a sparkline: the `1D` closes placed on the
 * session's clock, as the price chart places them, and scaled so the previous
 * close is always inside the box — the dashed line the session is read
 * against. Nothing for a session with no bars.
 */
export function sparkline(bars: ApiBar[] | undefined, prevClose?: number): Spark | undefined {
	if (!bars?.length) return undefined;

	const closes = bars.map((b) => b.close);
	const levels = prevClose === undefined ? closes : [...closes, prevClose];
	const lo = Math.min(...levels);
	const span = Math.max(...levels) - lo;
	const y = (v: number) => (span ? 1 - (v - lo) / span : 0.5);

	const xs = positions(bars, '1D');
	return {
		points: closes.map((c, i) => [xs[i], y(c)]),
		base: prevClose === undefined ? undefined : y(prevClose),
		dir: prevClose === undefined ? undefined : direction(closes[closes.length - 1] - prevClose)
	};
}

/* ---- Rates ------------------------------------------------------------- */

/**
 * "today", "tomorrow" or "in 12 days" — calendar days from the server's
 * `today` to a `YYYY-MM-DD`. Nothing for a date already past or unreadable.
 */
export function daysUntil(today: string, date: string): string | undefined {
	const days = Math.round((dayValue(date) - dayValue(today)) / 86_400_000);
	if (!Number.isFinite(days) || days < 0) return undefined;
	if (days === 0) return 'today';
	if (days === 1) return 'tomorrow';
	return `in ${days} days`;
}

/** The par yield at one tenor of a published curve, or nothing. */
export function yieldAt(
	points: { tenor: string; yield: number }[] | undefined,
	tenor: string
): number | undefined {
	return points?.find((p) => p.tenor === tenor)?.yield;
}
