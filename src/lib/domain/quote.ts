import type { ApiEarningsDate, ApiExtended } from '$lib/data/api';
import { peg, type SymbolView } from '$lib/data/view';
import {
	cap,
	direction,
	monthDay,
	NONE,
	num,
	numOr,
	pct as fmtPct,
	pctOr,
	shares,
	signedOr
} from './format';
import { rangePosition, rangePositionLabel } from './weekRange';

/**
 * The quote header and the key-statistics grid, formatted.
 *
 * Pure: everything comes in as arguments so this stays unit-testable and the
 * caller owns the fetching. That matters more than it used to — this module used
 * to reach into the state layer *and* into the simulated dataset behind it, so
 * there was no way to test it without the fixture.
 */

/**
 * A label/value pair for the stat grids.
 *
 * The `sim` flag this used to carry is gone. It marked a value as simulated with
 * a dotted underline, which was necessary while the grid was genuinely mixed —
 * nine rows real, three invented whatever you did. Every row has a real source
 * now, so the flag has nothing left to mark and a mark that is never set is
 * worse than no mark: it implies the absence of one is a claim.
 *
 * `note` replaces it with the disclosure that is actually true of real data —
 * how old a figure is. Short interest is published fortnightly and can be three
 * weeks stale, which is a fact about the number rather than a defect in it.
 */
export interface Stat {
	k: string;
	v: string;
	note?: string;
}

export interface AfterHours {
	session: 'pre' | 'post';
	last: string;
	change: string;
	changePct: string;
	/** Absent with no percent: a dash takes no colour. */
	dir?: 'up' | 'down';
	/** When the print traded, epoch ms; the header puts it on the reader's clock. Absent: no time shown. */
	tradedAt?: number;
	/** How long the server holds a read of it, ms (`ApiExtended.refreshMs`). */
	refreshMs?: number;
}

export interface QuoteView {
	symbol: string;
	name: string;
	/**
	 * The identity tag beside the name: Nasdaq's industry ("Computer
	 * Manufacturing"), the label the map draws on the same name's tile, so the
	 * two cannot name a company differently. Its coarse sector ("Technology")
	 * only where no industry is published (most funds, some ADRs). Absent when
	 * neither is, and the header then draws no tag rather than a dash.
	 */
	tag?: string;
	/**
	 * The listing's exchange beside the symbol, in the label style ("NASDAQ",
	 * "NYSE"): Nasdaq's quote page's own word, with its market tier ("-GS")
	 * left off (`exchangeLabel`). Absent when the quote page did not answer.
	 */
	exchange?: string;
	last: string;
	change: string;
	changePct: string;
	/** Absent when no price has arrived — there is no direction to colour yet. */
	dir?: 'up' | 'down';
	/**
	 * The extended-hours line, or nothing.
	 *
	 * Absent mid-session and absent for a name that did not trade outside hours.
	 * The version this replaced rendered `signed(change * 0.12)` — twelve percent
	 * of the day's move, labelled "after hours". That figure had no referent at
	 * all; it was not a price anything traded at.
	 */
	afterHours?: AfterHours;
	/**
	 * No price has arrived for this symbol yet.
	 *
	 * The header's price and the session cells both wait on the snapshot, and
	 * both read this one flag rather than each working the condition out.
	 */
	pricePending: boolean;
	/**
	 * The header's stat grid, four by two (#202): Open, High, Low, Prev close;
	 * Volume, Mkt cap, 52-wk range, Earnings.
	 */
	strip: StripCell[];
	/**
	 * The strip's session cells — open, high, low, previous close, volume.
	 *
	 * The same objects as the head of `strip`, not a second formatting of them.
	 * Below 768 the header hides its strip, and Overview draws these as its
	 * Session block, so the phone still has the day's range somewhere.
	 */
	session: StripCell[];
}

/**
 * A strip cell, tagged with the read it came from.
 *
 * The strip mixes two requests that land at different times — the price
 * snapshot and the composed company record — and the header cannot tell "this
 * is still loading" from "there is none" without knowing which. Tagging happens
 * here because this is where the two are interleaved; recovering it in the
 * component would mean matching on labels.
 */
export type StripCell = {
	k: string;
	v: string;
	from: 'snapshot' | 'company';
	/**
	 * The 52-week cell's bar: its two ends and where the headline's price sits
	 * between them (`domain/weekRange.ts`). Absent on every other cell, and on
	 * this one when the low or the high is — the cell is then a dash, no bar.
	 */
	range?: WeekRange;
};

export interface WeekRange {
	low: string;
	high: string;
	/** 0–1, clamped; absent with no price yet, and the track draws no marker. */
	at?: number;
	/** The bar's accessible name, stating the position. */
	label: string;
}

export function quoteView(view: SymbolView | undefined): QuoteView {
	const symbol = view?.symbol ?? '';
	const c = view?.company;

	const session: StripCell[] = [
		// Open/high/low/prev were fabricated off the last price because nothing
		// supplied them (`px * 1.008` for the high, and so on). The snapshot
		// supplies all four, so the fabrications are gone rather than demoted
		// to fallbacks: a session with no reported range shows a dash.
		{ k: 'Open', v: numOr(view?.open), from: 'snapshot' },
		{ k: 'High', v: numOr(view?.high), from: 'snapshot' },
		{ k: 'Low', v: numOr(view?.low), from: 'snapshot' },
		{ k: 'Prev close', v: numOr(view?.prevClose), from: 'snapshot' },
		// The session's own volume, where this used to show *average* volume
		// under a label reading "Vol".
		{ k: 'Volume', v: shares(view?.volume), from: 'snapshot' }
	];

	return {
		symbol,
		// The symbol is its own best label until the company record lands. It is
		// not a placeholder for a name — it *is* the name, shorter.
		name: view?.name ?? symbol,
		tag: view?.industry || view?.sector || undefined,
		exchange: exchangeLabel(c?.exchange),
		last: numOr(view?.px),
		change: signedOr(view?.change),
		changePct: pctOr(view?.pct),
		dir: view?.pct === undefined ? undefined : direction(view.pct),
		afterHours: afterHoursOf(view?.extended),
		pricePending: view?.pending === true && view?.px === undefined,
		strip: [
			...session,
			{ k: 'Mkt cap', v: cap(c?.marketCap), from: 'company' },
			weekRangeCell(view?.px, c?.week52Low, c?.week52High),
			{ k: 'Earnings', v: nextDate(c?.earnings), from: 'company' }
		],
		session
	};
}

/** The next report's date, marked when it is a projection rather than an announcement. */
function nextDate(earnings: ApiEarningsDate | undefined): string {
	if (!earnings) return NONE;
	return earnings.estimated ? `${monthDay(earnings.date)} est.` : monthDay(earnings.date);
}

function afterHoursOf(extended: ApiExtended | undefined): AfterHours | undefined {
	if (!extended || extended.session === 'closed' || extended.px === undefined) return undefined;

	return {
		session: extended.session,
		last: numOr(extended.px),
		change: signedOr(extended.change),
		changePct: pctOr(extended.pct),
		// The colour follows the percent the line prints; no percent, no colour.
		dir: extended.pct === undefined ? undefined : direction(extended.pct),
		tradedAt: extended.tradedAt,
		refreshMs: extended.refreshMs
	};
}

/**
 * The 52-week cell. Its text form ("243 – 359") is kept as `v` for anything
 * that reads the cell as words; the header draws `range` as a bar. The ends
 * are whole numbers, as the strip printed them, so the bar has room at 1024.
 */
function weekRangeCell(px: number | undefined, lo: number | undefined, hi: number | undefined): StripCell {
	const cell: StripCell = { k: '52-wk range', v: NONE, from: 'company' };
	if (lo === undefined || hi === undefined) return cell;
	const low = num(lo, 0);
	const high = num(hi, 0);
	const at = rangePosition(px, lo, hi);
	return {
		...cell,
		v: `${low} – ${high}`,
		range: { low, high, at, label: rangePositionLabel(at, num(lo), num(hi)) }
	};
}

/**
 * The exchange as the label beside the symbol reads it: Nasdaq's quote page
 * says `NASDAQ-GS`, and the tier after the hyphen (Global Select, Global
 * Market, Capital Market) is a listing standard, not the venue's name.
 * `PSE` is the page's word for NYSE Arca (once the Pacific Stock
 * Exchange), where SPY lists; it is printed as the venue is called today.
 * Anything else is printed as the page says it, in capitals.
 */
export function exchangeLabel(exchange: string | undefined): string | undefined {
	const word = exchange?.trim().toUpperCase();
	if (!word) return undefined;
	if (word === 'PSE') return 'NYSE ARCA';
	return word.replace(/^NASDAQ-(GS|GM|CM)$/, 'NASDAQ');
}

/**
 * Overview's key-statistics grid: size, valuation, income and range.
 *
 * Every row is one no other block on the tab repeats. Valuation was a block of
 * its own, and three of its four rows were already here; PEG, the one that was
 * not, moved in beside the P/E it divides. Short interest and implied vol went
 * to Signals → Positioning, which draws them with their as-of date and their
 * rank, and the next report date to the header strip and the Earnings tab, which
 * carry it at every width.
 *
 * Market cap and the 52-week bounds are on the header strip too — at desk
 * width. Below 768 that strip is hidden and this grid is their only home.
 */
export function statistics(view: SymbolView | undefined): Stat[] {
	const c = view?.company;

	return [
		{ k: 'Market cap', v: cap(c?.marketCap) },
		{ k: 'P/E trailing', v: numOr(c?.peTTM, 1) },
		{ k: 'P/E forward', v: numOr(c?.peForward, 1) },
		// It used to be `pe / (forwardPe * 0.4)`, which contains no growth term
		// and so was not a PEG ratio — it was the P/E scaled by a constant.
		// `peg()` in `view.ts` divides trailing P/E by forward earnings growth,
		// and returns nothing when growth is absent or non-positive, because PEG
		// measured against shrinking earnings reads as "cheap" and means the
		// opposite.
		{ k: 'PEG (fwd growth)', v: numOr(view ? peg(view) : undefined, 2) },
		{ k: 'EPS (ttm)', v: numOr(c?.epsTTM) },
		{ k: 'Dividend yield', v: c?.dividendYield ? `${c.dividendYield.toFixed(2)}%` : NONE },
		{ k: 'Beta (5y)', v: numOr(c?.beta) },
		{ k: '52-week low', v: numOr(c?.week52Low) },
		{ k: '52-week high', v: numOr(c?.week52High) },
		{ k: 'Avg volume', v: shares(c?.avgVolume) }
	];
}

/**
 * The Overview tab's performance block.
 *
 * These were `d.pct` multiplied by 1.4, 3.1, 6.4 and 8.2 — the day's move scaled
 * by four constants, presented as trailing returns over four windows. The real
 * record carries 5-day, 1-, 3-, 6-month and 1-year returns.
 *
 * Note the relabelling: the old block claimed a **YTD** figure, and there is no
 * year-to-date return in the record. Rather than label `y1` as YTD — a different
 * window that happens to be a similar length — the row says what it is.
 */
export function performance(view: SymbolView | undefined): Stat[] {
	const r = view?.company?.returns;

	return [
		{ k: 'Today', v: pctOr(view?.pct) },
		{ k: '5 sessions', v: pctOr(r?.d5) },
		{ k: '1 month', v: pctOr(r?.m1) },
		{ k: '3 months', v: pctOr(r?.m3) },
		{ k: '6 months', v: pctOr(r?.m6) },
		{ k: '1 year', v: pctOr(r?.y1) },
		{
			k: 'vs S&P (5d)',
			v: pctOr(r?.relative5d),
			note: r?.relative5d === undefined ? undefined : 'excess return'
		}
	];
}

/** Kept for the header's percentage, which wants an unsigned string. */
export const changePctLabel = (pct: number | undefined): string =>
	pct === undefined ? NONE : fmtPct(pct);
