/**
 * What a gated route still answers a caller who is not entitled, as pure
 * functions (`design/plus.md`, §2).
 *
 * **The whole feature is locked** (owner, 10 December 2026: "I want to lock
 * the entire feature"), reversing the free slices of 4 December. Such a
 * reader sees the lock card and nothing else. A route answers `200` with one
 * of these only because a **free** feature reads the same response, and each
 * function keeps exactly what that feature reads:
 *
 * - `/api/earnings` — every print as a mark (period, report date, EPS
 *   estimate and actual) and `missing`: what Signal Read's Earnings check
 *   judges the newest print on, and what the price chart's "E" badges and
 *   their tips read.
 * - `/api/ownership` — the insider check's finding. The check reads the
 *   Form 4 rows, which are withheld, so it is judged here over the whole
 *   record and travels as a finding.
 * - `/api/macro` — the rail's Rates block: the 2- and 10-year par yields on
 *   the latest curve, its date, and the next decision's days.
 * - `/api/me/notes` — each name's count, so the account page can list a kept
 *   name and delete it. No note, no date.
 *
 * The Congress feed, the income statement, a member page and one name's
 * notes have no free reader, so their routes refuse with `402` before they
 * read and nothing here answers for them.
 *
 * Each route reads its full composition through `cache.ts` exactly as before
 * and cuts after it, so the cache single-flights one read per key and the
 * rail's `/api/read` still sees the whole. Three rules every answer keeps:
 *
 * - **Omit, never empty.** A locked type leaves out what it withholds; an
 *   empty list on a whole body means "none", and an emptied one here would
 *   say the same about a name where there is something.
 * - **A failure survives the lock.** `partial` is kept (cut to the reads the
 *   answer still carries), so a feed that is down reads as down.
 * - **Signal Read stays whole.** Its sentence is the same by plan, which
 *   `lockedAnswers.test.ts` proves on these bodies.
 */

import type {
	ApiCheckFinding,
	ApiEarningsHistory,
	ApiEarningsLocked,
	ApiMacro,
	ApiMacroLocked,
	ApiNoteIndex,
	ApiNoteIndexLocked,
	ApiOwnership,
	ApiOwnershipLocked
} from '$lib/data/api';
import { insiderCheck } from './checks';

/* ---- Earnings ----------------------------------------------------------- */

/**
 * Every print reduced to the four fields `printFinding` reads, in the
 * history's order; the Earnings check picks the newest itself (`newestPrint`).
 * `missing` is kept, so "reported but could not be dated" still fires.
 */
export function earningsLocked(whole: ApiEarningsHistory): ApiEarningsLocked {
	const locked: ApiEarningsLocked = {
		symbol: whole.symbol,
		prints: whole.prints.map((p) => ({
			period: p.period,
			reported: p.reported,
			...(p.epsEstimate !== undefined ? { epsEstimate: p.epsEstimate } : {}),
			...(p.epsActual !== undefined ? { epsActual: p.epsActual } : {})
		})),
		locked: 'earnings'
	};
	if (whole.missing) locked.missing = [...whole.missing];
	return locked;
}

/* ---- Ownership ---------------------------------------------------------- */

/**
 * The insider check's finding, judged on the whole record. `today` is the day
 * the check counts its ninety days back from — the browser's check uses the
 * UTC day of its own clock, and the server passes the UTC day of its own, so
 * the two count the same window.
 */
export function ownershipLocked(whole: ApiOwnership, today: string): ApiOwnershipLocked {
	const check = insiderCheck(whole, undefined, today);
	const insider: ApiCheckFinding = { verdict: check.verdict, detail: check.detail, value: check.value };
	if (check.failed) insider.failed = true;
	return { symbol: whole.symbol, insider, partial: [...whole.partial], locked: 'ownership' };
}

/* ---- Macro -------------------------------------------------------------- */

/** The tenors the Rates block draws. */
const RAIL_TENORS = ['2Y', '10Y'];
/** The reads the Rates block draws from: the Board's schedule and the Treasury's curve. */
const RAIL_READS = ['fed/', 'treasury/'];

/**
 * The next decision's first and last days, and the latest curve's date with
 * its 2- and 10-year points. The target range, EFFR and SOFR, the meetings,
 * releases, median path, comparison curve and sentence are withheld.
 */
export function macroLocked(whole: ApiMacro): ApiMacroLocked {
	const locked: ApiMacroLocked = {
		today: whole.today,
		partial: whole.partial.filter((p) => RAIL_READS.some((prefix) => p.startsWith(prefix))),
		locked: 'macro'
	};
	if (whole.next) locked.next = { start: whole.next.start, end: whole.next.end };
	const latest = whole.curve?.latest;
	if (latest) {
		locked.curve = {
			latest: { date: latest.date, points: latest.points.filter((p) => RAIL_TENORS.includes(p.tenor)) }
		};
	}
	return locked;
}

/* ---- Notes -------------------------------------------------------------- */

/** Every name with notes and how many — for the account page to delete by. No note, no date. */
export function noteIndexLocked(whole: ApiNoteIndex): ApiNoteIndexLocked {
	return { rows: whole.rows.map((row) => ({ symbol: row.symbol, count: row.count })), locked: 'notes' };
}
