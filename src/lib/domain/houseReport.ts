/**
 * An electronic House PTR, read into rows — by position, from its text items.
 *
 * `sources/houseClerk.ts` turns a filing's PDF into `{ page, x, y, text }`
 * items with pdfjs; this turns those into the filer's header and one row per
 * transaction. It imports no PDF library, so its tests run on saved item
 * arrays of real filings (`fixtures/house/`).
 *
 * ## One template, read by position
 *
 * Every electronic PTR comes from one generator: a filer block (`Name:`,
 * `Status:`, `State/District:`), then a table with the columns ID, Owner,
 * Asset, Transaction Type, Date, Notification Date, Amount and Cap. Gains >
 * $200?, repeated at the top of each page it runs over, then each row's
 * sub-lines under its asset — `Filing Status`, `Subholding Of`,
 * `Description`, `Comments`, `Location`.
 *
 * Reading it as lines of text loses rows: a long asset name abuts the type
 * column, and "Procter & Gamble Company (PG) [ST] S" is one line to a layout
 * engine (574 of 657 rows found that way on a 50-filing sample, against 657
 * of 657 by position). So:
 *
 * - **Columns come from each page's header.** The header words' x positions
 *   move by a point or two from page to page, and by sixteen on filings that
 *   print a wider ID, so they are measured on every page rather than fixed.
 *   A string belongs to the column it starts in.
 * - **A row is anchored on its first line**: the line that carries a
 *   transaction type in the type column or a date in the date column. Every
 *   string from that line down to the next anchor belongs to that row, by
 *   column — wrapped asset names, a range wrapped onto two lines, sub-lines.
 * - **Sub-lines own their continuations.** Once a labelled sub-line starts in
 *   the asset column, unlabelled lines under it continue it, so a wrapped
 *   comment never leaks into the asset name.
 * - **A page break is stitched.** Strings at the top of a page above its
 *   first anchor are the end of the previous page's last row — its ticker,
 *   the second half of its range, its `Filing Status` — and are joined to it.
 * - **The table ends** at the first string left of the Owner column that is
 *   not a transaction ID: the asset-type footnote, or the next section's
 *   heading.
 *
 * The small-capital labels come out with their lower-case letters missing
 * (`F S: New` for "Filing Status: New"), so labels are matched on their
 * capitals and the colon.
 *
 * ## The self-check
 *
 * Every row has exactly one `Filing Status` sub-line, so the number of those
 * lines is how many rows the filing should yield. `expected` is that count,
 * `read` is the rows anchored, and a filing where they differ is partly read
 * and must be stored and shown as such — never as complete.
 *
 * ## Nothing is dropped
 *
 * A row that anchors but cannot fill a field keeps everything it did read
 * and lists the field in `unread` with the raw text of its cell, so the
 * screen can draw a dash and link the filing. Amounts are kept as filed;
 * `band` is set only when the text is one of the form's eleven ranges. Filer
 * errors — a notification dated before the trade — are kept, not corrected.
 */

import { assetTypeOf, bandOf, isElectronicPtr, isOwnerCode, kindOf, tickerOf } from './congress';
import type { OwnerCode, TradeKind } from './congress';

/**
 * One string of a PDF's text layer: the 1-based page, and x and y in points
 * from the page's left and top edges (y grows down the page).
 */
export interface TextItem {
	page: number;
	x: number;
	y: number;
	text: string;
}

export type FilerStatus = 'member' | 'former-member';

export interface HouseFiler {
	/** As filed, honorific included — `Hon. Rob Bresnahan`. */
	name?: string;
	status?: FilerStatus;
	/** As filed — `PA08`, `AK00`. */
	seat?: string;
	state?: string;
	/** Absent for an at-large seat (`00`). */
	district?: number;
	unread?: Unread<'name' | 'status' | 'seat'>[];
}

export type FilingStatus = 'new' | 'amended' | 'deleted';

export type RowField = 'asset' | 'type' | 'date' | 'notified' | 'amount' | 'owner' | 'status';

/** A field a row could not fill, with the raw text of its cell ('' when it was empty). */
export interface Unread<F extends string = RowField> {
	field: F;
	text: string;
}

export interface HouseRow {
	/** The page the row starts on. */
	page: number;
	/**
	 * The transaction ID, printed only on `Amended` and `Deleted` rows — an
	 * original row never prints its own, so this cannot join an amendment to
	 * what it amends.
	 */
	id?: string;
	/** The owner code as filed; absent when the column is blank ("Not stated"). */
	owner?: OwnerCode;
	/** The asset cell as filed, its lines joined — `Adobe Inc. - Common Stock (ADBE) [ST]`. */
	asset: string;
	/** `ST`, `GS`, `OP`, … from the brackets, when there are any. */
	assetType?: string;
	/** The filer's own ticker in parentheses, when there is one. */
	ticker?: string;
	/** The type cell as filed — `P`, `S`, `S (partial)`, `E`. */
	type: string;
	kind?: TradeKind;
	/** `YYYY-MM-DD`. */
	traded?: string;
	notified?: string;
	/** The amount cell as filed, always. */
	amount: string;
	/** 0–10, the form's range, only when `amount` is one of them. */
	band?: number;
	status?: FilingStatus;
	subholding?: string;
	description?: string;
	comments?: string;
	location?: string;
	unread?: Unread[];
}

export type HousePtr =
	| {
			docId: string;
			paper: false;
			pages: number;
			filer: HouseFiler;
			rows: HouseRow[];
			/** `Filing Status` lines: how many rows the filing holds. */
			expected: number;
			/** Rows read. Equal to `expected`, or the filing is partly read. */
			read: number;
	  }
	| {
			docId: string;
			/** A scan: listed with its link, never transcribed. */
			paper: true;
	  };

/**
 * A PTR's rows, or `{ paper: true }` for a filing whose `DocID` says it is a
 * scan — the items are not even looked at then.
 */
export function readHousePtr(docId: string, items: readonly TextItem[]): HousePtr {
	if (!isElectronicPtr(docId)) return { docId, paper: true };
	const { rows, expected } = readRows(items);
	return {
		docId,
		paper: false,
		pages: items.reduce((n, i) => Math.max(n, i.page), 0),
		filer: readFiler(items),
		rows,
		expected,
		read: rows.length
	};
}

/* ---- The filer block ----------------------------------------------------- */

/** The strings on a label's line, right of it. */
function valueOf(items: readonly TextItem[], label: string): string | undefined {
	const at = items.find((i) => i.text === label);
	if (!at) return undefined;
	return items
		.filter((i) => i.page === at.page && Math.abs(i.y - at.y) < 1.5 && i.x > at.x + 1)
		.sort((a, b) => a.x - b.x)
		.map((i) => i.text)
		.join(' ');
}

export function readFiler(items: readonly TextItem[]): HouseFiler {
	const filer: HouseFiler = {};
	const unread: Unread<'name' | 'status' | 'seat'>[] = [];

	const name = valueOf(items, 'Name:');
	if (name) filer.name = name;
	else unread.push({ field: 'name', text: name ?? '' });

	const status = valueOf(items, 'Status:');
	if (status === 'Member') filer.status = 'member';
	else if (status === 'Former Member') filer.status = 'former-member';
	else unread.push({ field: 'status', text: status ?? '' });

	const seat = valueOf(items, 'State/District:');
	const m = seat ? /^([A-Z]{2})(\d{2})$/.exec(seat) : null;
	if (seat && m) {
		filer.seat = seat;
		filer.state = m[1];
		const district = Number(m[2]);
		if (district > 0) filer.district = district;
	} else {
		unread.push({ field: 'seat', text: seat ?? '' });
	}

	if (unread.length) filer.unread = unread;
	return filer;
}

/* ---- The table ---------------------------------------------------------- */

type Column = 'id' | 'owner' | 'asset' | 'type' | 'date' | 'notified' | 'amount' | 'gains';

/** Header word → the column it heads. `Date` is the first of the two on the line. */
const HEADS: [string, Column][] = [
	['ID', 'id'],
	['Owner', 'owner'],
	['Asset', 'asset'],
	['Transaction', 'type'],
	['Date', 'date'],
	['Notification', 'notified'],
	['Amount', 'amount'],
	['Cap.', 'gains']
];
/** Every word the header's lines print, so the body starts below the lowest. */
const HEADER_WORDS = new Set([...HEADS.map(([w]) => w), 'Type', 'Gains >', '$200?']);

/** A string starts in a column if it starts no more than this left of the header word. */
const SLACK = 3;
/** Strings within this many points of an anchor's line are on it. */
const LINE = 1.5;

interface PageTable {
	columns: { column: Column; x: number }[];
	top: number;
	bottom: number;
}

/** The table's header on one page, and the span of its body, or `undefined` if the page has none. */
function tableOn(page: readonly TextItem[]): PageTable | undefined {
	const owner = page.find(
		(o) =>
			o.text === 'Owner' &&
			page.some((a) => a.text === 'Asset' && Math.abs(a.y - o.y) < 0.5) &&
			page.some((a) => a.text === 'Amount' && Math.abs(a.y - o.y) < 0.5)
	);
	if (!owner) return undefined;
	const line = page.filter((i) => Math.abs(i.y - owner.y) < 0.5);
	const columns: { column: Column; x: number }[] = [];
	for (const [word, column] of HEADS) {
		const head = line.filter((i) => i.text === word).sort((a, b) => a.x - b.x)[0];
		if (head) columns.push({ column, x: head.x });
	}
	columns.sort((a, b) => a.x - b.x);
	const top = Math.max(
		...page.filter((i) => HEADER_WORDS.has(i.text) && i.y >= owner.y - 0.5 && i.y < owner.y + 30).map((i) => i.y)
	);
	const ownerX = owner.x;
	// The first string left of the Owner column that is not a transaction ID ends the table.
	const end = page
		.filter((i) => i.y > top + LINE && i.x < ownerX - SLACK && !/^\d+$/.test(i.text))
		.reduce((y, i) => Math.min(y, i.y), Infinity);
	return { columns, top, bottom: end };
}

function columnOf(table: PageTable, x: number): Column {
	let found: Column = table.columns[0].column;
	for (const c of table.columns) if (x >= c.x - SLACK) found = c.column;
	return found;
}

const US_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/** `01/13/2025` → `2025-01-13`, or `undefined` for anything that is not a real date. */
export function usDate(text: string): string | undefined {
	const m = US_DATE.exec(text.trim());
	if (!m) return undefined;
	const [, mm, dd, yyyy] = m;
	const d = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
	if (d.getUTCMonth() !== Number(mm) - 1 || d.getUTCDate() !== Number(dd)) return undefined;
	return `${yyyy}-${mm}-${dd}`;
}

/** The labelled sub-lines, by the capitals the small-caps leave behind. */
const LABELS: Record<string, 'status' | 'subholding' | 'description' | 'comments' | 'location'> = {
	'F S': 'status',
	'S O': 'subholding',
	D: 'description',
	C: 'comments',
	L: 'location'
};
const LABEL = /^(F S|S O|D|C|L):\s?(.*)$/;

const STATUSES: Record<string, FilingStatus> = { New: 'new', Amended: 'amended', Deleted: 'deleted' };

interface Draft {
	page: number;
	cells: Record<Column, string[]>;
	/** Asset-column lines, in order, each with the sub-line it belongs to (or none). */
	lines: { label?: keyof typeof LABELS; text: string }[];
}

const emptyCells = (): Record<Column, string[]> => ({
	id: [],
	owner: [],
	asset: [],
	type: [],
	date: [],
	notified: [],
	amount: [],
	gains: []
});

/** Whether a string on a body line marks the first line of a row. */
function anchors(column: Column, text: string): boolean {
	return (column === 'type' && kindOf(text) !== undefined) || (column === 'date' && US_DATE.test(text));
}

/** Every row of the table, and how many `Filing Status` lines it printed. */
export function readRows(items: readonly TextItem[]): { rows: HouseRow[]; expected: number } {
	const pages = new Map<number, TextItem[]>();
	for (const i of items) {
		const list = pages.get(i.page);
		if (list) list.push(i);
		else pages.set(i.page, [i]);
	}

	const drafts: Draft[] = [];
	let expected = 0;
	for (const [page, list] of [...pages].sort((a, b) => a[0] - b[0])) {
		const table = tableOn(list);
		if (!table) continue;
		const body = list
			.filter((i) => i.y > table.top + LINE && i.y < table.bottom - 0.5)
			.map((i) => ({ ...i, column: columnOf(table, i.x) }))
			.sort((a, b) => a.y - b.y || a.x - b.x);

		// Anchor lines on this page, top to bottom.
		const starts: number[] = [];
		for (const i of body) {
			if (anchors(i.column, i.text) && !starts.some((y) => Math.abs(y - i.y) < LINE)) starts.push(i.y);
		}
		starts.sort((a, b) => a - b);

		let current: Draft | undefined = drafts.at(-1);
		let next = 0;
		for (const i of body) {
			while (next < starts.length && i.y >= starts[next] - LINE) {
				current = { page, cells: emptyCells(), lines: [] };
				drafts.push(current);
				next++;
			}
			const label = i.column === 'asset' ? LABEL.exec(i.text) : null;
			if (label?.[1] === 'F S') expected++;
			// Strings before the filing's first anchor belong to no row; the self-check counts any row they hold.
			if (!current) continue;
			if (i.column !== 'asset') {
				current.cells[i.column].push(i.text);
			} else if (label) {
				current.lines.push({ label: label[1] as keyof typeof LABELS, text: label[2] });
			} else {
				// A continuation belongs to the sub-line above it, once one has started.
				const last = current.lines.at(-1);
				current.lines.push({ label: last?.label, text: i.text });
			}
		}
	}
	return { rows: drafts.map(toRow), expected };
}

const join = (parts: readonly string[]) => parts.join(' ').replace(/\s+/g, ' ').trim();

function toRow(d: Draft): HouseRow {
	const unread: Unread[] = [];
	let asset = join(d.lines.filter((l) => !l.label).map((l) => l.text));
	// Where an asset name runs into the type column the text layer can carry
	// both as one string — `NiSource Inc Common Stock (NI) [ST] S (partial)`.
	// The type is split back off only where it follows the asset-type code.
	if (!d.cells.type.length) {
		const merged = /^(.*\[[A-Z]{2}\]) (P|S|E|S \(partial\))$/.exec(asset);
		if (merged) {
			asset = merged[1];
			d.cells.type.push(merged[2]);
		}
	}
	const subs: Partial<Record<(typeof LABELS)[string], string>> = {};
	for (const key of Object.keys(LABELS) as (keyof typeof LABELS)[]) {
		const text = join(d.lines.filter((l) => l.label === key).map((l) => l.text));
		if (text) subs[LABELS[key]] = text;
	}

	const type = join(d.cells.type);
	const amount = join(d.cells.amount);
	const row: HouseRow = { page: d.page, asset, type, amount };

	const id = join(d.cells.id);
	if (id) row.id = id;

	const owner = join(d.cells.owner);
	if (isOwnerCode(owner)) row.owner = owner;
	else if (owner) unread.push({ field: 'owner', text: owner });

	if (asset) {
		const assetType = assetTypeOf(asset);
		const ticker = tickerOf(asset);
		if (assetType) row.assetType = assetType;
		if (ticker) row.ticker = ticker;
	} else {
		unread.push({ field: 'asset', text: '' });
	}

	const kind = kindOf(type);
	if (kind) row.kind = kind;
	else unread.push({ field: 'type', text: type });

	const tradedText = join(d.cells.date);
	const traded = usDate(tradedText);
	if (traded) row.traded = traded;
	else unread.push({ field: 'date', text: tradedText });

	const notifiedText = join(d.cells.notified);
	const notified = usDate(notifiedText);
	if (notified) row.notified = notified;
	else if (notifiedText) unread.push({ field: 'notified', text: notifiedText });

	if (amount) {
		const band = bandOf(amount);
		if (band !== undefined) row.band = band;
	} else {
		unread.push({ field: 'amount', text: '' });
	}

	if (subs.status) {
		const status = Object.hasOwn(STATUSES, subs.status) ? STATUSES[subs.status] : undefined;
		if (status) row.status = status;
		else unread.push({ field: 'status', text: subs.status });
	} else {
		unread.push({ field: 'status', text: '' });
	}
	if (subs.subholding) row.subholding = subs.subholding;
	if (subs.description) row.description = subs.description;
	if (subs.comments) row.comments = subs.comments;
	if (subs.location) row.location = subs.location;

	if (unread.length) row.unread = unread;
	return row;
}
