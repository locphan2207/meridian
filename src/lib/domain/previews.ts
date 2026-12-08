/**
 * The free slices of Meridian Plus, as pure functions (`design/plus.md`, §2).
 *
 * Every lock shows **real data, trimmed on the server** (owner, 4 December
 * 2026) — never a fake or a blur, and never a trim done in the browser, which
 * on an `ssr = false` app is a hidden element rather than a gate. Each route
 * reads its full composition through `cache.ts` exactly as before, and then,
 * for a caller who is not entitled, hands it to one of these. So the cache
 * single-flights one full read per key, the rail's `/api/read` still sees the
 * whole, and the trim is a function a test can call.
 *
 * Three rules every slice keeps:
 *
 * - **Omit, never empty.** A slice type leaves out what it withholds. An empty
 *   `trades` on a whole body means "nobody filed", and an emptied one here would
 *   say the same thing about a name where somebody did.
 * - **A failure survives the trim.** `partial` is kept (cut to the reads the
 *   slice uses), so a feed that is down still reads as down, never as a lock.
 * - **Signal Read stays whole.** The Earnings check reads the newest print and
 *   `missing`, both kept, and reaches the same verdict from the slice. The
 *   insider check reads the Form 4 rows, which are withheld, so its finding is
 *   computed here over the whole record and travels in the slice.
 */

import type {
	ApiCheckFinding,
	ApiEarningsHistory,
	ApiEarningsPreview,
	ApiMacro,
	ApiMacroPreview,
	ApiNoteIndex,
	ApiNoteIndexPreview,
	ApiOwnership,
	ApiOwnershipPreview,
	ApiPoliticians,
	ApiPoliticiansPreview,
	ApiSymbolNotes,
	ApiSymbolNotesPreview
} from '$lib/data/api';
import { insiderCheck } from './checks';
import { newestPrint } from './earnings';

/* ---- Earnings ----------------------------------------------------------- */

/**
 * The newest print — chosen by `newestPrint`, the Earnings check's own — and
 * the others reduced to what a chart badge reads. `missing` is kept, so the
 * check's "reported but could not be dated" still fires on a slice.
 */
export function earningsPreview(whole: ApiEarningsHistory): ApiEarningsPreview {
	const newest = newestPrint(whole.prints);
	const slice: ApiEarningsPreview = {
		symbol: whole.symbol,
		quarters: whole.quarters,
		origin: whole.origin,
		at: whole.at,
		prints: newest ? [newest] : [],
		earlier: whole.prints
			.filter((p) => p !== newest)
			.map((p) => ({
				period: p.period,
				reported: p.reported,
				...(p.epsEstimate !== undefined ? { epsEstimate: p.epsEstimate } : {}),
				...(p.epsActual !== undefined ? { epsActual: p.epsActual } : {})
			})),
		preview: { feature: 'earnings', total: whole.prints.length }
	};
	if (whole.missing) slice.missing = [...whole.missing];
	return slice;
}

/* ---- Ownership ---------------------------------------------------------- */

/** How many of the register's holders a Free reader sees. */
export const PREVIEW_HOLDERS = 5;

/**
 * The five largest holders by shares held, each with its own `filed`, and the
 * insider check's finding judged on the whole record. `today` is the day the
 * check counts its ninety days back from — the browser's check uses the UTC
 * day of its own clock, and the server passes the UTC day of its own, so the
 * two count the same window.
 */
export function ownershipPreview(whole: ApiOwnership, today: string): ApiOwnershipPreview {
	const holders = [...whole.holders].sort((a, b) => b.sharesHeld - a.sharesHeld).slice(0, PREVIEW_HOLDERS);
	const check = insiderCheck(whole, undefined, today);
	const insider: ApiCheckFinding = { verdict: check.verdict, detail: check.detail, value: check.value };
	if (check.failed) insider.failed = true;

	const slice: ApiOwnershipPreview = {
		symbol: whole.symbol,
		holders,
		insider,
		partial: [...whole.partial],
		at: whole.at,
		preview: { feature: 'ownership' }
	};
	if (whole.modalFiling !== undefined) slice.modalFiling = whole.modalFiling;
	if (whole.institutional.holders !== undefined) slice.preview.total = whole.institutional.holders;
	return slice;
}

/* ---- Macro -------------------------------------------------------------- */

/** The reads the macro slice draws from: the Board's schedule and the New York Fed's rates. */
const MACRO_SLICE_READS = ['fed/', 'nyfed/'];

/**
 * The next decision (its press-conference and projections tags ride on
 * `next`) and the current target range. EFFR, SOFR, the meetings, releases,
 * projections, the curve and the sentence are withheld.
 */
export function macroPreview(whole: ApiMacro): ApiMacroPreview {
	const slice: ApiMacroPreview = {
		today: whole.today,
		partial: whole.partial.filter((p) => MACRO_SLICE_READS.some((prefix) => p.startsWith(prefix))),
		at: whole.at,
		preview: { feature: 'macro' }
	};
	if (whole.next) slice.next = whole.next;
	if (whole.sessions !== undefined) slice.sessions = whole.sessions;
	if (whole.rates) {
		const { targetLow, targetHigh, effectiveDate, rangeSince } = whole.rates;
		const rates: NonNullable<ApiMacroPreview['rates']> = {};
		if (targetLow !== undefined) rates.targetLow = targetLow;
		if (targetHigh !== undefined) rates.targetHigh = targetHigh;
		if (effectiveDate !== undefined) rates.effectiveDate = effectiveDate;
		if (rangeSince !== undefined) rates.rangeSince = rangeSince;
		slice.rates = rates;
	}
	return slice;
}

/* ---- Congress ----------------------------------------------------------- */

/** How many filings a Free reader sees in the feed. */
export const PREVIEW_FILINGS = 3;

/**
 * Every row of the three newest filings — by filing date, then the feed's own
 * order — and the members those rows name. Cut from the 90D view whatever
 * window was asked, so a quiet fortnight still previews three filings.
 * `chambers` is whole: `absent` and `failed` show as they are, never as a lock.
 */
export function politiciansPreview(ninety: ApiPoliticians): ApiPoliticiansPreview {
	const order: string[] = [];
	const filed = new Map<string, string>();
	for (const trade of ninety.trades) {
		if (!filed.has(trade.filing)) {
			order.push(trade.filing);
			filed.set(trade.filing, trade.filed);
		}
	}
	// A stable sort keeps the feed's order between filings filed the same day.
	const newest = new Set(
		[...order].sort((a, b) => filed.get(b)!.localeCompare(filed.get(a)!)).slice(0, PREVIEW_FILINGS)
	);
	const trades = ninety.trades.filter((t) => newest.has(t.filing));

	const members: ApiPoliticiansPreview['members'] = {};
	for (const t of trades) {
		if (t.member && ninety.members[t.member]) members[t.member] = ninety.members[t.member];
	}

	return {
		today: ninety.today,
		chambers: ninety.chambers,
		durable: ninety.durable,
		at: ninety.at,
		trades,
		members,
		preview: { feature: 'congress', total: order.length }
	};
}

/* ---- Notes -------------------------------------------------------------- */

/**
 * The notes kept on a name, dated, never their text — empty for someone who
 * never had Plus, one locked row each for someone whose Plus ended.
 */
export function symbolNotesPreview(whole: ApiSymbolNotes): ApiSymbolNotesPreview {
	const kept = [...whole.notes]
		.sort((a, b) => b.writtenAt - a.writtenAt)
		.map((n) => ({ id: n.id, writtenAt: n.writtenAt }));
	return { symbol: whole.symbol, kept, preview: { feature: 'notes', total: kept.length } };
}

/** Every name with notes, its count and its newest note's date — no note. */
export function noteIndexPreview(whole: ApiNoteIndex): ApiNoteIndexPreview {
	return {
		rows: whole.rows.map((row) => ({ symbol: row.symbol, count: row.count, latestAt: row.latest.writtenAt })),
		preview: { feature: 'notes' }
	};
}
