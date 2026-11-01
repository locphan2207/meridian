/**
 * Congressional trades, stored: the documents, the packing, the amendments
 * and the cursor behind the Politicians tab.
 *
 * The fourth dataset this app stores rather than fetches, beside chatter,
 * news and intraday sessions, and for the reason the design gives
 * (`design/politicians.md`, section 8): neither chamber answers per member or
 * per ticker. The House publishes a yearly index and one PDF per filing, so a
 * feed of thirty days is forty PDFs, and reading them per page view would put
 * hundreds of PDF reads behind one reader and hand the Clerk our traffic. A
 * scheduled run (`server/congressIngest.ts`) reads each new filing once and
 * keeps what it found; the tab will read packs.
 *
 * Everything here is pure — the documents, the compact row, the rebuild of a
 * pack from the filings a run touched, the amendment rule, the ledger and the
 * plan of a run — so every decision with a reason is a decision with a test.
 *
 * ## The documents
 *
 * ```
 * congressFilings/{H-20030891}            one filing: header and every row as read
 * congressMonths/{YYYY-MM}                the feed: every filing and row filed that month
 * congressMembers/{bioguide}              identity, the member's filings, the latest annual's holdings
 * congressMemberYears/{bioguide}-{YYYY}   one member's rows for one trade year
 * congressLedger/house                    the cursor: what has been read, the index ETags
 * ```
 *
 * - **A filing is the unit of truth.** Keyed by chamber and the Clerk's own
 *   `DocID`, so reading it again overwrites itself. It holds the rows in full
 *   (as `domain/houseReport.ts` read them, plus the symbol resolved at ingest),
 *   the self-check (`expected` and `read`), the member as filed and as
 *   matched, and its state: `read`, `partial` (rows short of the self-check),
 *   `paper` (a scan, never transcribed — decision 2) or `missing` (the PDF
 *   answered 404 for seven days; listed with its link, never dropped).
 * - **The feed and the member page read packs**, never filings — the chatter
 *   history's reasoning: a 90-day feed from filings is ~130 document reads
 *   per cold view, from month packs it is four. A pack is **rebuilt from the
 *   filings a run touched**: every row of those filings is taken out and put
 *   back from the filing (`rebuildMonth`, `rebuildMemberYear`), so a pack
 *   cannot drift from its filings and a run read twice writes the same pack.
 * - **Member-years, not one member document**, because the heaviest trader
 *   outgrows one: Lisa McClain's 2025 is 1,371 rows. The member document is
 *   identity and a list of filings, the member page's index — and the
 *   holdings of the member's latest annual report, which have their own rules
 *   (`domain/congressHoldings.ts`): an amendment replaces the original, and
 *   they are kept two years rather than six months.
 * - **A paper filing is one entry** in its month's `filings` list (member,
 *   date, state, the year that builds its link) and in its member's list, and
 *   has no rows — the scan is never read.
 *
 * ## The compact row
 *
 * A pack row is one string of tab-separated fields (`packRow`), for the
 * reason `packSnapshot` gives in `domain/social.ts`: repeated keys are most of
 * a document's size, and Firestore refuses an array directly inside an array.
 * A tab cannot occur in a field — the PDF reader collapses all whitespace to
 * single spaces — and `clean` makes sure. The amount is written only when it
 * is not one of the form's eleven bands, because the band's index names the
 * label; an option's description is kept, because it is the only text that
 * says what the option was.
 *
 * ## The sizes, against Firestore's 1 MiB ceiling
 *
 * Measured on the six-month backfill of 1 November 2026 — every PTR in the
 * House's 2026 index filed since 1 May, 274 filings (230 electronic, 44
 * paper) and 1,941 rows, in seven runs — as the JSON bytes the drivers count
 * (a tab is two bytes there and one in Firestore, so this overstates). Beside
 * it, the design's measurement of all 840 electronic PTRs of 2025–26, which
 * bounds what a whole year can put in one document:
 *
 * | document              | backfill, largest                     | 2025–26, largest      | ceiling |
 * | --------------------- | ------------------------------------- | --------------------- | ------: |
 * | `congressFilings`     | 31.6 KB (103 rows)                    | 178 KB (722 rows)     | 17%     |
 * | `congressMonths`      | 67.7 KB (September, 439 rows)         | 143 KB (1,196 rows)   | 14%     |
 * | `congressMemberYears` | 65.4 KB (444 rows), ~147 bytes a row  | 158 KB (McClain 2025) | 15%     |
 * | `congressMembers`     | 1.5 KB                                |                       | <1%     |
 * | `congressLedger`      | 6.2 KB (274 ids)                      | ~20 KB a year of ids  | 2%      |
 *
 * Six months' retention halves the ledger's year and leaves the other
 * ceilings where they are: a month pack is bounded by one month's filings
 * and a member-year by one year's, whatever the retention. `fits` refuses to
 * write a document over the ceiling rather than letting Firestore refuse it
 * halfway through a run. Writes: a full run of forty filings wrote about
 * forty filings, thirty member-years, two months, thirty-five members and
 * the ledger; a normal day is one or two filings and a handful of packs.
 *
 * ## Amendments (section 2)
 *
 * A PTR amendment is not an index type: it is a new filing whose rows say
 * `Filing Status: Amended` or `Deleted`. The transaction ID such a row prints
 * cannot be joined to the original, which never prints its own, so an
 * amending row is matched on **member, trade date and asset name** among the
 * member's rows of that trade year (`resolveAmendments`) — a member-year pack
 * holds every candidate, because the trade date is the same:
 *
 * - `Amended` with **exactly one** match **replaces** it: the original is
 *   hidden from the feed (`R`) and the amending row is shown, saying which
 *   row it amends (`A`).
 * - `Deleted` with **exactly one** match **hides** it (`X`); the original
 *   filing still lists it, for the member page to strike through.
 * - **None, or several** — or one original claimed by two amending rows —
 *   and the amending row **stands on its own**, marked amended (`U`). Nothing
 *   is guessed away.
 *
 * An original filed after its amendment (a late PTR, or one retried after a
 * 5xx) is matched when it arrives, because the rule is recomputed over the
 * whole member-year each time one is rebuilt. A filer with no member match
 * has no member-year, so an amendment of theirs always stands on its own.
 *
 * ## Six months, by `expireAt` (owner's decision 4)
 *
 * Every document but the ledger carries `expireAt` for Firestore's TTL,
 * `RETENTION_DAYS` after the filing date it is kept for — the date the Clerk
 * stamps, not the trade date, because retention is of filings:
 *
 * - a filing: its own filing date;
 * - a month pack: the last day of its month, the newest filing it can hold;
 * - a member-year and a member: the newest filing date among their rows or
 *   filings, recomputed on every rebuild — and a member carrying holdings
 *   not before two years after that report's filing date.
 *
 * TTL can lag a day, and a pack outlives its oldest rows, so every reader
 * filters by filing date as well (`inRetention`), and every rebuild drops
 * what has expired. The ledger has no `expireAt`: it is the cursor, and
 * prunes its own ids by the same cut-off (`nextLedger`), so a filing that has
 * aged out is neither kept nor read again.
 *
 * 184 days rather than 183: the longest six calendar months (July to
 * December) are 184 days, so "six months" read on any day never finds its
 * oldest day already gone.
 *
 * ## The ledger is the cursor
 *
 * A set of `DocID`s, never a time, because the index is not ordered by
 * arrival and a late-indexed filing must not be skipped (`planRun`). Each id
 * keeps its filing date so the set can be pruned to the window. Beside it:
 * the 404s not yet seven days old (`pending`), and each year's index
 * validators — its `ETag` and `Last-Modified`, stored only once nothing in
 * that year's index is left to read, so a run with a backlog, a retry or a
 * pending 404 is followed by one that reads the index again rather than
 * stopping at a `304`. (The Clerk honours `If-Modified-Since` and ignores
 * `If-None-Match`; both are kept and sent.)
 */

import { AMOUNT_BANDS, isOwnerCode, type OwnerCode } from './congress';
import {
	annualRank,
	holdingsExpiry,
	nextAnnuals,
	packAnnualEntry,
	packHoldings,
	unpackAnnualEntry,
	unpackHoldings,
	type AnnualEntry,
	type PackedHoldings,
	type StoredHoldings
} from './congressHoldings';
import type { CongressMember } from './congressMembers';
import type { FilingStatus, HouseFiler as PdfFiler, HouseRow, RowField } from './houseReport';

/* ---- Constants ------------------------------------------------------------- */

/** Days after its filing date that a filing, and every row of it, is kept. See above. */
export const RETENTION_DAYS = 184;
/** New PDFs read in one run, at most (section 8, "A run"). */
export const READS_PER_RUN = 40;
/** A PDF that answers 404 this long is recorded as missing rather than retried. */
export const MISSING_AFTER_DAYS = 7;
/** Firestore's document ceiling, in bytes. */
export const DOC_CEILING = 1_048_576;

const DAY_MS = 86_400_000;

export type ArchiveChamber = 'house';

/* ---- Dates ------------------------------------------------------------------- */

const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** `YYYY-MM-DD` → `YYYY-MM`. */
export const monthOf = (iso: string) => iso.slice(0, 7);

/** The oldest filing date still kept on `today`. */
export function retentionCutoff(today: string): string {
	return isoOf(dayMs(today) - RETENTION_DAYS * DAY_MS);
}

/** Whether a filing date is still inside retention on `today`. */
export const inRetention = (filed: string, today: string) => filed >= retentionCutoff(today);

/** When a document kept for filings up to `filed` may be deleted: the day after its last day. */
export function expiryOf(filed: string): number {
	return dayMs(filed) + (RETENTION_DAYS + 1) * DAY_MS;
}

/** The last day of a `YYYY-MM` month. */
export function lastDayOf(month: string): string {
	const [y, m] = month.split('-').map(Number);
	return isoOf(Date.UTC(y, m, 0));
}

/** Whole days from `a` to `b`, both `YYYY-MM-DD`. */
export const daysBetween = (a: string, b: string) => Math.round((dayMs(b) - dayMs(a)) / DAY_MS);

/* ---- Filings ----------------------------------------------------------------- */

export type FilingState = 'read' | 'partial' | 'paper' | 'missing';

/** The filer as the index lists them. */
export interface FiledAs {
	last: string;
	first?: string;
	prefix?: string;
	suffix?: string;
	/** `CA11`, `AK00`; absent where the index leaves it empty. */
	seat?: string;
}

/** A row as stored on its filing: as read, plus the symbol resolved at ingest. */
export interface StoredRow extends HouseRow {
	/** The terminal symbol, only when section 7's rule linked the filer's ticker. */
	symbol?: string;
}

export interface StoredFiling {
	/** `H-20030891`. */
	id: string;
	chamber: ArchiveChamber;
	docId: string;
	/** The reporting year: the index the filing is in, and the year in its PDF's path. */
	year: number;
	/** The Clerk's filing date, `YYYY-MM-DD`. */
	filed: string;
	url: string;
	filedAs: FiledAs;
	/** The filer block printed on the PDF; electronic filings only. */
	header?: PdfFiler;
	/** The bioguide ID, when exactly one current member is this filer. */
	member?: string;
	state: FilingState;
	/** Electronic filings: the PDF's pages. Absent for paper — not known without the scan. */
	pages?: number;
	/** The self-check: `Filing Status` lines, and rows read. Absent for paper and missing. */
	expected?: number;
	read?: number;
	/** Electronic filings only; paper and missing have none. */
	rows?: StoredRow[];
	/** Missing only: the first day the PDF answered 404. */
	missingSince?: string;
	/** When this run stored it, epoch ms. */
	storedAt: number;
	expireAt: number;
}

export const filingId = (docId: string) => `H-${docId}`;

/* ---- Ticker → symbol (section 7) --------------------------------------------- */

/** Words that say what a security is rather than whose it is. */
const GENERIC = new Set(
	(
		'inc incorporated corp corporation co company companies the and of class cl common stock stocks ' +
		'share shares ordinary adr ads depositary depository sponsored unsponsored plc ltd limited llc lp ' +
		'sa nv ag se holdings holding group new com us usd par value each representing series'
	).split(' ')
);

/** A name's significant words: accents, case and punctuation gone; tickers, codes and generic words dropped. */
export function significantWords(name: string): Set<string> {
	const words = name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((w) => w.length >= 2 && !GENERIC.has(w));
	return new Set(words);
}

/** Whether a filed asset name and the SEC's title for its ticker share a significant word. */
export function namesAgree(asset: string, title: string): boolean {
	const a = significantWords(asset);
	for (const w of significantWords(title)) if (a.has(w)) return true;
	return false;
}

export type SymbolLink =
	| { symbol: string }
	| { unlinked: 'not-listed' | 'name-disagrees'; ticker: string; title?: string }
	| null;

/**
 * The symbol a row links to, by section 7's rule: **only `[ST]` and `[OP]`
 * rows, only by the filer's own ticker**, and only when the SEC's name for
 * that ticker shares a significant word with the asset as filed. `null` is a
 * row the rule does not try to link (a bond, a fund interest, no ticker);
 * `unlinked` is one it tried and refused, for the run's report. `titleOf` is
 * the SEC map: ticker → company name, `undefined` when it lists none.
 */
export function linkSymbol(
	row: Pick<HouseRow, 'asset' | 'assetType' | 'ticker'>,
	titleOf: (ticker: string) => string | undefined
): SymbolLink {
	if (!row.ticker || (row.assetType !== 'ST' && row.assetType !== 'OP')) return null;
	const ticker = row.ticker.toUpperCase();
	const title = titleOf(ticker) ?? titleOf(ticker.replace('.', '-'));
	if (!title) return { unlinked: 'not-listed', ticker };
	if (!namesAgree(row.asset, title)) return { unlinked: 'name-disagrees', ticker, title };
	return { symbol: ticker.replace('-', '.') };
}

/* ---- The compact row ------------------------------------------------------- */

/**
 * How amendments left a row (see the module docblock). On an original: `R`
 * replaced by, `X` deleted by, and the amending row's key. On an amending row:
 * `A` and the key of the row it applies to, or `U`, unmatched — it stands on
 * its own.
 */
export type Mark = `R:${string}` | `X:${string}` | `A:${string}` | 'U';

export interface PackRow {
	filing: string;
	/** Its index among its filing's rows. `filing#index` is the row's key. */
	index: number;
	filed: string;
	member?: string;
	traded?: string;
	notified?: string;
	/** As filed — `P`, `S (partial)`. */
	type: string;
	owner?: OwnerCode;
	band?: number;
	/** As filed, always — but written only when there is no band. */
	amount: string;
	asset: string;
	assetType?: string;
	ticker?: string;
	symbol?: string;
	status?: Exclude<FilingStatus, 'new'>;
	mark?: Mark;
	unread?: RowField[];
	/** Options only: the filer's description — strike, expiry — as text. */
	description?: string;
}

export const rowKey = (r: Pick<PackRow, 'filing' | 'index'>) => `${r.filing}#${r.index}`;

/** One line, no tabs: the reader has collapsed whitespace already, and this makes sure. */
const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

const STATUS_CODE = { amended: 'A', deleted: 'D' } as const;
const FIELDS: readonly RowField[] = ['asset', 'type', 'date', 'notified', 'amount', 'owner', 'status'];

/** A pack row as one string. Field order is the format; `unpackRow` is its inverse. */
export function packRow(r: PackRow): string {
	return [
		r.filing,
		String(r.index),
		r.filed,
		r.member ?? '',
		r.traded ?? '',
		r.notified ?? '',
		clean(r.type),
		r.owner ?? '',
		r.band === undefined ? '' : String(r.band),
		r.band === undefined ? clean(r.amount) : '',
		clean(r.asset),
		r.assetType ?? '',
		r.ticker ?? '',
		r.symbol ?? '',
		r.status ? STATUS_CODE[r.status] : '',
		r.mark ?? '',
		(r.unread ?? []).join(','),
		r.assetType === 'OP' ? clean(r.description) : ''
	].join('\t');
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MARK = /^(?:[RXA]:H-\d+#\d+|U)$/;

/**
 * The inverse, defensively: these documents outlive deploys. A row that does
 * not have every field, or whose key, filing date or band cannot be read, is
 * dropped whole — a row we cannot read is a row we do not have.
 */
export function unpackRow(s: unknown): PackRow | null {
	if (typeof s !== 'string') return null;
	const f = s.split('\t');
	if (f.length !== 18) return null;
	const [filing, index, filed, member, traded, notified, type, owner, band, amount, asset] = f;
	const [assetType, ticker, symbol, status, mark, unread, description] = f.slice(11);
	if (!/^H-\d+$/.test(filing) || !/^\d+$/.test(index) || !ISO.test(filed)) return null;
	const b = band === '' ? undefined : Number(band);
	if (b !== undefined && !(Number.isInteger(b) && b >= 0 && b < AMOUNT_BANDS.length)) return null;
	const row: PackRow = {
		filing,
		index: Number(index),
		filed,
		type,
		amount: b === undefined ? amount : AMOUNT_BANDS[b].label,
		asset
	};
	if (member) row.member = member;
	if (ISO.test(traded)) row.traded = traded;
	if (ISO.test(notified)) row.notified = notified;
	if (isOwnerCode(owner)) row.owner = owner;
	if (b !== undefined) row.band = b;
	if (assetType) row.assetType = assetType;
	if (ticker) row.ticker = ticker;
	if (symbol) row.symbol = symbol;
	if (status === 'A') row.status = 'amended';
	else if (status === 'D') row.status = 'deleted';
	if (MARK.test(mark)) row.mark = mark as Mark;
	const u = unread.split(',').filter((x): x is RowField => (FIELDS as readonly string[]).includes(x));
	if (u.length) row.unread = u;
	if (description) row.description = description;
	return row;
}

/** A filing's rows as pack rows, unmarked. Paper and missing filings have none. */
export function rowsOf(filing: StoredFiling): PackRow[] {
	return (filing.rows ?? []).map((r, index) => {
		const row: PackRow = {
			filing: filing.id,
			index,
			filed: filing.filed,
			type: r.type,
			amount: r.amount,
			asset: r.asset
		};
		if (filing.member) row.member = filing.member;
		if (r.traded) row.traded = r.traded;
		if (r.notified) row.notified = r.notified;
		if (r.owner) row.owner = r.owner;
		if (r.band !== undefined) row.band = r.band;
		if (r.assetType) row.assetType = r.assetType;
		if (r.ticker) row.ticker = r.ticker;
		if (r.symbol) row.symbol = r.symbol;
		if (r.status === 'amended' || r.status === 'deleted') row.status = r.status;
		if (r.unread?.length) row.unread = r.unread.map((u) => u.field);
		if (r.assetType === 'OP' && r.description) row.description = r.description;
		return row;
	});
}

/** The year a row is filed under in its member's packs: its trade year, else its filing year. */
export const tradeYearOf = (r: Pick<PackRow, 'traded' | 'filed'>) => Number((r.traded ?? r.filed).slice(0, 4));

/* ---- Amendments -------------------------------------------------------------- */

/** An asset name for matching: case, punctuation and spacing ignored. */
export const assetKey = (asset: string) =>
	asset
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

/**
 * Every row's mark, over one member's rows of one trade year — the scope that
 * holds every row an amendment could amend, since the trade date has to
 * agree. See the module docblock for the rule. A row with no mark maps to
 * `undefined`.
 */
export function resolveAmendments(rows: readonly PackRow[]): Map<string, Mark | undefined> {
	const marks = new Map<string, Mark | undefined>(rows.map((r) => [rowKey(r), undefined]));
	const originals = rows.filter((r) => !r.status);
	const claims = new Map<string, PackRow[]>();

	for (const a of rows) {
		if (!a.status) continue;
		marks.set(rowKey(a), 'U');
		if (!a.traded) continue;
		const key = assetKey(a.asset);
		const candidates = originals.filter(
			(o) => o.filing !== a.filing && o.filed <= a.filed && o.traded === a.traded && assetKey(o.asset) === key
		);
		if (candidates.length !== 1) continue;
		const o = rowKey(candidates[0]);
		claims.set(o, [...(claims.get(o) ?? []), a]);
	}

	for (const [o, by] of claims) {
		// One original claimed by two amending rows is as ambiguous as two candidates.
		if (by.length !== 1) continue;
		const a = by[0];
		marks.set(o, `${a.status === 'deleted' ? 'X' : 'R'}:${rowKey(a)}`);
		marks.set(rowKey(a), `A:${o}`);
	}
	return marks;
}

/**
 * Whether a row is a trade the feed shows: an original nobody amended, an
 * amending row that replaced one, or one that stands on its own. A replaced
 * or deleted original is hidden, and so is a `Deleted` row once it has hidden
 * what it deleted.
 */
export function isShown(r: PackRow): boolean {
	if (!r.mark) return true;
	if (r.mark === 'U') return true;
	if (r.mark.startsWith('A:')) return r.status !== 'deleted';
	return false;
}

/* ---- Packs ---------------------------------------------------------------------- */

/** A filing as a month or member lists it. */
export interface FilingEntry {
	id: string;
	filed: string;
	state: FilingState;
	/** The reporting year, which with the id builds the PDF's link. */
	year: number;
	member?: string;
	/** As filed — `Khanna, Ro`. */
	name: string;
	seat?: string;
	pages?: number;
	expected?: number;
	read?: number;
}

export function entryOf(f: StoredFiling): FilingEntry {
	const e: FilingEntry = {
		id: f.id,
		filed: f.filed,
		state: f.state,
		year: f.year,
		name: [f.filedAs.last, f.filedAs.first].filter(Boolean).join(', ')
	};
	if (f.member) e.member = f.member;
	if (f.filedAs.seat) e.seat = f.filedAs.seat;
	if (f.pages !== undefined) e.pages = f.pages;
	if (f.expected !== undefined) e.expected = f.expected;
	if (f.read !== undefined) e.read = f.read;
	return e;
}

const STATES: readonly FilingState[] = ['read', 'partial', 'paper', 'missing'];
const num = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : undefined);

export function packEntry(e: FilingEntry): string {
	return [
		e.id,
		e.filed,
		e.state,
		String(e.year),
		e.member ?? '',
		clean(e.name),
		e.seat ?? '',
		e.pages ?? '',
		e.expected ?? '',
		e.read ?? ''
	].join('\t');
}

export function unpackEntry(s: unknown): FilingEntry | null {
	if (typeof s !== 'string') return null;
	const [id, filed, state, year, member, name, seat, pages, expected, read, ...rest] = s.split('\t');
	if (rest.length || read === undefined) return null;
	if (!/^H-\d+$/.test(id) || !ISO.test(filed) || !(STATES as string[]).includes(state) || !num(year)) return null;
	const e: FilingEntry = { id, filed, state: state as FilingState, year: Number(year), name };
	if (member) e.member = member;
	if (seat) e.seat = seat;
	for (const [k, v] of [['pages', pages], ['expected', expected], ['read', read]] as const) {
		const n = num(v);
		if (n !== undefined) e[k] = n;
	}
	return e;
}

export interface MonthPack {
	month: string;
	filings: FilingEntry[];
	rows: PackRow[];
	updatedAt: number;
	expireAt: number;
}

export interface MemberYearPack {
	member: string;
	year: number;
	rows: PackRow[];
	updatedAt: number;
	expireAt: number;
}

export interface MemberDoc {
	member: CongressMember;
	filings: FilingEntry[];
	/** The latest annual report's Schedule A (`domain/congressHoldings.ts`); absent before one is read. */
	holdings?: StoredHoldings;
	updatedAt: number;
	expireAt: number;
}

const byKey = (a: PackRow, b: PackRow) =>
	a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : a.filing < b.filing ? -1 : a.filing > b.filing ? 1 : a.index - b.index;
const byFiled = (a: FilingEntry, b: FilingEntry) =>
	a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * A member-year rebuilt from the filings a run touched: their rows taken out
 * and put back, rows past retention dropped, and the amendment rule run again
 * over all of it. Returns the pack and every row whose mark changed — rows
 * whose month packs must be rewritten too, even when their filing was not
 * read this run.
 */
export function rebuildMemberYear(
	prior: MemberYearPack | null,
	member: string,
	year: number,
	touched: ReadonlySet<string>,
	incoming: readonly PackRow[],
	today: string,
	now: number
): { pack: MemberYearPack; changed: PackRow[] } {
	const cutoff = retentionCutoff(today);
	const before = new Map((prior?.rows ?? []).map((r) => [rowKey(r), r.mark]));
	const rows = [
		...(prior?.rows ?? []).filter((r) => !touched.has(r.filing)),
		...incoming.filter((r) => r.member === member && tradeYearOf(r) === year)
	]
		.filter((r) => r.filed >= cutoff)
		.map(({ mark: _, ...r }) => r as PackRow)
		.sort(byKey);
	const marks = resolveAmendments(rows);
	const changed: PackRow[] = [];
	for (const r of rows) {
		const mark = marks.get(rowKey(r));
		if (mark) r.mark = mark;
		if (!touched.has(r.filing) && before.get(rowKey(r)) !== mark) changed.push(r);
	}
	const newest = rows.reduce((d, r) => (r.filed > d ? r.filed : d), '');
	return {
		pack: { member, year, rows, updatedAt: now, expireAt: newest ? expiryOf(newest) : expiryOf(today) },
		changed
	};
}

/**
 * A month rebuilt from the filings a run touched, and from the marks the
 * touched member-years now give (`marks`, by row key). An amending row of a
 * filer with no member match has no member-year to be resolved in, and stands
 * on its own.
 */
export function rebuildMonth(
	prior: MonthPack | null,
	month: string,
	touched: readonly StoredFiling[],
	marks: ReadonlyMap<string, Mark | undefined>,
	today: string,
	now: number
): MonthPack {
	const cutoff = retentionCutoff(today);
	const ids = new Set(touched.map((f) => f.id));
	const mine = touched.filter((f) => monthOf(f.filed) === month);
	const rows = [
		...(prior?.rows ?? []).filter((r) => !ids.has(r.filing)),
		...mine.flatMap(rowsOf).map((r) => (!r.member && r.status ? { ...r, mark: 'U' as const } : r))
	]
		.filter((r) => r.filed >= cutoff)
		.sort(byKey);
	for (const r of rows) {
		const key = rowKey(r);
		if (!marks.has(key)) continue;
		const mark = marks.get(key);
		if (mark) r.mark = mark;
		else delete r.mark;
	}
	const filings = [...(prior?.filings ?? []).filter((e) => !ids.has(e.id)), ...mine.map(entryOf)]
		.filter((e) => e.filed >= cutoff)
		.sort(byFiled);
	return { month, filings, rows, updatedAt: now, expireAt: expiryOf(lastDayOf(month)) };
}

/**
 * When a member's document may be deleted: six months after its newest
 * filing, or two years after its holdings' report, whichever is later
 * (`domain/congressHoldings.ts` says why holdings are kept longer).
 */
function memberExpiry(filings: readonly FilingEntry[], holdings: StoredHoldings | undefined, today: string): number {
	const trades = expiryOf(filings.at(-1)?.filed ?? today);
	return holdings ? Math.max(trades, holdingsExpiry(holdings.filed)) : trades;
}

/** A member's document: identity from today's chamber list, every filing still kept, and the holdings it had. */
export function rebuildMember(
	prior: MemberDoc | null,
	member: CongressMember,
	touched: readonly StoredFiling[],
	today: string,
	now: number
): MemberDoc {
	const cutoff = retentionCutoff(today);
	const mine = touched.filter((f) => f.member === member.id);
	const ids = new Set(mine.map((f) => f.id));
	const filings = [...(prior?.filings ?? []).filter((e) => !ids.has(e.id)), ...mine.map(entryOf)]
		.filter((e) => e.filed >= cutoff)
		.sort(byFiled);
	const doc: MemberDoc = { member, filings, updatedAt: now, expireAt: 0 };
	if (prior?.holdings) doc.holdings = prior.holdings;
	doc.expireAt = memberExpiry(filings, doc.holdings, today);
	return doc;
}

/**
 * A member's document with a newly read annual report as its holdings — when
 * it ranks at or above the one it holds (`annualRank`: a later year, or a
 * later amendment of the same one), so a run can never put an older report
 * back over a newer one. `null` when it does not, and nothing is written.
 * Filings past retention are dropped as `rebuildMember` drops them.
 */
export function withHoldings(
	prior: MemberDoc | null,
	member: CongressMember,
	holdings: StoredHoldings,
	today: string,
	now: number
): MemberDoc | null {
	if (prior?.holdings && annualRank(holdings, prior.holdings) < 0) return null;
	const cutoff = retentionCutoff(today);
	const filings = (prior?.filings ?? []).filter((e) => e.filed >= cutoff);
	return { member, filings, holdings, updatedAt: now, expireAt: memberExpiry(filings, holdings, today) };
}

/* ---- The ledger ------------------------------------------------------------------ */

export interface CongressLedger {
	chamber: ArchiveChamber;
	/** `DocID` → filing date, for every filing stored (in any state) and still inside retention. */
	read: Record<string, string>;
	/** `DocID` → the filing date and the first day its PDF answered 404, for 404s under seven days. */
	pending: Record<string, { filed: string; since: string }>;
	/** Reporting year → the index's validators, only for a year with nothing left to read. */
	indexes: Record<string, IndexStamp>;
	/** Annual reports and their amendments, by `DocID`: what became of each (`domain/congressHoldings.ts`). */
	annuals: Record<string, AnnualEntry>;
	/** The newest filing date stored. */
	through?: string;
	updatedAt: number;
	/**
	 * The heartbeat: when a run last read the index to the end, epoch ms —
	 * written by every run that did, a `304` included, where `updatedAt` moves
	 * only when the ledger's contents do. The feed's staleness is measured
	 * from it (`lastChecked`), since a quiet week of `304`s otherwise leaves
	 * no trace a reader could tell from a scheduler that stopped.
	 */
	checkedAt?: number;
}

/** When a run last read the index: the heartbeat, else — a ledger from before it — its last change. */
export const lastChecked = (l: Pick<CongressLedger, 'checkedAt' | 'updatedAt'>) => l.checkedAt ?? l.updatedAt;

/** What an index answered that makes the next read of it conditional. */
export interface IndexStamp {
	etag?: string;
	lastModified?: string;
}

export const emptyLedger = (): CongressLedger => ({
	chamber: 'house',
	read: {},
	pending: {},
	indexes: {},
	annuals: {},
	updatedAt: 0
});

/** One filing as the run plans it — the index's fields it needs. */
export interface Planned {
	docId: string;
	year: number;
	filed: string;
	filingType: string;
}

/**
 * Which index entries this run reads: periodic transaction reports (`P`)
 * filed inside retention and not in the ledger, oldest filing date first, at
 * most `limit`. The rest is the backlog, read by the runs after.
 */
export function planRun<T extends Planned>(
	entries: readonly T[],
	ledger: CongressLedger,
	today: string,
	limit = READS_PER_RUN
): { todo: T[]; backlog: number; candidates: number } {
	const cutoff = retentionCutoff(today);
	const seen = new Set<string>();
	const open = entries
		.filter((e) => {
			if (e.filingType !== 'P' || e.filed < cutoff || e.filed > today || seen.has(e.docId)) return false;
			seen.add(e.docId);
			return true;
		})
		.sort((a, b) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : a.docId < b.docId ? -1 : 1));
	const todo = open.filter((e) => !Object.hasOwn(ledger.read, e.docId));
	return { todo: todo.slice(0, limit), backlog: Math.max(0, todo.length - limit), candidates: open.length };
}

/**
 * The ledger after a run: what it stored added, the 404s it met recorded or
 * cleared, everything past retention pruned, and each index's validators
 * kept only if that year has nothing left to read.
 */
export function nextLedger(
	prior: CongressLedger,
	run: {
		stored: readonly { docId: string; filed: string }[];
		/** 404s this run, not yet seven days old. */
		pending: readonly { docId: string; filed: string; since: string }[];
		/** Every id the run attempted, so a pending 404 that now answered (or failed otherwise) is cleared. */
		attempted: readonly string[];
		/** Per year read this run: its validators and whether anything in it is still unread. */
		indexes: readonly ({ year: number; drained: boolean; notModified: boolean } & IndexStamp)[];
		/** What became of each annual the run attempted. */
		annuals?: readonly { docId: string; entry: AnnualEntry }[];
	},
	today: string,
	now: number
): CongressLedger {
	const cutoff = retentionCutoff(today);
	const read: Record<string, string> = {};
	for (const [id, filed] of Object.entries(prior.read)) if (filed >= cutoff) read[id] = filed;
	for (const s of run.stored) read[s.docId] = s.filed;

	const pending: Record<string, { filed: string; since: string }> = {};
	const attempted = new Set(run.attempted);
	for (const [id, p] of Object.entries(prior.pending)) {
		if (p.filed >= cutoff && !attempted.has(id) && !Object.hasOwn(read, id)) pending[id] = p;
	}
	for (const p of run.pending) pending[p.docId] = { filed: p.filed, since: p.since };

	const indexes: Record<string, IndexStamp> = {};
	for (const [year, stamp] of Object.entries(prior.indexes)) indexes[year] = { ...stamp };
	for (const i of run.indexes) {
		if (i.notModified) continue;
		const stamp: IndexStamp = {};
		if (i.etag) stamp.etag = i.etag;
		if (i.lastModified) stamp.lastModified = i.lastModified;
		if (i.drained && (stamp.etag || stamp.lastModified)) indexes[String(i.year)] = stamp;
		else delete indexes[String(i.year)];
	}

	const annuals = nextAnnuals(prior.annuals, run.annuals ?? [], today);
	const through = Object.values(read).reduce((d, f) => (f > d ? f : d), prior.through ?? '');
	return { chamber: prior.chamber, read, pending, indexes, annuals, ...(through ? { through } : {}), updatedAt: now };
}

/* ---- Sizes ------------------------------------------------------------------- */

/** A document's size as the drivers count it: its JSON, in bytes. */
export const docBytes = (doc: unknown) => new TextEncoder().encode(JSON.stringify(doc)).length;

/** Whether a document fits under Firestore's ceiling, with room for its field names' overhead. */
export const fits = (doc: unknown) => docBytes(doc) < DOC_CEILING - 16_384;

/* ---- The packed documents, as the store writes them -------------------------------- */

export interface PackedMonth {
	month: string;
	filings: string[];
	rows: string[];
	updatedAt: number;
	expireAt: number;
}

export interface PackedMemberYear {
	member: string;
	year: number;
	rows: string[];
	updatedAt: number;
	expireAt: number;
}

export interface PackedMember {
	member: CongressMember;
	filings: string[];
	holdings?: PackedHoldings;
	updatedAt: number;
	expireAt: number;
}

export interface PackedLedger {
	chamber: ArchiveChamber;
	/** `"20030891 2026-10-03"`. */
	read: string[];
	/** `"20030891 2026-10-03 2026-10-04"` — filed, then the first 404. */
	pending: string[];
	indexes: Record<string, IndexStamp>;
	/** `"10075701 2026-05-15 P000197 2025 stored"` (`packAnnualEntry`). */
	annuals: string[];
	through?: string;
	updatedAt: number;
	checkedAt?: number;
}

export const packMonth = (p: MonthPack): PackedMonth => ({
	month: p.month,
	filings: p.filings.map(packEntry),
	rows: p.rows.map(packRow),
	updatedAt: p.updatedAt,
	expireAt: p.expireAt
});

export const packMemberYear = (p: MemberYearPack): PackedMemberYear => ({
	member: p.member,
	year: p.year,
	rows: p.rows.map(packRow),
	updatedAt: p.updatedAt,
	expireAt: p.expireAt
});

export const packMember = (p: MemberDoc): PackedMember => ({
	member: p.member,
	filings: p.filings.map(packEntry),
	...(p.holdings ? { holdings: packHoldings(p.holdings) } : {}),
	updatedAt: p.updatedAt,
	expireAt: p.expireAt
});

export const packLedger = (l: CongressLedger): PackedLedger => ({
	chamber: l.chamber,
	read: Object.entries(l.read).map(([id, filed]) => `${id} ${filed}`),
	pending: Object.entries(l.pending).map(([id, p]) => `${id} ${p.filed} ${p.since}`),
	indexes: Object.fromEntries(Object.entries(l.indexes).map(([y, v]) => [y, { ...v }])),
	annuals: Object.entries(l.annuals).map(([id, a]) => packAnnualEntry(id, a)),
	...(l.through ? { through: l.through } : {}),
	updatedAt: l.updatedAt,
	...(l.checkedAt !== undefined ? { checkedAt: l.checkedAt } : {})
});

type Raw = Record<string, unknown> | null | undefined;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strings = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const present = <T>(v: T | null): v is T => v !== null;

export function unpackMonth(raw: Raw): MonthPack | null {
	if (!raw || typeof raw.month !== 'string' || !/^\d{4}-\d{2}$/.test(raw.month)) return null;
	return {
		month: raw.month,
		filings: strings(raw.filings).map(unpackEntry).filter(present),
		rows: strings(raw.rows).map(unpackRow).filter(present),
		updatedAt: isNum(raw.updatedAt) ? raw.updatedAt : 0,
		expireAt: isNum(raw.expireAt) ? raw.expireAt : expiryOf(lastDayOf(raw.month))
	};
}

export function unpackMemberYear(raw: Raw): MemberYearPack | null {
	if (!raw || typeof raw.member !== 'string' || !isNum(raw.year)) return null;
	const rows = strings(raw.rows).map(unpackRow).filter(present);
	return {
		member: raw.member,
		year: raw.year,
		rows,
		updatedAt: isNum(raw.updatedAt) ? raw.updatedAt : 0,
		expireAt: isNum(raw.expireAt) ? raw.expireAt : 0
	};
}

export function unpackMember(raw: Raw): MemberDoc | null {
	const m = raw?.member as CongressMember | undefined;
	if (!raw || !m || typeof m.id !== 'string' || typeof m.name !== 'string') return null;
	const doc: MemberDoc = {
		member: m,
		filings: strings(raw.filings).map(unpackEntry).filter(present),
		updatedAt: isNum(raw.updatedAt) ? raw.updatedAt : 0,
		expireAt: isNum(raw.expireAt) ? raw.expireAt : 0
	};
	const holdings = unpackHoldings(raw.holdings);
	if (holdings) doc.holdings = holdings;
	return doc;
}

export function unpackLedger(raw: Raw): CongressLedger | null {
	if (!raw || raw.chamber !== 'house') return null;
	const read: Record<string, string> = {};
	for (const s of strings(raw.read)) {
		const [id, filed] = typeof s === 'string' ? s.split(' ') : [];
		if (id && /^\d+$/.test(id) && ISO.test(filed ?? '')) read[id] = filed;
	}
	const pending: Record<string, { filed: string; since: string }> = {};
	for (const s of strings(raw.pending)) {
		const [id, filed, since] = typeof s === 'string' ? s.split(' ') : [];
		if (id && /^\d+$/.test(id) && ISO.test(filed ?? '') && ISO.test(since ?? '')) pending[id] = { filed, since };
	}
	const indexes: Record<string, IndexStamp> = {};
	if (raw.indexes && typeof raw.indexes === 'object') {
		for (const [y, v] of Object.entries(raw.indexes as Record<string, Record<string, unknown>>)) {
			if (!/^\d{4}$/.test(y) || !v || typeof v !== 'object') continue;
			const stamp: IndexStamp = {};
			if (typeof v.etag === 'string') stamp.etag = v.etag;
			if (typeof v.lastModified === 'string') stamp.lastModified = v.lastModified;
			if (stamp.etag || stamp.lastModified) indexes[y] = stamp;
		}
	}
	const annuals: Record<string, AnnualEntry> = {};
	for (const s of strings(raw.annuals)) {
		const a = unpackAnnualEntry(s);
		if (a) annuals[a[0]] = a[1];
	}
	return {
		chamber: 'house',
		read,
		pending,
		indexes,
		annuals,
		...(typeof raw.through === 'string' && ISO.test(raw.through) ? { through: raw.through } : {}),
		updatedAt: isNum(raw.updatedAt) ? raw.updatedAt : 0,
		...(isNum(raw.checkedAt) ? { checkedAt: raw.checkedAt } : {})
	};
}

/** A stored filing, read back. Anything without its id, date and state is not a filing. */
export function unpackFiling(raw: Raw): StoredFiling | null {
	if (!raw || typeof raw.id !== 'string' || typeof raw.filed !== 'string' || !ISO.test(raw.filed)) return null;
	if (!(STATES as unknown[]).includes(raw.state)) return null;
	return { ...(raw as unknown as StoredFiling), expireAt: isNum(raw.expireAt) ? raw.expireAt : expiryOf(raw.filed) };
}

/** Whether a stored document is still inside retention — TTL can lag a day. */
export const readableDoc = (doc: { expireAt: number }, now: number) => doc.expireAt > now;
