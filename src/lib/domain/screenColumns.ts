/**
 * The screener's per-company columns, as one table, and the document that
 * keeps it across a restart.
 *
 * The column warmer (`server/screen.ts`) reads P/E, yield, beta, RSI, IV
 * rank, consensus, analyst count and 5-day relative strength for every
 * listing over `COLUMN_FLOOR`, a name every two seconds — about an hour for a
 * full pass. Memory is the working copy, and until this module it was the
 * only copy: every release, VM reboot or crash put the screener back to an
 * hour of em dashes. So after each pass the table is written to the
 * market-data store (`server/history/`) as packed documents, and a starting
 * warmer loads it before its first pass (owner's decision, 5 November 2026).
 * The database is a backup and nothing else: no reader reads it, the warmer
 * reads it once at start, and every figure it holds is re-read by the next
 * pass anyway.
 *
 * Everything here is pure — the row's string, the split, the age limit — so
 * each rule is a rule with a test.
 *
 * ## The document
 *
 * ```
 * screenColumns/latest        { v, savedAt, floor, eligible, part: 0, parts, rows }
 * screenColumns/latest-1 …    the same, part 1 …, only when one would not fit
 * ```
 *
 * Rows are positional strings for the reason `packSnapshot` gives in
 * `domain/social.ts` — repeated keys are most of a document's size — with
 * `|` between fields, because a consensus has a space in it ("Strong Buy"):
 *
 * ```
 * AAPL|1762354800|1762340400|35.2104|0.41|1.11903|58.3127|Buy|41|-0.00812
 * symbol|at|fundamentalsAt|peTTM|dividendYield|beta|rsi14|consensus|analystCount|relative5d
 * ```
 *
 * Until November 2026 a row had eleven fields, an IV rank eighth, between
 * `rsi14` and `consensus`. Implied vol left the product when Cboe went behind
 * Cloudflare, and the column with it; `unpackRow` still reads an eleven-field
 * row and drops its eighth field, so the first load after that release is
 * warm. Every row is rewritten within `MAX_AGE_MS`, so that branch can go a
 * week after it ships.
 *
 * An empty field is a value the read did not have — absent, never zero. Times
 * are whole epoch seconds. Figures keep six significant digits, which is more
 * than any column draws (P/E to one decimal, RSI to none) and a
 * third shorter than a double's seventeen.
 *
 * Measured on the pass of 5 November 2026 — every listing over $2B — the
 * table is 154,566 bytes for 2,013 rows, 77 a row — about 15% of the
 * ceiling. One document holds it many times over; `PART_BYTES`
 * splits it only if a much larger floor ever pushes it toward Firestore's
 * 1 MiB ceiling, and a reader takes only the parts written by the same save
 * as `latest`, so a save that died between parts cannot be read as a mix of
 * two passes.
 *
 * ## Each row keeps its own time
 *
 * A pass that fails to read a name keeps that name's last row, so one table
 * holds rows read minutes apart and rows read days apart. `at` is when a row
 * was last read, and on load a row older than `MAX_AGE_MS` — seven days — is
 * dropped: past that it describes a different market, and a dash is the
 * honest answer until the pass reads it again.
 *
 * `fundamentalsAt` is when its fundamentals — P/E, yield, consensus, analyst
 * count — were last read in full. They are Nasdaq's six-hour figures, and the
 * warmer re-reads them only once they are that old (`FUNDAMENTALS_MS`), so a
 * pass after the first costs a name two Nasdaq requests (its daily bars and
 * the asset-class read beneath them) rather than eight. That reuse is the
 * warmer's, not a cache's: the shared cache holds 2,000 entries and the
 * warmer alone needs five a name, so it never held them from one pass to the next. Kept in the backup, it makes
 * the pass after a restart as cheap as the one before it.
 */

/** One listing's columns, as the warmer holds them. */
export interface ColumnRow {
	/** As the roster spells it, `BRK/B`. */
	symbol: string;
	/** When this row was last read, epoch ms. */
	at: number;
	/** When its fundamentals were last read in full; absent when they never were. */
	fundamentalsAt?: number;
	peTTM?: number;
	/** Already in percent. */
	dividendYield?: number;
	beta?: number;
	rsi14?: number;
	consensus?: string;
	analystCount?: number;
	relative5d?: number;
}

/** The warmer's whole table, as one save wrote it. */
export interface ColumnTable {
	/** When the save was made, epoch ms. */
	savedAt: number;
	/** The market-cap floor the pass that wrote it read above. */
	floor: number;
	/** How many listings were over it. */
	eligible: number;
	rows: ColumnRow[];
}

/** One stored document. */
export interface PackedColumns {
	v: 1;
	savedAt: number;
	floor: number;
	eligible: number;
	/** Which of `parts` documents this is; 0 is `latest`. */
	part: number;
	parts: number;
	rows: string[];
}

/** A row older than this is dropped on load. */
export const MAX_AGE_MS = 7 * 86_400_000;

/** Fundamentals are re-read once they are this old: Nasdaq's own six hours. */
export const FUNDAMENTALS_MS = 6 * 60 * 60_000;

/**
 * The most row bytes one document carries before the table is split. A
 * quarter under Firestore's 1 MiB, which also counts field names and
 * per-document overhead.
 */
export const PART_BYTES = 768 * 1024;

const SEP = '|';
const VERSION = 1;

/** The id of part `n` of the table. */
export function partId(n: number): string {
	return n === 0 ? 'latest' : `latest-${n}`;
}

const seconds = (ms: number) => Math.round(ms / 1000);
const figure = (x: number | undefined) =>
	x === undefined || !Number.isFinite(x) ? '' : String(Number(x.toPrecision(6)));

/** One row as its string. */
export function packRow(row: ColumnRow): string {
	return [
		row.symbol,
		String(seconds(row.at)),
		row.fundamentalsAt === undefined ? '' : String(seconds(row.fundamentalsAt)),
		figure(row.peTTM),
		figure(row.dividendYield),
		figure(row.beta),
		figure(row.rsi14),
		(row.consensus ?? '').replaceAll(SEP, ' ').trim(),
		figure(row.analystCount),
		figure(row.relative5d)
	].join(SEP);
}

/** A row from its string, or `null` when it is not one. */
export function unpackRow(raw: unknown): ColumnRow | null {
	if (typeof raw !== 'string') return null;
	const f = raw.split(SEP);
	// Eleven fields is a row saved before the IV rank was removed: its eighth
	// field is that rank, and it is dropped. Any other count is not a row.
	if (f.length === 11) f.splice(7, 1);
	if (f.length !== 10) return null;
	const [symbol, at, fundamentalsAt, pe, dy, beta, rsi14, consensus, analysts, rel] = f;
	const time = (s: string) => (/^\d+$/.test(s) ? Number(s) * 1000 : undefined);
	// Empty is absent. A field that does not parse is absent too — never zero.
	const num = (s: string) => {
		if (s === '') return undefined;
		const n = Number(s);
		return Number.isFinite(n) ? n : undefined;
	};
	const when = time(at);
	if (!symbol || when === undefined) return null;

	const row: ColumnRow = { symbol, at: when };
	const set = <K extends keyof ColumnRow>(k: K, v: ColumnRow[K] | undefined) => {
		if (v !== undefined) row[k] = v;
	};
	set('fundamentalsAt', time(fundamentalsAt));
	set('peTTM', num(pe));
	set('dividendYield', num(dy));
	set('beta', num(beta));
	set('rsi14', num(rsi14));
	set('consensus', consensus || undefined);
	set('analystCount', num(analysts));
	set('relative5d', num(rel));
	return row;
}

/**
 * The table as documents: one, unless its rows pass `partBytes`, in which case
 * as few as hold them, each under it. Rows keep their order, which is the
 * pass's — largest listing first.
 */
export function packColumns(table: ColumnTable, partBytes = PART_BYTES): PackedColumns[] {
	const chunks: string[][] = [[]];
	let bytes = 0;
	for (const row of table.rows) {
		const s = packRow(row);
		// The string's bytes, its quotes and its comma, as JSON stores it.
		const size = utf8Length(s) + 3;
		if (bytes + size > partBytes && chunks[chunks.length - 1].length) {
			chunks.push([]);
			bytes = 0;
		}
		chunks[chunks.length - 1].push(s);
		bytes += size;
	}
	return chunks.map((rows, part) => ({
		v: VERSION,
		savedAt: table.savedAt,
		floor: table.floor,
		eligible: table.eligible,
		part,
		parts: chunks.length,
		rows
	}));
}

/**
 * The table from its documents, as of `now`, or `null` when there is none to
 * use: no `latest`, a shape this version does not read, or no row young
 * enough. Parts saved by a different save than `latest` are left out — a
 * save that died part-way leaves the old table's tail, and a row from it is a
 * row of another pass under this pass's date. Rows older than `MAX_AGE_MS`
 * are dropped, and so are rows that do not parse.
 */
export function unpackColumns(docs: readonly unknown[], now: number): ColumnTable | null {
	const parts = docs.filter(isPacked);
	const head = parts.find((p) => p.part === 0);
	if (!head) return null;

	const seen = new Set<string>();
	const rows: ColumnRow[] = [];
	for (const p of parts
		.filter((p) => p.savedAt === head.savedAt && p.part < head.parts)
		.sort((a, b) => a.part - b.part)) {
		for (const raw of p.rows) {
			const row = unpackRow(raw);
			if (!row || now - row.at > MAX_AGE_MS || seen.has(row.symbol)) continue;
			seen.add(row.symbol);
			rows.push(row);
		}
	}
	if (!rows.length) return null;
	return { savedAt: head.savedAt, floor: head.floor, eligible: head.eligible, rows };
}

/** The table's stored size in bytes, as JSON: what the measurement reports. */
export function packedBytes(docs: readonly PackedColumns[]): number {
	return docs.reduce((n, d) => n + utf8Length(JSON.stringify(d)), 0);
}

/** Whether a name's fundamentals are recent enough to keep rather than re-read. */
export function fundamentalsFresh(row: ColumnRow | undefined, now: number): boolean {
	return row?.fundamentalsAt !== undefined && now - row.fundamentalsAt < FUNDAMENTALS_MS;
}

function isPacked(d: unknown): d is PackedColumns {
	if (!d || typeof d !== 'object') return false;
	const p = d as Record<string, unknown>;
	return (
		p.v === VERSION &&
		Number.isInteger(p.part) &&
		Number.isInteger(p.parts) &&
		typeof p.savedAt === 'number' &&
		typeof p.floor === 'number' &&
		typeof p.eligible === 'number' &&
		Array.isArray(p.rows)
	);
}

function utf8Length(s: string): number {
	return new TextEncoder().encode(s).length;
}
