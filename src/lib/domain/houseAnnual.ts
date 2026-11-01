/**
 * An electronic House annual report — its header and Schedule A, the
 * member's holdings — read by position from its text items.
 *
 * The member page's Holdings view is the member's **latest annual Financial
 * Disclosure Report**, whatever its age (owner's decision 4,
 * `design/politicians.md` section 11), and says it is a year behind. Later
 * trades are never added on top: a holding is what the filer reported at the
 * end of the year, and a PTR is a trade, and the one is not arithmetic on the
 * other. Schedule B of the same report repeats the year's transactions and is
 * not read: the PTRs are the earlier and authoritative record of each trade.
 *
 * `sources/houseClerk.ts` turns the PDF into `{ page, x, y, text }` items
 * with pdfjs, exactly as it does for a PTR; this turns them into rows. No PDF
 * library here, so the tests run on saved item arrays (`fixtures/house/`).
 *
 * ## The template (measured 1 November 2026, every electronic annual of 2025)
 *
 * One generator, the PTR's: a filer block (`Name:`, `Status:`,
 * `State/District:`), a filing block (`Filing Type:` — `Annual Report` or
 * `Amendment Report` —, `Filing Year:`, `Filing Date:`, and `Period Covered:`
 * on a candidate's report only), then the schedules, each under a small-caps
 * heading that comes out as its capitals (`S A: A "U" I` for "Schedule A:
 * Assets and "Unearned" Income"). Schedule A is a table with the columns
 * **Asset, Owner, Value of Asset, Income Type(s), Income, Tx. > $1,000?**,
 * its header repeated at the top of each page it runs over, ending at a
 * footnote (`* For the complete list of asset type abbreviations…`) or the
 * next heading. `None disclosed.` under the heading is a report with no
 * assets, which is a fact, not a failure.
 *
 * - **An asset is held in an account** with `⇒`: `E*Trade Brokerage Account
 *   ⇒` on the row's first line and the holding on the next. The text before
 *   the arrow is the account (`subholding`); the asset is what follows it.
 * - **Every asset name ends with its type code**, `[ST]`, `[EF]`, `[5F]`
 *   (the filing system makes the filer pick one). A row's name runs from its
 *   first line to the line that ends with a code; the next unlabelled line in
 *   the Asset column starts the next row.
 * - **Sub-lines** sit under the name — `D:` description, `L:` location, `C:`
 *   comments — and own their continuations, which are a line's height under
 *   them; a row's next asset is a row gap down (24 points or more against
 *   10.5).
 * - **The other columns belong to the row whose first line is above them**,
 *   so a value or an income range wrapped onto a second line, or onto the next
 *   page, stays with its row. Strings at the top of a page above its first
 *   row are the end of the previous page's last row — a page break is
 *   stitched as the PTR reader stitches it.
 *
 * ## The check, such as it is
 *
 * A PTR prints one `Filing Status` line per row and so states its own row
 * count. Schedule A states none — no count, no total, no per-row marker. The
 * best available is a second, independent reading of the same table: **every
 * asset has one value cell**, so `expected` is the cells in the Value column,
 * counted from that column alone (a range wrapped onto two lines is one
 * cell), while `read` is the rows anchored on the Asset column. A row merged
 * into its neighbour, split in two, or lost at a page break makes them
 * differ, and the report is stored as partly read. Every row must also end
 * its name with a type code, or its asset is flagged unread. Over the 417
 * electronic 2025 annuals with a table, the two readings agree on all 417.
 * What no check can see is an asset whose every string is missing from the
 * text layer, because the report prints nothing else to count it by.
 *
 * ## Nothing is dropped
 *
 * A row that cannot fill a field keeps what it read and names the field in
 * `unread` with the raw text. Values and income are kept **as filed**:
 * `valueBand` is set only when the value is one of Schedule A's own thirteen
 * steps (`VALUE_BANDS`, which start at `None` and `$1 - $1,000` and are
 * not the PTR's eleven); an exact figure (`$4,519.00`) or `Undetermined` is a
 * value without a band, never a guess at one. The owner is the PTR's optional
 * column — `SP`, `JT`, `DC`, or blank, which is "not stated", never "self".
 */

import { isOwnerCode, tickerOf, type OwnerCode } from './congress';
import { readFiler, usDate, type HouseFiler, type TextItem, type Unread } from './houseReport';

/* ---- Value bands --------------------------------------------------------- */

/** One step of Schedule A's "Value of Asset". `max` is absent for the open-ended two. */
export interface ValueBand {
	label: string;
	min: number;
	max?: number;
}

/**
 * Schedule A's value steps, in the form's order, so an index is a rank —
 * thirteen, as the 2025 reports print them. The first two are ones the PTR's
 * amounts do not have, because a trade under $1,001 is not reported at all:
 * `None` (an asset reported for its income, worth nothing at the year's end —
 * sold, or emptied) and `$1 - $1,000`, which the reports print separately
 * (1,794 and 436 of the 2025 assets), so the design's single "None (or less
 * than $1,001)" step is two here. The last is the form's separate box for a
 * spouse's or dependent child's asset over $1,000,000, which overlaps the
 * ninth and up; it is not a step above the twelfth.
 */
export const VALUE_BANDS: readonly ValueBand[] = [
	{ label: 'None', min: 0, max: 0 },
	{ label: '$1 - $1,000', min: 1, max: 1_000 },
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
const VALUE_INDEX = new Map<string, number>(VALUE_BANDS.map((b, i): [string, number] => [squash(b.label), i]));

/**
 * The step a value cell names, 0–12, or `undefined` when it names none —
 * an exact figure, `Undetermined`, or text the reader could not place.
 * Whitespace is ignored, because a range wraps onto a second line wherever
 * the column broke it.
 */
export function valueBandOf(value: string): number | undefined {
	return VALUE_INDEX.get(squash(value));
}

/** A dollar figure the filer typed instead of ticking a step: `$4,519.00`, `$0`. */
const EXACT = /^\$\d{1,3}(?:,\d{3})*(?:\.\d{2})?$/;

/** Whether a value cell is something the form allows, banded or not. */
function isValue(value: string): boolean {
	return valueBandOf(value) !== undefined || EXACT.test(value) || value === 'Undetermined';
}

/* ---- Filings ------------------------------------------------------------- */

/**
 * Whether an annual-report `DocID` is from the electronic system: eight
 * digits starting `100`. Paper annuals are seven digits starting `911` —
 * measured on all 560 annuals and amendments in the 2025 index (526
 * electronic, 34 paper), the PTR's rule with the annual's own ranges. A paper
 * report is a scan and is never transcribed.
 */
export function isElectronicAnnual(docId: string): boolean {
	return /^100\d{5}$/.test(docId);
}

/**
 * What the report says it is. `annual` and `amendment` are the two that hold
 * a member's year-end assets; `other` is a candidate's or new filer's report
 * — the index files a candidate's amendment under the same `A` as an annual's
 * — and is not holdings, whatever its Schedule A says.
 */
export type AnnualKind = 'annual' | 'amendment' | 'other';

export interface AnnualHeader {
	filer: HouseFiler;
	/** As printed — `Annual Report`, `Amendment Report`. */
	filingType?: string;
	kind: AnnualKind;
	/** The calendar year the report covers. */
	year?: number;
	/** `YYYY-MM-DD`, as printed. */
	filed?: string;
	/** As printed; only a candidate's report has one. */
	periodCovered?: string;
	unread?: Unread<'filingType' | 'year' | 'filed'>[];
}

export type AssetField = 'asset' | 'owner' | 'value';

/** One Schedule A asset, as filed. */
export interface HoldingAsset {
	/** The page the row starts on. */
	page: number;
	/** The asset as filed, its lines joined — `SPDR S&P 500 (SPY) [EF]`. */
	asset: string;
	/** The account it is held in, the text before `⇒` — `E*Trade Brokerage Account`. */
	subholding?: string;
	/** As filed; absent when the column is blank ("not stated"). */
	owner?: OwnerCode;
	/** `ST`, `EF`, `5F`, … from the closing brackets. */
	assetType?: string;
	/** The filer's own ticker in parentheses, when there is one. */
	ticker?: string;
	/** 0–12, Schedule A's step, only when `value` is one of them. */
	valueBand?: number;
	/** The value cell as filed, always ('' when blank). */
	value: string;
	/** As filed, split on commas — `['Capital Gains', 'Interest']`. */
	incomeTypes?: string[];
	/** The income cell as filed — `$1 - $200`, `$13,482.00`, `None`. */
	income?: string;
	description?: string;
	location?: string;
	comments?: string;
	unread?: Unread<AssetField>[];
}

export type ScheduleAState =
	/** A table was read. */
	| 'table'
	/** The heading, then "None disclosed." — no assets, by the filer's own word. */
	| 'none-disclosed'
	/** No heading or no table where one should be: nothing is known. */
	| 'not-found';

export type HouseAnnual =
	| {
			docId: string;
			paper: false;
			pages: number;
			header: AnnualHeader;
			scheduleA: ScheduleAState;
			assets: HoldingAsset[];
			/** Value cells in Schedule A's Value column: how many assets it holds. */
			expected: number;
			/** Rows read on the Asset column. Equal to `expected`, or the report is partly read. */
			read: number;
	  }
	| { docId: string; paper: true };

/** The report's header and Schedule A, or `{ paper: true }` for a scan's `DocID`. */
export function readHouseAnnual(docId: string, items: readonly TextItem[]): HouseAnnual {
	if (!isElectronicAnnual(docId)) return { docId, paper: true };
	const { assets, expected, state } = readScheduleA(items);
	return {
		docId,
		paper: false,
		pages: items.reduce((n, i) => Math.max(n, i.page), 0),
		header: readAnnualHeader(items),
		scheduleA: state,
		assets,
		expected,
		read: assets.length
	};
}

/* ---- The header ------------------------------------------------------------ */

function valueOf(items: readonly TextItem[], label: string): string | undefined {
	const at = items.find((i) => i.text === label);
	if (!at) return undefined;
	return items
		.filter((i) => i.page === at.page && Math.abs(i.y - at.y) < 1.5 && i.x > at.x + 1)
		.sort((a, b) => a.x - b.x)
		.map((i) => i.text)
		.join(' ');
}

export function readAnnualHeader(items: readonly TextItem[]): AnnualHeader {
	const filer = readFiler(items);
	const unread: Unread<'filingType' | 'year' | 'filed'>[] = [];
	const header: AnnualHeader = { filer, kind: 'other' };

	const filingType = valueOf(items, 'Filing Type:');
	if (filingType) header.filingType = filingType;
	else unread.push({ field: 'filingType', text: '' });

	const yearText = valueOf(items, 'Filing Year:') ?? '';
	if (/^\d{4}$/.test(yearText)) header.year = Number(yearText);
	else unread.push({ field: 'year', text: yearText });

	const filedText = valueOf(items, 'Filing Date:') ?? '';
	const filed = usDate(filedText);
	if (filed) header.filed = filed;
	else unread.push({ field: 'filed', text: filedText });

	const period = valueOf(items, 'Period Covered:');
	if (period) header.periodCovered = period;

	// A candidate's report — and its amendment, which the index also files as `A` — covers a period, not a year.
	const sitting = filer.status === 'member' || filer.status === 'former-member';
	if (!period && sitting) {
		if (filingType === 'Annual Report') header.kind = 'annual';
		else if (filingType === 'Amendment Report') header.kind = 'amendment';
	}
	if (unread.length) header.unread = unread;
	return header;
}

/* ---- Schedule A ------------------------------------------------------------ */

type Column = 'asset' | 'owner' | 'value' | 'types' | 'income' | 'income2' | 'tx';

/** A string starts in a column if it starts no more than this left of the header word. */
const SLACK = 3;
/** Strings within this many points of a line are on it. */
const LINE = 1.5;
/** A sub-line's continuation is a line height under it (10.5); the next row is 24 or more. */
const WRAP = 14;
/** An unclosed name followed by a line this far down is two rows, the first missing its code. */
const ROW_GAP = 22;
/** The header's own second and third lines sit within this many points of its first. */
const HEADER_DEPTH = 22;

const CODE_AT_END = /\[([A-Z0-9]{2})\]$/;
const CODE_ONLY = /^(?:\[[A-Z0-9]{2}\]\s*)+$/;
const LABEL = /^(D|L|C):\s?(.*)$/;
const SUBS = { D: 'description', L: 'location', C: 'comments' } as const;

interface PageTable {
	columns: { column: Column; x: number }[];
	top: number;
	bottom: number;
	assetX: number;
}

/** Schedule A's header on one page, and the span of its body. */
function tableOn(page: readonly TextItem[]): PageTable | undefined {
	const head = page.find(
		(v) =>
			v.text === 'Value of Asset' &&
			page.some((a) => a.text === 'Asset' && Math.abs(a.y - v.y) < 0.5) &&
			page.some((o) => o.text === 'Owner' && Math.abs(o.y - v.y) < 0.5)
	);
	if (!head) return undefined;
	const line = page.filter((i) => Math.abs(i.y - head.y) < 0.5).sort((a, b) => a.x - b.x);
	const columns: { column: Column; x: number }[] = [];
	let incomes = 0;
	for (const i of line) {
		if (i.text === 'Asset') columns.push({ column: 'asset', x: i.x });
		else if (i.text === 'Owner') columns.push({ column: 'owner', x: i.x });
		else if (i.text === 'Value of Asset') columns.push({ column: 'value', x: i.x });
		else if (i.text === 'Income Type(s)') columns.push({ column: 'types', x: i.x });
		else if (i.text === 'Income') columns.push({ column: incomes++ ? 'income2' : 'income', x: i.x });
		else if (i.text.startsWith('Tx.')) columns.push({ column: 'tx', x: i.x });
	}
	const assetX = columns.find((c) => c.column === 'asset')!.x;
	const top = Math.max(...page.filter((i) => i.y >= head.y - 0.5 && i.y < head.y + HEADER_DEPTH).map((i) => i.y));
	// A heading (left of the column) or the asset-type footnote ends the table.
	const bottom = page
		.filter((i) => i.y > top + LINE && (i.x < assetX - SLACK || /^\* /.test(i.text)))
		.reduce((y, i) => Math.min(y, i.y), Infinity);
	return { columns, top, bottom, assetX };
}

function columnOf(table: PageTable, x: number): Column {
	let found: Column = table.columns[0].column;
	for (const c of table.columns) if (x >= c.x - SLACK) found = c.column;
	return found;
}

interface Placed extends TextItem {
	column: Column;
}

interface Draft {
	page: number;
	y: number;
	/** Asset-column lines in order, each with the sub-line it belongs to (or none). */
	lines: { label?: keyof typeof SUBS; text: string; page: number; y: number }[];
	cells: Record<Exclude<Column, 'asset'>, string[]>;
}

const emptyCells = (): Draft['cells'] => ({
	owner: [],
	value: [],
	types: [],
	income: [],
	income2: [],
	tx: []
});

/** Schedule A's rows, the value cells counted in its Value column, and whether there was a table at all. */
export function readScheduleA(items: readonly TextItem[]): {
	assets: HoldingAsset[];
	expected: number;
	state: ScheduleAState;
} {
	const pages = new Map<number, TextItem[]>();
	for (const i of items) {
		const list = pages.get(i.page);
		if (list) list.push(i);
		else pages.set(i.page, [i]);
	}

	const body: Placed[] = [];
	for (const [, list] of [...pages].sort((a, b) => a[0] - b[0])) {
		const table = tableOn(list);
		if (!table) continue;
		const rows = list
			.filter((i) => i.y > table.top + LINE / 2 && i.y < table.bottom - 0.5)
			.map((i) => ({ ...i, column: columnOf(table, i.x) }))
			.sort((a, b) => a.y - b.y || a.x - b.x);
		body.push(...rows);
	}

	if (!body.length) {
		const heading = items.find((i) => i.text.startsWith('S A:'));
		const after =
			heading && items.find((i) => i.page === heading.page && i.y > heading.y + LINE && i.y < heading.y + 30);
		const state: ScheduleAState = after?.text === 'None disclosed.' ? 'none-disclosed' : 'not-found';
		return { assets: [], expected: 0, state };
	}

	// The Asset column as lines: strings on one line joined left to right (the `⇒` is its own string).
	const assetLines: { page: number; y: number; text: string }[] = [];
	for (const i of body) {
		if (i.column !== 'asset') continue;
		const line = assetLines.find((l) => l.page === i.page && Math.abs(l.y - i.y) < LINE);
		if (line) line.text = `${line.text} ${i.text}`;
		else assetLines.push({ page: i.page, y: i.y, text: i.text });
	}
	// The check: value cells, counted from the Value column alone — a range wrapped onto a second
	// line (`$50,001 -`, `$100,000`; `Spouse/DC Over`, `$1,000,000`) is one cell.
	let expected = 0;
	let open = false;
	for (const i of body) {
		if (i.column !== 'value') continue;
		if (!open) expected++;
		open = !open && /(?:-|Over)$/.test(i.text);
	}

	// Anchor rows on the Asset column.
	const right = (l: { page: number; y: number }) =>
		body.some((i) => i.column !== 'asset' && i.column !== 'tx' && i.page === l.page && Math.abs(i.y - l.y) < LINE);
	const drafts: Draft[] = [];
	let current: Draft | undefined;
	let previous: { page: number; y: number } | undefined;
	for (const l of assetLines) {
		const label = LABEL.exec(l.text);
		if (label) {
			current?.lines.push({
				label: label[1] as keyof typeof SUBS,
				text: label[2],
				page: l.page,
				y: l.y
			});
			previous = l;
			continue;
		}
		const last = current?.lines.at(-1);
		const samePage = previous?.page === l.page;
		const gap = samePage && previous ? l.y - previous.y : Infinity;
		let starts: boolean;
		if (!current || !last) starts = true;
		// After a sub-line: a row's first line carries its value or income beside it; a wrapped
		// comment carries nothing, however far down — or onto the next page — it runs.
		else if (last.label) starts = right(l) || (samePage && gap > ROW_GAP);
		// A line that is only a code finishes the name above it (`…Fixed Fund[MF]`, then `[MF]`):
		// a name never starts with its code.
		else if (CODE_ONLY.test(l.text)) starts = false;
		// After a closed name, the next row's first line has its value beside it; a line with
		// nothing beside it, a line's height down, is the rest of a name a filer's own code closed early.
		else if (CODE_AT_END.test(last.text)) starts = right(l) || gap > WRAP;
		// A name that never closed: a row gap down is a new row; over a page break it is the same row, cut.
		else starts = samePage && gap > ROW_GAP;

		if (starts) {
			current = { page: l.page, y: l.y, lines: [], cells: emptyCells() };
			drafts.push(current);
			current.lines.push({ text: l.text, page: l.page, y: l.y });
		} else {
			// A continuation of the name, or of the sub-line above it.
			current!.lines.push({
				label: last!.label,
				text: l.text,
				page: l.page,
				y: l.y
			});
		}
		previous = l;
	}

	// Every other string belongs to the last row that starts at or above it.
	let at = 0;
	for (const i of body) {
		if (i.column === 'asset') continue;
		while (
			at + 1 < drafts.length &&
			(drafts[at + 1].page < i.page || (drafts[at + 1].page === i.page && drafts[at + 1].y <= i.y + LINE))
		) {
			at++;
		}
		const d = drafts[at];
		if (!d || d.page > i.page || (d.page === i.page && d.y > i.y + LINE)) continue;
		d.cells[i.column].push(i.text);
	}

	return { assets: drafts.map(toAsset), expected, state: 'table' };
}

const join = (parts: readonly string[]) => parts.join(' ').replace(/\s+/g, ' ').trim();

function toAsset(d: Draft): HoldingAsset {
	const unread: Unread<AssetField>[] = [];
	const name = join(d.lines.filter((l) => !l.label).map((l) => l.text));
	const arrow = name.lastIndexOf('⇒');
	const asset = arrow >= 0 ? name.slice(arrow + 1).trim() : name;
	const subholding = arrow >= 0 ? name.slice(0, arrow).trim() : '';

	const value = join(d.cells.value);
	const row: HoldingAsset = { page: d.page, asset, value };
	if (subholding) row.subholding = subholding;

	// A filer who typed a code into the name leaves two (`Cash [IH] [IH]`); the generator's is the last.
	const code = CODE_AT_END.exec(asset)?.[1];
	if (!asset || !code) unread.push({ field: 'asset', text: name });
	if (code) row.assetType = code;
	const ticker = tickerOf(asset);
	if (ticker) row.ticker = ticker;

	const owner = join(d.cells.owner);
	if (isOwnerCode(owner)) row.owner = owner;
	else if (owner) unread.push({ field: 'owner', text: owner });

	const band = valueBandOf(value);
	if (band !== undefined) row.valueBand = band;
	if (!isValue(value)) unread.push({ field: 'value', text: value });

	const types = join(d.cells.types);
	if (types) {
		row.incomeTypes = types
			.split(/,\s*/)
			.map((t) => t.trim())
			.filter(Boolean);
	}
	const income = join(d.cells.income);
	if (income) row.income = income;

	for (const key of Object.keys(SUBS) as (keyof typeof SUBS)[]) {
		const text = join(d.lines.filter((l) => l.label === key).map((l) => l.text));
		if (text) row[SUBS[key]] = text;
	}

	if (unread.length) row.unread = unread;
	return row;
}
