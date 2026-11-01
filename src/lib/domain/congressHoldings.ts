/**
 * A member's holdings, stored: which annual report is a member's latest,
 * how it is kept on their document, and how the run decides what to read.
 *
 * The member page's Holdings view is the member's **latest annual Financial
 * Disclosure Report, Schedule A, whatever its age** (owner's decision 4), and
 * it says it is a year behind; later trades are never added on top.
 * `domain/houseAnnual.ts` reads a report; this is the rest.
 *
 * ## Which report is the latest
 *
 * The House index lists an annual report as `O` and an amendment to one as
 * `A`, under the reporting year (the 2025 report, filed in May 2026, is in
 * `2025FD.zip`). An amendment is a complete report filed again — measured on
 * the 24 electronic amendments of 2025, each lists the whole Schedule A, not
 * the changed lines — so **an amendment replaces the original outright**,
 * and of several amendments the last filed wins (Don Bacon filed his 2025
 * report with 11 assets in April, amended it to 35 in June and to 74 in
 * September). So a member's reports rank by reporting year, then filing date,
 * then `DocID`, and the first is the one shown (`annualRank`).
 *
 * But the index also files **a candidate's amended report as `A`** — 100 of
 * the 124 electronic `A`s of 2025 are candidates' reports covering a period,
 * not a year, some of them filed by people who are now members. So an `A`
 * is a candidate for holdings only when the same member has an `O` for that
 * year filed on or before it, and its PDF must still say `Amendment Report`
 * for a sitting member with no period covered; one that does not is recorded
 * as `other` in the ledger and the next report down is read instead.
 *
 * Only **current, matched members** are read — a filing `matchHouseFiler`
 * cannot tie to one sitting member has no member page to show it on.
 *
 * ## Stored on the member's document
 *
 * `congressMembers/{bioguide}` carries `holdings`: the report's year, filing
 * date, `DocID`, link, state, the self-check, and the assets packed one
 * string each (`packAsset`), for the month packs' reason. The largest
 * electronic annual of 2025, Gilbert Cisneros's 643 assets, packs to 94 KB
 * (measured on a drain of 1 November 2026), under a tenth of Firestore's
 * ceiling, so the member document holds it with room, and the member page
 * reads one document for identity, filings and holdings. A paper report is stored as its link and `paper` alone:
 * never transcribed (decision 2). A PDF that answers 404 for seven days is
 * stored `missing`, with its link.
 *
 * ## Kept two years, not six months
 *
 * Trades are kept six months (decision 4); holdings cannot be, because the
 * latest annual is up to fifteen months old by the time the next one is
 * filed (May, or August with an extension) and "whatever its age" is the
 * owner's word. So a member document carrying holdings expires
 * `HOLDINGS_KEEP_DAYS` after the report's filing date, or after its newest
 * PTR's six months, whichever is later. A sitting member files every year,
 * so the bound only ever reaches someone who has stopped filing — a member
 * who left the House — and their page is not shown anyway.
 *
 * ## The ledger
 *
 * Annuals have their own entries in `congressLedger/house`, beside the PTRs'
 * `DocID`s: `annuals[DocID]` is the filing date, the member, the reporting
 * year and the outcome — `stored`, `other` (not a member's annual, never read
 * again), or `pending` (a 404 under seven days old). Entries are kept as long
 * as the holdings they describe, so an annual is never read twice.
 */

import { isOwnerCode, type OwnerCode } from './congress';
import { VALUE_BANDS, type AssetField, type HoldingAsset, type ScheduleAState } from './houseAnnual';

/** How long holdings are kept after the report's filing date (see the module docblock). */
export const HOLDINGS_KEEP_DAYS = 731;

const DAY_MS = 86_400_000;
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The oldest annual filing date still kept on `today`. */
export const holdingsCutoff = (today: string) => isoOf(dayMs(today) - HOLDINGS_KEEP_DAYS * DAY_MS);

/** When holdings filed on `filed` may be deleted: the day after their last day. */
export const holdingsExpiry = (filed: string) => dayMs(filed) + (HOLDINGS_KEEP_DAYS + 1) * DAY_MS;

/* ---- The stored report ----------------------------------------------------- */

export type HoldingsState = 'read' | 'partial' | 'paper' | 'missing';

/** One asset as stored: as filed, plus the symbol resolved at ingest. */
export interface HoldingRow {
	page: number;
	asset: string;
	subholding?: string;
	owner?: OwnerCode;
	assetType?: string;
	ticker?: string;
	/** Only when section 7's rule linked the filer's own ticker. */
	symbol?: string;
	valueBand?: number;
	/** As filed, always. */
	value: string;
	incomeTypes?: string[];
	income?: string;
	description?: string;
	location?: string;
	comments?: string;
	unread?: AssetField[];
}

export interface StoredHoldings {
	/** `H-10075701`. */
	id: string;
	docId: string;
	/** The reporting year: the index the report is in, and the year in its PDF's path. */
	year: number;
	/** The Clerk's filing date, `YYYY-MM-DD`. */
	filed: string;
	url: string;
	/** From the index: `O` is the annual, `A` an amendment to it. */
	kind: 'annual' | 'amendment';
	/** An amendment: the original it replaces, when the index lists one. */
	amends?: string;
	state: HoldingsState;
	/** Electronic reports only. */
	pages?: number;
	scheduleA?: ScheduleAState;
	/** The self-check (`domain/houseAnnual.ts`): value cells, and rows read. */
	expected?: number;
	read?: number;
	/** Electronic reports only; a paper or missing report has none. */
	assets?: HoldingRow[];
	missingSince?: string;
	storedAt: number;
}

/** A read asset as stored. */
export function holdingRowOf(a: HoldingAsset, symbol?: string): HoldingRow {
	const row: HoldingRow = { page: a.page, asset: a.asset, value: a.value };
	if (a.subholding) row.subholding = a.subholding;
	if (a.owner) row.owner = a.owner;
	if (a.assetType) row.assetType = a.assetType;
	if (a.ticker) row.ticker = a.ticker;
	if (symbol) row.symbol = symbol;
	if (a.valueBand !== undefined) row.valueBand = a.valueBand;
	if (a.incomeTypes?.length) row.incomeTypes = [...a.incomeTypes];
	if (a.income) row.income = a.income;
	if (a.description) row.description = a.description;
	if (a.location) row.location = a.location;
	if (a.comments) row.comments = a.comments;
	if (a.unread?.length) row.unread = a.unread.map((u) => u.field);
	return row;
}

/* ---- Packing ------------------------------------------------------------- */

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const FIELDS: readonly AssetField[] = ['asset', 'owner', 'value'];
const ASSET_FIELDS = 15;

/**
 * An asset as one string of tab-separated fields, the month packs' format
 * and for their reason. The value is written only when it has no band.
 * Income types are written joined by `, `, which is how they were split.
 */
export function packAsset(r: HoldingRow): string {
	return [
		String(r.page),
		clean(r.asset),
		clean(r.subholding),
		r.owner ?? '',
		r.assetType ?? '',
		r.ticker ?? '',
		r.symbol ?? '',
		r.valueBand === undefined ? '' : String(r.valueBand),
		r.valueBand === undefined ? clean(r.value) : '',
		(r.incomeTypes ?? []).map(clean).join(', '),
		clean(r.income),
		clean(r.description),
		clean(r.location),
		clean(r.comments),
		(r.unread ?? []).join(',')
	].join('\t');
}

/** The inverse. A string without every field, or with a band out of range, is not an asset. */
export function unpackAsset(s: unknown): HoldingRow | null {
	if (typeof s !== 'string') return null;
	const f = s.split('\t');
	if (f.length !== ASSET_FIELDS) return null;
	const [page, asset, subholding, owner, assetType, ticker, symbol, band, value, types, income] = f;
	const [description, location, comments, unread] = f.slice(11);
	if (!/^\d+$/.test(page)) return null;
	const b = band === '' ? undefined : Number(band);
	if (b !== undefined && !(Number.isInteger(b) && b >= 0 && b < VALUE_BANDS.length)) return null;
	const row: HoldingRow = {
		page: Number(page),
		asset,
		value: b === undefined ? value : VALUE_BANDS[b].label
	};
	if (subholding) row.subholding = subholding;
	if (isOwnerCode(owner)) row.owner = owner;
	if (assetType) row.assetType = assetType;
	if (ticker) row.ticker = ticker;
	if (symbol) row.symbol = symbol;
	if (b !== undefined) row.valueBand = b;
	if (types) row.incomeTypes = types.split(/,\s*/).filter(Boolean);
	if (income) row.income = income;
	if (description) row.description = description;
	if (location) row.location = location;
	if (comments) row.comments = comments;
	const u = unread.split(',').filter((x): x is AssetField => (FIELDS as readonly string[]).includes(x));
	if (u.length) row.unread = u;
	return row;
}

export type PackedHoldings = Omit<StoredHoldings, 'assets'> & {
	assets?: string[];
};

export function packHoldings(h: StoredHoldings): PackedHoldings {
	const { assets, ...rest } = h;
	return assets ? { ...rest, assets: assets.map(packAsset) } : { ...rest };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const STATES: readonly HoldingsState[] = ['read', 'partial', 'paper', 'missing'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Stored holdings, read back; anything without its id, year, date and state is none. */
export function unpackHoldings(raw: unknown): StoredHoldings | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	if (typeof r.docId !== 'string' || !/^\d+$/.test(r.docId) || !isNum(r.year)) return null;
	if (typeof r.filed !== 'string' || !ISO.test(r.filed) || !(STATES as unknown[]).includes(r.state)) return null;
	if (r.kind !== 'annual' && r.kind !== 'amendment') return null;
	const h: StoredHoldings = {
		id: `H-${r.docId}`,
		docId: r.docId,
		year: r.year,
		filed: r.filed,
		url: typeof r.url === 'string' ? r.url : '',
		kind: r.kind,
		state: r.state as HoldingsState,
		storedAt: isNum(r.storedAt) ? r.storedAt : 0
	};
	if (typeof r.amends === 'string') h.amends = r.amends;
	for (const k of ['pages', 'expected', 'read'] as const) if (isNum(r[k])) h[k] = r[k] as number;
	if (r.scheduleA === 'table' || r.scheduleA === 'none-disclosed' || r.scheduleA === 'not-found')
		h.scheduleA = r.scheduleA;
	if (typeof r.missingSince === 'string' && ISO.test(r.missingSince)) h.missingSince = r.missingSince;
	if (Array.isArray(r.assets)) h.assets = r.assets.map(unpackAsset).filter((a): a is HoldingRow => a !== null);
	return h;
}

/* ---- Which report, and the plan ---------------------------------------------- */

/** An annual or amendment as the index lists it. */
export interface AnnualPlanned {
	docId: string;
	year: number;
	filed: string;
	filingType: string;
}

/** `> 0` when `a` is a later report than `b`: reporting year, then filing date, then `DocID`. */
export function annualRank(
	a: Pick<AnnualPlanned, 'year' | 'filed' | 'docId'>,
	b: Pick<AnnualPlanned, 'year' | 'filed' | 'docId'>
): number {
	if (a.year !== b.year) return a.year - b.year;
	if (a.filed !== b.filed) return a.filed < b.filed ? -1 : 1;
	if (a.docId.length !== b.docId.length) return a.docId.length - b.docId.length;
	return a.docId < b.docId ? -1 : a.docId > b.docId ? 1 : 0;
}

export type AnnualOutcome = 'stored' | 'other' | 'pending';

/** One annual's ledger entry. */
export interface AnnualEntry {
	filed: string;
	member: string;
	year: number;
	state: AnnualOutcome;
	/** Pending only: the first day its PDF answered 404. */
	since?: string;
}

export interface AnnualTodo<T> {
	entry: T;
	member: string;
	/** An amendment: the original `O` it replaces. */
	amends?: string;
}

/**
 * Which annuals this run reads: for each current member the filings
 * `memberOf` matches, their best report (`annualRank`, amendments only after
 * an original of the same year), unless the ledger says it is stored — or a
 * report ranking at least as high is. A report the ledger marks `other` is
 * passed over for the next one down. At most `limit`, oldest filing first;
 * the rest is the backlog.
 */
export function planAnnuals<T extends AnnualPlanned>(
	entries: readonly T[],
	annuals: Readonly<Record<string, AnnualEntry>>,
	memberOf: (e: T) => string | undefined,
	today: string,
	limit: number
): {
	todo: AnnualTodo<T>[];
	backlog: number;
	members: number;
	unmatched: number;
} {
	const cutoff = holdingsCutoff(today);
	const byMember = new Map<string, T[]>();
	const seen = new Set<string>();
	let unmatched = 0;
	for (const e of entries) {
		if ((e.filingType !== 'O' && e.filingType !== 'A') || e.filed > today || e.filed < cutoff) continue;
		if (seen.has(e.docId)) continue;
		seen.add(e.docId);
		const m = memberOf(e);
		if (!m) {
			unmatched++;
			continue;
		}
		byMember.set(m, [...(byMember.get(m) ?? []), e]);
	}

	const stored = new Map<string, { year: number; filed: string; docId: string }>();
	for (const [docId, a] of Object.entries(annuals)) {
		if (a.state !== 'stored') continue;
		const prior = stored.get(a.member);
		const mine = { year: a.year, filed: a.filed, docId };
		if (!prior || annualRank(mine, prior) > 0) stored.set(a.member, mine);
	}

	const todo: AnnualTodo<T>[] = [];
	for (const [member, mine] of byMember) {
		const originals = mine.filter((e) => e.filingType === 'O');
		const candidates = mine
			.filter((e) => e.filingType === 'O' || originals.some((o) => o.year === e.year && o.filed <= e.filed))
			.sort((a, b) => annualRank(b, a));
		const have = stored.get(member);
		for (const c of candidates) {
			if (have && annualRank(have, c) >= 0) break;
			const state = annuals[c.docId]?.state;
			if (state === 'other') continue;
			const t: AnnualTodo<T> = { entry: c, member };
			if (c.filingType === 'A') {
				const original = originals
					.filter((o) => o.year === c.year && o.filed <= c.filed)
					.sort((a, b) => annualRank(b, a))[0];
				if (original) t.amends = original.docId;
			}
			todo.push(t);
			break;
		}
	}
	todo.sort((a, b) =>
		a.entry.filed < b.entry.filed ? -1 : a.entry.filed > b.entry.filed ? 1 : a.entry.docId < b.entry.docId ? -1 : 1
	);
	return {
		todo: todo.slice(0, Math.max(0, limit)),
		backlog: Math.max(0, todo.length - Math.max(0, limit)),
		members: byMember.size,
		unmatched
	};
}

/** The annual entries after a run: its outcomes added, and entries past the holdings' keep pruned. */
export function nextAnnuals(
	prior: Readonly<Record<string, AnnualEntry>>,
	outcomes: readonly { docId: string; entry: AnnualEntry }[],
	today: string
): Record<string, AnnualEntry> {
	const cutoff = holdingsCutoff(today);
	const next: Record<string, AnnualEntry> = {};
	for (const [id, a] of Object.entries(prior)) if (a.filed >= cutoff) next[id] = { ...a };
	for (const o of outcomes) next[o.docId] = { ...o.entry };
	return next;
}

const OUTCOMES: readonly AnnualOutcome[] = ['stored', 'other', 'pending'];

/** `"10075701 2026-05-15 P000197 2025 stored"`, with the first 404's date after `pending`. */
export function packAnnualEntry(docId: string, a: AnnualEntry): string {
	return [docId, a.filed, a.member, String(a.year), a.state, ...(a.since ? [a.since] : [])].join(' ');
}

export function unpackAnnualEntry(s: unknown): [string, AnnualEntry] | null {
	if (typeof s !== 'string') return null;
	const [docId, filed, member, year, state, since, ...rest] = s.split(' ');
	if (rest.length || !/^\d+$/.test(docId ?? '') || !ISO.test(filed ?? '') || !/^[A-Z]\d{6}$/.test(member ?? ''))
		return null;
	if (!/^\d{4}$/.test(year ?? '') || !(OUTCOMES as string[]).includes(state)) return null;
	const a: AnnualEntry = {
		filed,
		member,
		year: Number(year),
		state: state as AnnualOutcome
	};
	if (state === 'pending') {
		if (!ISO.test(since ?? '')) return null;
		a.since = since;
	}
	return [docId, a];
}
