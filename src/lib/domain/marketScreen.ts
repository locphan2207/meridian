import type {
	ApiScreen,
	ApiScreenFilter,
	ApiScreenRow,
	ScreenColumn,
	ScreenOp
} from '$lib/data/api';

/**
 * The screener's search: every common-stock listing, filtered, sorted and
 * paged on the server.
 *
 * ## Why on the server
 *
 * The screener used to fetch the 250 largest listings and filter them in the
 * browser. The 250th was about $70B, so "over $20B" matched every row and a
 * mid-cap could never be found: it was a filter over a prefetched list, not a
 * search. The market is ~5,300 common-stock listings, held in the server's
 * memory with every price (`server/prices.ts`) — so the search runs where the
 * rows are, and the browser asks for one page and a count. A three-filter
 * search over all of them is well under a millisecond.
 *
 * ## The query, as the URL spells it
 *
 *     f=cap:gt:10000000000&f=sector:is:Technology&sort=pct&dir=desc&page=2
 *
 * A filter is `column:op:value`, split on the first two colons only. Numbers
 * are plain numbers in the column's own unit — whole dollars for `cap`,
 * percent for `pct`, `dy` and `rel5d` — because the URL is the
 * canonical form; `parseAmount` is what turns a reader's "10B" into one.
 * Categories take `is`/`not` with `|` between alternatives; text takes `has`
 * (contains) and `is`. Every filter must hold (AND).
 *
 * **Reject, don't default.** An unknown column, an operator its kind does not
 * take, a number that does not parse, an unknown `sort`, `dir` or a `page`
 * that is not a whole number from 1 is an error, which the route answers 404.
 * A page past the last is not an error: a filter can shrink the result under a
 * reader holding page 9, and the answer to that is an empty page and the count.
 * Absent `sort` is market cap, largest first — absence, not a malformed value.
 *
 * One old spelling is still read: the Today column was `verdict`, valued
 * `BULLISH`, `BEARISH` and `NEUTRAL`, until #417 took Signal Read's words off
 * it. A bookmarked `f=verdict:is:BULLISH` or `sort=verdict` parses as
 * `today:is:UP` and `sort=today` (`LEGACY_TODAY`), and the screener page
 * rewrites its address to the new spelling; any other `verdict` value is
 * still malformed, never a guess.
 *
 * ## Absent means absent
 *
 * A name with no value in a filter's column fails that filter — it could not
 * be checked — and is counted in the filter's `unchecked`, so "RSI < 30: 12
 * match, 4,402 not checked" is what the reader is told, never a silent
 * "12 match". The per-company columns exist only for listings over $2B
 * (`server/screen.ts`), so on those columns `unchecked` is most of the market,
 * and saying so is the point. Sorting puts absent values last in either
 * direction, and `sortedOver` says how many of the matches the order is over.
 */

/** Rows a page; the owner's choice (5 November 2026). */
export const PAGE_SIZE = 50;
/** More filters than this is not a screen anyone is building by hand. */
export const MAX_FILTERS = 12;

export type ColumnKind = 'number' | 'set' | 'text';

export interface ColumnSpec {
	kind: ColumnKind;
	/** As the table head and the filter pill write it. */
	label: string;
	read: (row: ApiScreenRow) => number | string | undefined;
	/** Per-company: read by the column warmer for listings over the floor only. */
	warmed?: boolean;
	/** A closed set: a value outside it is malformed, not merely unmatched. */
	values?: readonly string[];
	/** How a number is written on a pill: a unit suffix, or a currency. */
	unit?: '%' | '$';
}

/**
 * The sector column is Nasdaq's own coarse scheme (Technology, Finance,
 * Consumer Discretionary …), not GICS: the map's sectors are State Street's
 * GICS, and the two disagree on names (TSLA is Nasdaq's "Industrials" and the
 * map's Consumer Discretionary). Nothing maps one onto the other (owner,
 * #404), so the column says whose it is. The URL token stays `sector`.
 */
export const SECTOR_LABEL = 'Nasdaq sector';
export const SECTOR_NOTE = "Nasdaq's sector scheme, not GICS. The map's sectors are GICS, from State Street.";

export const COLUMNS: Readonly<Record<ScreenColumn, ColumnSpec>> = {
	sym: { kind: 'text', label: 'Symbol', read: (r) => r.symbol },
	name: { kind: 'text', label: 'Name', read: (r) => r.name },
	sector: { kind: 'set', label: SECTOR_LABEL, read: (r) => r.sector },
	industry: { kind: 'set', label: 'Industry', read: (r) => r.industry },
	exchange: {
		kind: 'set',
		label: 'Exchange',
		read: (r) => r.exchange,
		values: ['NYSE', 'Nasdaq', 'NYSE American']
	},
	country: { kind: 'set', label: 'Country', read: (r) => r.country },
	px: { kind: 'number', label: 'Last', read: (r) => r.px, unit: '$' },
	pct: { kind: 'number', label: 'Chg %', read: (r) => r.pct, unit: '%' },
	cap: { kind: 'number', label: 'Market cap', read: (r) => r.marketCap, unit: '$' },
	pe: { kind: 'number', label: 'P/E', read: (r) => r.peTTM, warmed: true },
	dy: { kind: 'number', label: 'Yield', read: (r) => r.dividendYield, warmed: true, unit: '%' },
	beta: { kind: 'number', label: 'Beta', read: (r) => r.beta, warmed: true },
	rsi: { kind: 'number', label: 'RSI', read: (r) => r.rsi14, warmed: true },
	rel5d: { kind: 'number', label: '5D vs SPY', read: (r) => r.relative5d, warmed: true, unit: '%' },
	cons: { kind: 'set', label: 'Consensus', read: (r) => r.consensus, warmed: true },
	today: {
		kind: 'set',
		label: 'Today',
		read: (r) => r.today,
		values: ['UP', 'DOWN', 'MIXED']
	}
};

/**
 * What the Today column measures, for its head's title. It is not Signal
 * Read, and does not use its words: Signal Read is eleven checks over a year
 * of bars and five reads, too many to run over every listing (#417).
 */
export const TODAY_NOTE =
	"Today's move, Up or Down at 0.5% or more where RSI and the analysts' consensus don't argue against it; anything else is Mixed.";

/**
 * The Today column's spelling before #417, read so a bookmarked screen opens
 * the same screen: the column, and its three values onto the new three.
 */
export const LEGACY_TODAY = {
	column: 'verdict',
	values: { bullish: 'UP', bearish: 'DOWN', neutral: 'MIXED' } as Readonly<Record<string, string>>
} as const;

/** Whether a URL spells the Today column the old way, so its address should be rewritten. */
export function usesLegacySpelling(params: URLSearchParams): boolean {
	const old = LEGACY_TODAY.column;
	return params.get('sort') === old || params.getAll('f').some((f) => f.startsWith(`${old}:`));
}

export const OPS: Readonly<Record<ColumnKind, readonly ScreenOp[]>> = {
	number: ['gt', 'gte', 'lt', 'lte'],
	set: ['is', 'not'],
	text: ['has', 'is']
};

export const OP_LABELS: Readonly<Record<ScreenOp, string>> = {
	gt: '>',
	gte: '≥',
	lt: '<',
	lte: '≤',
	is: 'is',
	not: 'is not',
	has: 'contains'
};

export const SORT_DIRS = ['asc', 'desc'] as const;

export interface ScreenQuery {
	filters: ApiScreenFilter[];
	sort: ScreenColumn;
	dir: 'asc' | 'desc';
	page: number;
}

export const DEFAULT_SORT: Pick<ScreenQuery, 'sort' | 'dir'> = { sort: 'cap', dir: 'desc' };

export function isColumn(v: string): v is ScreenColumn {
	return Object.hasOwn(COLUMNS, v);
}

/** First click on a head: largest first for numbers, A to Z for words. */
export function initialDir(column: ScreenColumn): 'asc' | 'desc' {
	return COLUMNS[column].kind === 'number' ? 'desc' : 'asc';
}

/**
 * Columns already drawn in the phone's four-column table (Symbol + Name, Last,
 * Chg %). Every other `ScreenColumn` is hidden below 768px — or never drawn as
 * a table column — and surfaces inline under the company name when a filter or
 * an explicit sort puts it in play (#458).
 */
export const MOBILE_VISIBLE_COLUMNS: ReadonlySet<ScreenColumn> = new Set([
	'sym',
	'name',
	'px',
	'pct'
]);

const MOBILE_METRIC_LABELS: Readonly<Partial<Record<ScreenColumn, string>>> = {
	cap: 'Mkt cap',
	sector: 'Sector'
};

/** Compact label for a metric surfaced in a mobile row's sub-line. */
export function mobileMetricLabel(column: ScreenColumn): string {
	return MOBILE_METRIC_LABELS[column] ?? COLUMNS[column].label;
}

/**
 * Hidden mobile columns currently in play from the active filters and sort,
 * deduplicated in filter order with any non-default hidden sort appended.
 *
 * The untouched default sort (`cap desc`) is omitted so an unfiltered mobile
 * list stays compact; reversing it (`cap asc`), sorting by another hidden
 * column, or adding any filter on a hidden column surfaces that metric (#458).
 */
export function mobileActiveColumns(
	query: Pick<ScreenQuery, 'filters' | 'sort' | 'dir'>
): ScreenColumn[] {
	const seen = new Set<ScreenColumn>();
	const out: ScreenColumn[] = [];

	const add = (col: ScreenColumn) => {
		if (MOBILE_VISIBLE_COLUMNS.has(col) || seen.has(col)) return;
		seen.add(col);
		out.push(col);
	};

	for (const f of query.filters) add(f.column);

	const explicitSort = query.sort !== DEFAULT_SORT.sort || query.dir !== DEFAULT_SORT.dir;
	if (explicitSort) add(query.sort);

	return out;
}

/* ---- Parsing ------------------------------------------------------------ */

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** One filter from `column:op:value`. */
export function parseFilter(raw: string): Parsed<ApiScreenFilter> {
	const first = raw.indexOf(':');
	const second = first < 0 ? -1 : raw.indexOf(':', first + 1);
	if (second < 0) return { ok: false, error: `Filter "${raw}" is not column:op:value` };

	const legacy = raw.slice(0, first) === LEGACY_TODAY.column;
	const column = legacy ? 'today' : raw.slice(0, first);
	const op = raw.slice(first + 1, second);

	if (!isColumn(column)) return { ok: false, error: `No column "${column}"` };
	const spec = COLUMNS[column];
	if (!(OPS[spec.kind] as readonly string[]).includes(op)) {
		return { ok: false, error: `${spec.label} does not take "${op}"` };
	}
	const written = raw.slice(second + 1).trim();
	// The old values onto the new. A value the old spelling never had — the new
	// `UP` included — is malformed in it, not translated.
	if (legacy) {
		const unknown = alternatives(written).find((v) => !Object.hasOwn(LEGACY_TODAY.values, v));
		if (unknown !== undefined) return { ok: false, error: `${COLUMNS.today.label} has no value "${unknown}"` };
	}
	const value = legacy
		? alternatives(written)
				.map((v) => LEGACY_TODAY.values[v])
				.join('|')
		: written;
	if (!value) return { ok: false, error: `Filter "${raw}" has no value` };

	if (spec.kind === 'number') {
		const n = Number(value);
		if (!Number.isFinite(n)) return { ok: false, error: `${spec.label} needs a number, not "${value}"` };
	}
	if (spec.values) {
		const known = new Set(spec.values.map((v) => v.toLowerCase()));
		const unknown = alternatives(value).find((v) => !known.has(v));
		if (unknown !== undefined) return { ok: false, error: `${spec.label} has no value "${unknown}"` };
	}

	return { ok: true, value: { column, op: op as ScreenOp, value } };
}

/**
 * The whole query from a URL's parameters. Every malformed piece is an error;
 * the route answers it 404, as every route here rejects rather than defaults.
 */
export function parseQuery(params: URLSearchParams): Parsed<ScreenQuery> {
	const known = new Set(['f', 'sort', 'dir', 'page']);
	for (const key of params.keys()) {
		if (!known.has(key)) return { ok: false, error: `Unknown parameter "${key}"` };
	}

	const raw = params.getAll('f');
	if (raw.length > MAX_FILTERS) return { ok: false, error: `At most ${MAX_FILTERS} filters` };
	const filters: ApiScreenFilter[] = [];
	for (const r of raw) {
		const f = parseFilter(r);
		if (!f.ok) return f;
		filters.push(f.value);
	}

	const sortWritten = params.get('sort');
	const sortRaw = sortWritten === LEGACY_TODAY.column ? 'today' : sortWritten;
	const dirRaw = params.get('dir');
	if (sortRaw !== null && !isColumn(sortRaw)) return { ok: false, error: `No column "${sortRaw}" to sort by` };
	if (dirRaw !== null && dirRaw !== 'asc' && dirRaw !== 'desc') {
		return { ok: false, error: `Direction "${dirRaw}" is not asc or desc` };
	}
	const sort = (sortRaw as ScreenColumn | null) ?? DEFAULT_SORT.sort;
	const dir = (dirRaw as 'asc' | 'desc' | null) ?? (sortRaw === null ? DEFAULT_SORT.dir : initialDir(sort));

	const pageRaw = params.get('page');
	let page = 1;
	if (pageRaw !== null) {
		page = Number(pageRaw);
		if (!/^\d+$/.test(pageRaw) || !Number.isSafeInteger(page) || page < 1) {
			return { ok: false, error: `Page "${pageRaw}" is not a whole number from 1` };
		}
	}

	return { ok: true, value: { filters, sort, dir, page } };
}

/**
 * The query as URL parameters, in a fixed order, leaving out what is the
 * default — so the screener's own URL and the API's carry the same string.
 */
export function serializeQuery(q: ScreenQuery): string {
	const params = new URLSearchParams();
	for (const f of q.filters) params.append('f', `${f.column}:${f.op}:${f.value}`);
	if (q.sort !== DEFAULT_SORT.sort || q.dir !== DEFAULT_SORT.dir) {
		params.set('sort', q.sort);
		params.set('dir', q.dir);
	}
	if (q.page > 1) params.set('page', String(q.page));
	return params.toString();
}

/**
 * A reader's number in a column's unit: `10B` → 10000000000, `-3` → -3,
 * `1.5T` → 1500000000000, `$250M` → 250000000. `undefined` when it is not one.
 */
export function parseAmount(text: string): number | undefined {
	const m = /^\s*([-+−]?)\s*\$?\s*(\d+(?:\.\d+)?|\.\d+)\s*([kmbt])?\s*%?\s*$/i.exec(text.replace(/,/g, ''));
	if (!m) return undefined;
	const scale = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[(m[3] ?? '').toLowerCase() as 'k'] ?? 1;
	const n = Number(m[2]) * scale * (m[1] === '-' || m[1] === '−' ? -1 : 1);
	return Number.isFinite(n) ? n : undefined;
}

/* ---- Matching ----------------------------------------------------------- */

function alternatives(value: string): string[] {
	return value
		.split('|')
		.map((v) => v.trim().toLowerCase())
		.filter(Boolean);
}

/** `true`/`false`, or `undefined` where the row has no value to check. */
export function test(row: ApiScreenRow, f: ApiScreenFilter): boolean | undefined {
	const v = COLUMNS[f.column].read(row);
	if (v === undefined || v === '') return undefined;

	if (typeof v === 'number') {
		const n = Number(f.value);
		switch (f.op) {
			case 'gt':
				return v > n;
			case 'gte':
				return v >= n;
			case 'lt':
				return v < n;
			case 'lte':
				return v <= n;
			default:
				return false;
		}
	}

	const s = v.toLowerCase();
	switch (f.op) {
		case 'is':
			return alternatives(f.value).includes(s);
		case 'not':
			return !alternatives(f.value).includes(s);
		case 'has':
			return s.includes(f.value.trim().toLowerCase());
		default:
			return false;
	}
}

const passes = (row: ApiScreenRow, filters: readonly ApiScreenFilter[], skip = -1) =>
	filters.every((f, i) => i === skip || test(row, f) === true);

function compare(column: ScreenColumn, dir: 'asc' | 'desc') {
	const read = COLUMNS[column].read;
	const sign = dir === 'asc' ? 1 : -1;
	return (a: ApiScreenRow, b: ApiScreenRow): number => {
		const x = read(a);
		const y = read(b);
		// Absent last in either direction: an RSI nobody has read is not the lowest.
		if (x === undefined && y !== undefined) return 1;
		if (y === undefined && x !== undefined) return -1;
		if (x !== undefined && y !== undefined && x !== y) {
			const cmp = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : Number(x) - Number(y);
			if (cmp) return cmp * sign;
		}
		// A stable, meaningful tie-break: the larger company first, then the ticker.
		// An absent cap sorts after every known one, never as zero.
		const ca = a.marketCap ?? -Infinity;
		const cb = b.marketCap ?? -Infinity;
		return (ca === cb ? 0 : cb > ca ? 1 : -1) || a.symbol.localeCompare(b.symbol);
	};
}

export type ScreenResult = Pick<
	ApiScreen,
	'rows' | 'total' | 'page' | 'pages' | 'pageSize' | 'universe' | 'sort' | 'dir' | 'filters' | 'sortedOver' | 'blocking'
>;

/** Filters, counts, sorts and pages. Pure; `rows` is not modified. */
export function runScreen(
	rows: readonly ApiScreenRow[],
	q: ScreenQuery,
	pageSize = PAGE_SIZE
): ScreenResult {
	const matched = rows.filter((r) => passes(r, q.filters));

	const filters = q.filters.map((f, i) => ({
		...f,
		unchecked: rows.reduce(
			(n, r) => (test(r, f) === undefined && passes(r, q.filters, i) ? n + 1 : n),
			0
		)
	}));

	let blocking: ScreenResult['blocking'];
	if (!matched.length && q.filters.length) {
		for (let i = 0; i < q.filters.length; i++) {
			const wouldShow = rows.reduce((n, r) => (passes(r, q.filters, i) ? n + 1 : n), 0);
			if (wouldShow > (blocking?.wouldShow ?? 0)) blocking = { index: i, wouldShow };
		}
	}

	const read = COLUMNS[q.sort].read;
	const withValue = matched.reduce((n, r) => (read(r) === undefined ? n : n + 1), 0);

	const sorted = matched.sort(compare(q.sort, q.dir));
	const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
	const start = (q.page - 1) * pageSize;

	return {
		rows: sorted.slice(start, start + pageSize),
		total: matched.length,
		page: q.page,
		pages,
		pageSize,
		universe: rows.length,
		sort: q.sort,
		dir: q.dir,
		filters,
		...(withValue < matched.length ? { sortedOver: withValue } : {}),
		...(blocking ? { blocking } : {})
	};
}

/* ---- Words -------------------------------------------------------------- */

function amount(n: number, unit: ColumnSpec['unit']): string {
	if (unit === '%') return `${n}%`;
	if (unit === '$') {
		const a = Math.abs(n);
		const sign = n < 0 ? '−' : '';
		const short = (v: number) => String(Number(v.toFixed(2)));
		if (a >= 1e12) return `${sign}$${short(a / 1e12)}T`;
		if (a >= 1e9) return `${sign}$${short(a / 1e9)}B`;
		if (a >= 1e6) return `${sign}$${short(a / 1e6)}M`;
		return `${sign}$${short(a)}`;
	}
	return String(n);
}

/** A closed set's value as words: the Today column's `UP` is "Up". */
function setWord(column: ScreenColumn, v: string): string {
	return column === 'today' ? v.charAt(0).toUpperCase() + v.slice(1).toLowerCase() : v;
}

/**
 * A filter as its token reads, in three parts — the column, the operator and
 * the value — so the query bar can set each in its own ink: "Market cap",
 * "≥", "$1T". `describe` is the same three joined, so the token, the
 * no-matches sentence and the builder's words cannot drift apart.
 */
export function describeParts(f: ApiScreenFilter): { label: string; op: string; value: string } {
	const spec = COLUMNS[f.column];
	const value =
		spec.kind === 'number'
			? amount(Number(f.value), spec.unit)
			: f.value
					.split('|')
					.map((v) => setWord(f.column, v.trim()))
					.filter(Boolean)
					.join(' or ');
	return { label: spec.label, op: OP_LABELS[f.op], value };
}

/** A filter as its token reads: "Market cap > $10B", "Nasdaq sector is Technology". */
export function describe(f: ApiScreenFilter): string {
	const { label, op, value } = describeParts(f);
	return `${label} ${op} ${value}`;
}

const sf = (column: ScreenColumn, op: ScreenOp, value: string): ApiScreenFilter => ({ column, op, value });

/**
 * A preset as its button reads, in plain words rather than the token's
 * operators: "Up more than 3%", "Market cap over $10B", "RSI under 30".
 * The token it adds says the same filter as `describe` does.
 */
export function presetLabel(f: ApiScreenFilter): string {
	const spec = COLUMNS[f.column];
	if (spec.kind !== 'number') {
		const { label, op, value } = describeParts(f);
		return `${label} ${op} ${value.toLowerCase()}`;
	}
	const n = Number(f.value);
	if (f.column === 'pct' && (f.op === 'gt' || f.op === 'lt') && n !== 0 && (n > 0) === (f.op === 'gt')) {
		return `${n > 0 ? 'Up' : 'Down'} more than ${amount(Math.abs(n), spec.unit)}`;
	}
	const words = { gt: 'over', gte: 'at least', lt: 'under', lte: 'at most' } as const;
	return `${spec.label} ${words[f.op as keyof typeof words]} ${amount(n, spec.unit)}`;
}

/**
 * The query bar's one-click filters, in the order the row reads (#208).
 * Labels are `presetLabel`, never typed.
 */
export const PRESETS: readonly ApiScreenFilter[] = [
	sf('pct', 'gt', '3'),
	sf('pct', 'lt', '-3'),
	sf('cap', 'gt', '10000000000'),
	sf('today', 'is', 'UP'),
	sf('today', 'is', 'DOWN'),
	sf('rsi', 'lt', '30'),
	sf('rsi', 'gt', '70')
];

/* ---- Today ------------------------------------------------------------- */

/** Consensus words ranked for the colour ramp, best first. */
const CONSENSUS_RANK: Record<string, number> = {
	'strong buy': 0,
	buy: 0,
	outperform: 0,
	overweight: 1,
	hold: 2,
	neutral: 2,
	underperform: 3,
	underweight: 3,
	sell: 3,
	reduce: 3
};

/** 0–3 for the consensus colour ramp; absent with no word. */
export function consensusRank(word: string | undefined): number | undefined {
	if (!word) return undefined;
	return CONSENSUS_RANK[word.trim().toLowerCase()] ?? 2;
}

/**
 * The Today column: the day's move, kept as `UP` or `DOWN` only where RSI and
 * consensus — where the warmer has them, and not consulted where it has not —
 * do not argue against it. No move, no value.
 *
 * It is a screen of the day's tape, not Signal Read (`readFor` in
 * `domain/signalRead.ts`), and until #417 it shared that read's name and
 * stance words: NVDA was "Neutral" here and "tilts bearish" on its own page
 * the same afternoon. So its words are a move's, not a stance's. "Up" and
 * "Down" rather than "Strong up": half a percent is not strong, and what the
 * nudges add is that nothing contradicts the move. "Mixed" rather than
 * "Flat": the third value also holds a 4% gain on an RSI over 70, or a fall
 * the analysts still rate a buy, which are not flat days.
 */
export function todayOf(
	pct: number | undefined,
	rsi: number | undefined,
	consensus: string | undefined
): ApiScreenRow['today'] {
	if (pct === undefined) return undefined;
	const ci = consensusRank(consensus);
	const overbought = rsi !== undefined && rsi > 70;
	const streetLikes = ci !== undefined && ci <= 1;
	const streetDislikes = ci !== undefined && ci >= 2;

	if (pct >= 0.5 && !overbought && (ci === undefined || streetLikes)) return 'UP';
	if (pct <= -0.5 && (rsi === undefined || rsi > 68 || streetDislikes)) return 'DOWN';
	return 'MIXED';
}
