/**
 * Congressional trades — the vocabulary of a Periodic Transaction Report.
 *
 * A PTR is the form a member of Congress files within 45 days of a trade of
 * more than $1,000 (the STOCK Act). This module is the form's own tables as
 * code: the eleven amount ranges a filer ticks, the optional owner column,
 * the four transaction types, the 45-day limit, and the ticker a filer writes
 * in parentheses. `houseReport.ts` reads a filing into rows; this says what a
 * row's cells mean. Pure, so each decision below is one test away.
 *
 * ## The owner's decisions (1 November 2026), and why they live here
 *
 * The full write-up is `design/politicians.md`, section 11.
 *
 * 1. **The Senate is read.** The server may agree to the eFD site's terms
 *    (5 U.S.C. § 13107(c)) on each session; that half is a later phase.
 * 2. **Paper filings are not itemised.** A scanned PTR is never transcribed:
 *    it is left out of the feed's table, its counts and its header sentence,
 *    and the member page carries one line — "N reports filed on paper, not
 *    itemised — view PDFs". `isElectronicPtr` is the test.
 * 3. **A blank owner column is "Not stated", never "Self".** The House's
 *    instruction guide (2025, p. 15) says a filer *may* mark a spouse's,
 *    child's or joint asset; a blank only means the optional label was not
 *    used. "Self" would print an inference as a fact. So `ownerOf('')` is
 *    absent, and `ownerLabel(undefined)` is `NOT_STATED`.
 * 4. **Retention is six months**, and the feed's windows are 14D, 30D and 90D
 *    (`WINDOWS` — there is no 1Y). A member's holdings come from the latest
 *    annual report whatever its age.
 * 5. **Congress is Meridian Plus** (`congress` in `PLUS_FEATURES`; owner,
 *    4–8 December 2026), which reverses this point's earlier "never gated".
 *    Free readers are refused the feed and member pages alike with a 402 (owner,
 *    10 December 2026: the whole feature is locked). The earlier reason is kept here because it
 *    still applies to the decision: § 13107(c) forbids using these reports for
 *    a commercial purpose other than news dissemination to the public. Whether
 *    a paid tier over them is that is the owner's call, raised with #357.
 * 6. **A fifth scheduled job**, twice a day, collects them.
 * 7. **No community legislators dataset.** A former member neither chamber's
 *    current list carries is shown as filed, with no member page.
 *
 * ## Absent means absent
 *
 * Every reader here answers `undefined` for what it cannot read rather than a
 * plausible default: an amount the filer typed as an exact figure has no
 * band, an unknown owner code has no owner, a malformed date has no days.
 */

/* ---- Amount bands ------------------------------------------------------- */

/** One of the form's amount ranges. `max` is absent for the open-ended two. */
export interface AmountBand {
	label: string;
	min: number;
	max?: number;
}

/**
 * The eleven ranges, in the form's order — so a band's index is its rank. The
 * eleventh is the form's own separate box for a spouse's or dependent child's
 * asset over $1,000,000, which the filer may tick instead of a range; it is
 * not a twelfth step above the tenth, and it overlaps the seventh and up.
 */
export const AMOUNT_BANDS: readonly AmountBand[] = [
	{ label: '$1,001 - $15,000', min: 1_001, max: 15_000 },
	{ label: '$15,001 - $50,000', min: 15_001, max: 50_000 },
	{ label: '$50,001 - $100,000', min: 50_001, max: 100_000 },
	{ label: '$100,001 - $250,000', min: 100_001, max: 250_000 },
	{ label: '$250,001 - $500,000', min: 250_001, max: 500_000 },
	{ label: '$500,001 - $1,000,000', min: 500_001, max: 1_000_000 },
	{ label: '$1,000,001 - $5,000,000', min: 1_000_001, max: 5_000_000 },
	{ label: '$5,000,001 - $25,000,000', min: 5_000_001, max: 25_000_000 },
	{ label: '$25,000,001 - $50,000,000', min: 25_000_001, max: 50_000_000 },
	{ label: 'Over $50,000,000', min: 50_000_001 },
	{ label: 'Spouse/DC Over $1,000,000', min: 1_000_001 }
];

const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();
const BAND_INDEX = new Map(AMOUNT_BANDS.map((b, i) => [squash(b.label), i]));

/**
 * The band an amount cell names, 0–10, or `undefined` when it names none.
 *
 * Matched with whitespace removed, because a long range wraps onto a second
 * line in the PDF and the reader joins the lines with a space wherever the
 * wrap fell. Anything else — the exact figures a few filers type (`$823.45`)
 * — has no band and is kept as filed by the caller.
 */
export function bandOf(amount: string): number | undefined {
	return BAND_INDEX.get(squash(amount));
}

/* ---- Owner -------------------------------------------------------------- */

export type OwnerCode = 'SP' | 'JT' | 'DC';
export type Owner = 'spouse' | 'joint' | 'child';

const OWNERS: Record<OwnerCode, Owner> = { SP: 'spouse', JT: 'joint', DC: 'child' };

/** What a blank owner column says, on screen. Never "Self" — decision 3 above. */
export const NOT_STATED = 'Not stated';

const OWNER_LABELS: Record<Owner, string> = { spouse: 'Spouse', joint: 'Joint', child: 'Child' };

/** Whether `text` is one of the three codes the form allows. */
export function isOwnerCode(text: string): text is OwnerCode {
	return Object.hasOwn(OWNERS, text);
}

/**
 * The owner a cell names, or `undefined` for a blank one — and for anything
 * that is not one of the three codes, which the reader flags as unread.
 */
export function ownerOf(code: string | undefined): Owner | undefined {
	const c = code?.trim() ?? '';
	return isOwnerCode(c) ? OWNERS[c] : undefined;
}

/** The owner as a reader sees it: `Spouse`, `Joint`, `Child` or `Not stated`. */
export function ownerLabel(owner: Owner | undefined): string {
	return owner ? OWNER_LABELS[owner] : NOT_STATED;
}

/* ---- Transaction type --------------------------------------------------- */

export type TradeKind = 'purchase' | 'sale' | 'partial-sale' | 'exchange';

const KINDS: Record<string, TradeKind> = {
	P: 'purchase',
	S: 'sale',
	'S (partial)': 'partial-sale',
	E: 'exchange'
};

/** The four codes, as the form prints them. */
export const TRADE_TYPES = Object.keys(KINDS) as readonly string[];

/** `P`, `S`, `S (partial)`, `E` → the kind; anything else → `undefined`. */
export function kindOf(type: string): TradeKind | undefined {
	const t = type.replace(/\s+/g, ' ').replace(/\(\s+/, '(').replace(/\s+\)/, ')').trim();
	return Object.hasOwn(KINDS, t) ? KINDS[t] : undefined;
}

/* ---- Filed after -------------------------------------------------------- */

/**
 * The STOCK Act's outer limit: a trade is reported within 30 days of the
 * filer being notified of it and never later than 45 days after it was made.
 * The trade date is the one every row has, so lateness is counted from it.
 */
export const FILING_LIMIT_DAYS = 45;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function dayNumber(iso: string): number | undefined {
	const m = ISO.exec(iso);
	if (!m) return undefined;
	const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	const d = new Date(t);
	// `Date.UTC` rolls 2026-02-30 into March; a date that rolled is not a date.
	if (d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return undefined;
	return t / 86_400_000;
}

/**
 * Days from the trade to the filing, both `YYYY-MM-DD`. Negative when the
 * filer dated the trade after the filing — a filer's error, kept as filed and
 * never corrected. `undefined` when either date is not a date.
 */
export function filedAfter(traded: string, filed: string): number | undefined {
	const a = dayNumber(traded);
	const b = dayNumber(filed);
	return a === undefined || b === undefined ? undefined : b - a;
}

/** Whether a filing came after the 45-day limit. `undefined` when it cannot be told. */
export function isLate(traded: string, filed: string): boolean | undefined {
	const days = filedAfter(traded, filed);
	return days === undefined ? undefined : days > FILING_LIMIT_DAYS;
}

/* ---- Ticker ------------------------------------------------------------- */

/**
 * The ticker a filer wrote in parentheses in the asset cell —
 * `Accenture plc Class A Ordinary Shares (ACN) [ST]` → `ACN` — or `undefined`.
 *
 * The last parenthesised group of capitals (with `.` or `-` for share
 * classes, `BRK.B`) wins, because a company name can carry its own
 * parentheses earlier on. Only the filer's own ticker is ever read: no name
 * is matched to a symbol here, and a bond is not its issuer's stock
 * (`design/politicians.md`, section 7). Whether the ticker resolves to a
 * security is a later question, answered against the SEC's map at ingest.
 */
export function tickerOf(asset: string): string | undefined {
	const all = [...asset.matchAll(/\(([A-Z][A-Z0-9]{0,5}(?:[.-][A-Z0-9]{1,2})?)\)/g)];
	return all.at(-1)?.[1];
}

/** The asset-type code in brackets — `[ST]`, `[GS]`, `[OP]` — or `undefined`. */
export function assetTypeOf(asset: string): string | undefined {
	return [...asset.matchAll(/\[([A-Z]{2})\]/g)].at(-1)?.[1];
}

/* ---- Filings ------------------------------------------------------------ */

/**
 * Whether a House filing is from the electronic system, from its `DocID`
 * alone: eight digits starting `200` is the electronic generator, which has a
 * text layer; anything else is a scan with none. Measured 962 of 962 on the
 * 2025–26 PTRs. A paper filing is never parsed (decision 2 above).
 */
export function isElectronicPtr(docId: string): boolean {
	return /^200\d{5}$/.test(docId);
}

/** The feed's windows (decision 4). Anything else is a 404, not a default. */
export const WINDOWS = ['14D', '30D', '90D'] as const;
export type FeedWindow = (typeof WINDOWS)[number];

/** How long the store keeps a filing's rows (decision 4): six months. */
export const RETENTION_MONTHS = 6;
