import type { ApiEarningsDate, ApiExtended } from '$lib/data/api';
import { peg, type SymbolView } from '$lib/data/view';
import type { CompanyRecord } from '$lib/state/company.svelte';
import { nextEarnings } from '$lib/state/company.svelte';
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
	signedOr,
	volPct
} from './format';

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
	dir: 'up' | 'down';
}

export interface QuoteView {
	symbol: string;
	name: string;
	sector: string;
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
	/** The stat strip beside the price. */
	strip: StripCell[];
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
export type StripCell = { k: string; v: string; from: 'snapshot' | 'company' };

export function quoteView(view: SymbolView | undefined): QuoteView {
	const symbol = view?.symbol ?? '';
	const c = view?.company;

	return {
		symbol,
		// The symbol is its own best label until the company record lands. It is
		// not a placeholder for a name — it *is* the name, shorter.
		name: view?.name ?? symbol,
		sector: view?.sector ?? view?.industry ?? NONE,
		last: numOr(view?.px),
		change: signedOr(view?.change),
		changePct: pctOr(view?.pct),
		dir: view?.pct === undefined ? undefined : direction(view.pct),
		afterHours: afterHoursOf(view?.extended),
		strip: [
			// Open/high/low/prev were fabricated off the last price because nothing
			// supplied them (`px * 1.008` for the high, and so on). The snapshot
			// supplies all four, so the fabrications are gone rather than demoted
			// to fallbacks: a session with no reported range shows a dash.
			{ k: 'Open', v: numOr(view?.open), from: 'snapshot' },
			{ k: 'High', v: numOr(view?.high), from: 'snapshot' },
			{ k: 'Low', v: numOr(view?.low), from: 'snapshot' },
			{ k: 'Prev', v: numOr(view?.prevClose), from: 'snapshot' },
			// The session's own volume, where this used to show *average* volume
			// under a label reading "Vol".
			{ k: 'Vol', v: shares(view?.volume), from: 'snapshot' },
			{ k: 'Mkt cap', v: cap(c?.marketCap), from: 'company' },
			{ k: '52w', v: rangeLabel(c?.week52Low, c?.week52High), from: 'company' },
			{ k: 'Earnings', v: nextDate(c?.earnings), from: 'company' }
		]
	};
}

const ESTIMATED = 'Projected by Zacks from past report dates; not announced by the company';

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
		dir: direction(extended.pct ?? extended.change ?? 0)
	};
}

function rangeLabel(lo: number | undefined, hi: number | undefined): string {
	if (lo === undefined || hi === undefined) return NONE;
	return `${num(lo, 0)} – ${num(hi, 0)}`;
}

/**
 * The key-statistics grid, used by Overview and Signals.
 *
 * All twelve rows have a real source now. Three of them did not before, and
 * their absence was structural rather than pending: forward P/E needed an
 * estimates product, and short interest and implied volatility needed endpoints
 * the old vendor either charged for or did not carry at all. Nasdaq publishes
 * the first two and Cboe the third, both without a key, which is what closed the
 * gap the previous comment here described as permanent.
 */
export function statistics(view: SymbolView | undefined, record?: CompanyRecord): Stat[] {
	const c = view?.company;
	const si = c?.shortInterest;
	const earnings = record ? nextEarnings(record) : c?.earnings;

	return [
		{ k: 'Market cap', v: cap(c?.marketCap) },
		{ k: 'P/E trailing', v: numOr(c?.peTTM, 1) },
		{ k: 'P/E forward', v: numOr(c?.peForward, 1) },
		{ k: 'EPS (ttm)', v: numOr(c?.epsTTM) },
		{ k: 'Dividend yield', v: c?.dividendYield ? `${c.dividendYield.toFixed(2)}%` : NONE },
		{ k: 'Beta (5y)', v: numOr(c?.beta) },
		{ k: '52-week low', v: numOr(c?.week52Low) },
		{ k: '52-week high', v: numOr(c?.week52High) },
		{ k: 'Avg volume', v: shares(c?.avgVolume) },
		{
			k: 'Short interest',
			v: si?.percentOfShares === undefined ? NONE : `${si.percentOfShares.toFixed(2)}%`,
			// Genuine provenance rather than a simulation warning: these reports
			// are published fortnightly, so the figure is legitimately weeks old
			// and a reader comparing it to today's price should know that.
			note: si ? `as of ${monthDay(si.settlementDate)}` : undefined
		},
		{
			k: 'Implied vol',
			v: volPct(c?.volatility?.iv30),
			note: c?.volatility?.iv30 === undefined ? undefined : '30-day, delayed'
		},
		{
			k: 'Next earnings',
			v: nextDate(earnings),
			note: earnings?.estimated ? ESTIMATED : earnings?.period
		}
	];
}

/**
 * The Overview tab's valuation block.
 *
 * PEG is the row worth explaining. It used to be `pe / (forwardPe * 0.4)`, which
 * contains no growth term and so was not a PEG ratio — it was the P/E scaled by
 * a constant. `peg()` in `view.ts` divides trailing P/E by forward earnings
 * growth, and returns nothing when growth is absent or non-positive, because PEG
 * measured against shrinking earnings reads as "cheap" and means the opposite.
 */
export function valuation(view: SymbolView | undefined): Stat[] {
	const c = view?.company;

	return [
		{ k: 'P/E trailing', v: numOr(c?.peTTM, 1) },
		{ k: 'P/E forward', v: numOr(c?.peForward, 1) },
		{ k: 'PEG (fwd growth)', v: numOr(view ? peg(view) : undefined, 2) },
		{ k: 'Beta (5y)', v: numOr(c?.beta) }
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

/** Where the last price sits in its 52-week range, as a percentage for a track. */
export function rangeMarker(view: SymbolView | undefined): number | undefined {
	const lo = view?.company?.week52Low;
	const hi = view?.company?.week52High;
	if (view?.px === undefined || lo === undefined || hi === undefined || hi <= lo) return undefined;
	// Clamped to 3–97 so the marker dot never clips off either end of its track.
	return Math.min(97, Math.max(3, ((view.px - lo) / (hi - lo)) * 100));
}

/** Kept for the header's percentage, which wants an unsigned string. */
export const changePctLabel = (pct: number | undefined): string =>
	pct === undefined ? NONE : fmtPct(pct);
