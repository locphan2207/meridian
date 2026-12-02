/**
 * The search model: a query string in, grouped results out.
 *
 * Pure TypeScript — no Svelte, no navigation, and nothing awaited. Results
 * carry a *declarative* action rather than a callback, so this module never has
 * to know how the app routes. `SearchOverlay` maps an action onto state writes
 * plus a `goto`, which keeps `$app/navigation` in the component layer where the
 * rest of the codebase keeps it.
 *
 * The network shows up here as an argument, not an await. `RemoteData` is
 * whatever the provider has answered so far — listings, headlines, and whether
 * it's still working — and `state/lookup.svelte.ts` is what fills it in. So
 * this function stays synchronous and total: it renders what has arrived by the
 * time a keystroke re-derives it, and renders again when more lands.
 */

import type { ApiNote } from '$lib/data/api';
import type { Headline, SymbolMatch } from '$lib/data/provider';
import { live } from '$lib/state/live.svelte';
import { ago, monthDay, monthDayYear, num, numOr, readerClock } from './format';
import { toRow, type ScreenerName } from './screenerQuery';

export type ResultKind =
	| 'symbol'
	| 'listing'
	| 'action'
	| 'option'
	| 'sector'
	| 'news'
	| 'hint'
	| 'note'
	| 'more';

/** What running a result does. */
export type SearchAction =
	| { to: 'symbol'; symbol: string }
	| { to: 'map' }
	| { to: 'screener' }
	| { to: 'movers' }
	| { to: 'sector'; sector: string }
	| { to: 'option'; symbol: string; expiry?: string }
	| { to: 'article'; url: string }
	/** A note: the name's Notes tab, that note highlighted. */
	| { to: 'note'; symbol: string; id: string }
	/** Fills the box with a query, and stays open. */
	| { to: 'query'; query: string };

export interface SearchResult {
	key: string;
	kind: ResultKind;
	lead: string;
	sub: string;
	/** Uppercase chip, shown only when the row has no change to display. */
	meta?: string;
	/** Last price, for rows that quote one. */
	value?: string;
	/** Daily move in percent — drives the right-hand figure and its colour. */
	change?: number;
	/**
	 * Absent on rows that don't run: the Try hints, which teach syntax, and
	 * listings, which the terminal has no data for.
	 */
	action?: SearchAction;
	/** A note row: the text to draw (`NoteText`) and the query to mark in it. */
	note?: { text: string; highlight: string };
}

export interface SearchGroup {
	label: string;
	hint: string;
	items: SearchResult[];
}

export interface SearchModel {
	groups: SearchGroup[];
	/** Every row in render order — ↑↓ walks all groups as one flat list. */
	flat: SearchResult[];
	count: number;
	/** A query was typed, nothing came back, and nothing is still in flight. */
	empty: boolean;
	/** What the empty state says about where search can reach. */
	note: string;
}

/**
 * What the provider has answered for the current query. Everything here is
 * optional in practice — search works, narrower, with all of it empty.
 */
export interface RemoteData {
	/** Listings resolved against the whole exchange. */
	symbols: SymbolMatch[];
	/** The query `symbols` answers — not necessarily the one being typed. */
	query: string;
	/** Recent market headlines. Empty means the simulated set stands in. */
	headlines: Headline[];
	/** A lookup is in flight, so "nothing matches" isn't known to be true yet. */
	loading: boolean;
	/** Whether there is a lookup to ask at all. */
	available: boolean;
}

/**
 * The signed-in reader's notes, as search sees them (#320). Built by the
 * state layer from what has answered: a name's full list once read, else the
 * index's latest note. Absent when signed out or when the index failed — no
 * group then, rather than a claim of no notes.
 */
export interface NotesData {
	entries: readonly { symbol: string; notes: readonly ApiNote[] }[];
}

/** Seeded so the first open has something to show. */
export const DEFAULT_RECENTS = ['NVDA', 'TSLA', 'XOM'] as const;

export const RECENTS_KEPT = 3;

/** Per group, so one crowded ticker can't push every other group off-screen. */
const SYMBOL_LIMIT = 6;
const LISTING_LIMIT = 6;
const NEWS_LIMIT = 4;

/**
 * The local universe search matches against, passed in rather than imported.
 *
 * It used to be a module-level constant built from a sixty-name fixture, so this
 * whole module was implicitly coupled to it and could not be tested without it.
 * The universe is a live snapshot of thousands of listings now, so it arrives as
 * an argument and search re-derives when it refreshes.
 */
export function searchModel(
	query: string,
	recents: readonly string[],
	remote: RemoteData,
	rows: readonly ScreenerName[] = [],
	notes?: NotesData
): SearchModel {
	const q = query.trim();
	const ql = q.toLowerCase();

	const groups: SearchGroup[] = [];
	const add = (label: string, hint: string, items: SearchResult[]) => {
		if (items.length) groups.push({ label, hint, items });
	};

	if (!q) {
		add('Recent', 'Last three you opened', recentResults(recents));
		add('Jump to', 'Views and tools', jumpTo());
		add('Try', 'Search understands more than tickers', notes ? [...TRY_HINTS, NOTES_TRY] : TRY_HINTS);
	} else {
		// Order matters: the most specific reading of the query wins the top slot,
		// which is also what ↵ runs by default.
		add('Option', 'Opens the chain at that contract', optionResults(ql));

		/*
		 * The split is no longer by coverage.
		 *
		 * It used to be: names inside the fixture went under *Symbols* and ran on
		 * ↵, everything else went under *Listings* with a real price and no
		 * action. That was the fixture showing through — every listed symbol has
		 * real data and opens now.
		 *
		 * What the two headings mean instead is where the row came from. *Symbols*
		 * is the universe snapshot the map and screener share, ranked by size, so
		 * it is what someone typing a large-cap ticker wants. *Listings* is what
		 * the remote lookup turned up beyond it — the long tail. Both open.
		 */
		const universe = universeRows(rows, ql);
		const local = universe.slice(0, SYMBOL_LIMIT);
		const seen = new Set(local.map((row) => row.sym));

		add(
			'Symbols',
			local.length === 1 ? 'One match' : `${local.length} matches`,
			local.map(symbolResult)
		);

		add('Listings', 'Every other US listing — ↵ opens it', [
			...universe.slice(SYMBOL_LIMIT).map(symbolResult),
			...listingResults(currentListings(ql, remote).filter((hit) => !seen.has(hit.symbol)))
		].slice(0, LISTING_LIMIT));

		add('Sectors', 'Loads the screener filtered', sectorResults(rows, ql));

		// One list, always the wire. There used to be a second branch reading a
		// hand-written set when no key was configured — no key is needed now, so
		// the fallback would only ever hide a real result behind an invented one.
		add('News', 'Live wire — opens the article', wireResults(ql, remote.headlines));

		if (notes) add('Your notes', 'Opens the name on its Notes tab', noteResults(q, notes));
	}

	const flat = groups.flatMap((g) => g.items);
	return {
		groups,
		flat,
		count: flat.length,
		empty: flat.length === 0 && q !== '' && !remote.loading,
		note: coverageNote(rows.length)
	};
}

/**
 * The footer note.
 *
 * It used to state a coverage gap — so many large caps modelled, everything else
 * lookup-only — because that gap was the most important thing to tell someone
 * typing. There is no gap now: every listing resolves and every result opens, so
 * the note says what search understands instead of what it cannot reach.
 */
function coverageNote(universeSize: number): string {
	const scope = universeSize
		? `${universeSize.toLocaleString('en-US')} names on the tape, plus any US listing beyond them`
		: 'every US listing';
	return `Searching ${scope}. Try a ticker, a company name, a sector, or a word from a headline.`;
}

/* -------------------------------------------------------------------------
 * Empty query
 * ---------------------------------------------------------------------- */

function recentResults(recents: readonly string[]): SearchResult[] {
	// Built from the symbol alone. Looking each one up in the universe — which is
	// what this did — meant a recently opened name dropped off the list whenever
	// it fell outside the snapshot's window.
	return recents.map((symbol) => ({
		key: `s:${symbol}`,
		kind: 'symbol' as const,
		lead: symbol,
		sub: live.get(symbol) ? '' : 'Recently opened',
		meta: '',
		value: priceLabel(symbol),
		change: live.get(symbol)?.pct,
		action: { to: 'symbol' as const, symbol }
	}));
}

function jumpTo(): SearchResult[] {
	return [
		{
			key: 'j:map',
			kind: 'action',
			lead: 'Market map',
			sub: 'The whole tape by sector',
			meta: 'View',
			action: { to: 'map' }
		},
		{
			key: 'j:screener',
			kind: 'action',
			lead: 'Screener',
			sub: 'Filter the universe',
			meta: 'View',
			action: { to: 'screener' }
		},
		{
			key: 'j:movers',
			kind: 'action',
			lead: 'Today’s movers',
			sub: 'Screener, sorted by change',
			meta: 'View',
			action: { to: 'movers' }
		}
	];
}

const TRY_HINTS: SearchResult[] = [
	{
		key: 't:option',
		kind: 'hint',
		lead: 'nvda 185c',
		sub: 'A strike — opens the chain at that contract',
		meta: 'Option'
	},
	{
		key: 't:sector',
		kind: 'hint',
		lead: 'energy',
		sub: 'A sector — filters the screener',
		meta: 'Sector'
	},
	{
		key: 't:news',
		kind: 'hint',
		lead: 'guidance',
		sub: 'Words match headlines too',
		meta: 'News'
	}
];

/** The Try row's word: typed alone, it lists the newest note of every name. */
export const NOTES_WORD = 'notes';

const NOTES_TRY: SearchResult = {
	key: 't:notes',
	kind: 'hint',
	lead: 'notes',
	sub: 'Every name you have written about',
	meta: 'Notes',
	action: { to: 'query', query: NOTES_WORD }
};

/* -------------------------------------------------------------------------
 * Your notes
 * ---------------------------------------------------------------------- */

/** The shortest query that searches note text. */
export const NOTE_QUERY_MIN = 2;

/** Rows the group draws; the rest is a count. */
export const NOTE_LIMIT = 5;

export interface NoteHit {
	symbol: string;
	note: ApiNote;
	/** The match starts a word (`bull` in `#bullish` does: the `#` is not a letter). */
	atWordStart: boolean;
}

/**
 * The notes a query finds: a case-insensitive substring of the text (a tag is
 * text, so `#bull` finds `#bullish`), at least two characters. A match at a
 * word start leads; within each tier the newest note first. The query
 * `notes` alone is the Try row's: no matching, the newest note of each name.
 */
export function matchNotes(query: string, data: NotesData): NoteHit[] {
	const q = query.trim().toLowerCase();
	const hits: NoteHit[] = [];
	const browse = q === NOTES_WORD;
	if (!browse && q.length < NOTE_QUERY_MIN) return hits;

	for (const { symbol, notes } of data.entries) {
		if (browse) {
			const newest = notes.reduce<ApiNote | undefined>(
				(a, n) => (!a || n.writtenAt > a.writtenAt ? n : a),
				undefined
			);
			if (newest) hits.push({ symbol, note: newest, atWordStart: false });
			continue;
		}
		for (const note of notes) {
			const at = note.text.toLowerCase().indexOf(q);
			if (at === -1) continue;
			hits.push({ symbol, note, atWordStart: at === 0 || !/[\p{L}\p{N}]/u.test(note.text[at - 1]) });
		}
	}

	return hits.toSorted(
		(a, b) => Number(b.atWordStart) - Number(a.atWordStart) || b.note.writtenAt - a.note.writtenAt
	);
}

/**
 * The line of a note a row draws: the first line that holds the match, cut so
 * a match deep in a long line is still on screen. CSS ellipsises the rest.
 */
export function noteSnippet(text: string, query: string): string {
	const q = query.trim().toLowerCase();
	const lines = text.split('\n');
	const line = lines.find((l) => q && l.toLowerCase().includes(q)) ?? lines.find((l) => l.trim()) ?? '';
	const at = q ? line.toLowerCase().indexOf(q) : -1;
	return at > 40 ? `…${line.slice(at - 24)}` : line;
}

/** A note's day on the reader's clock; the year only when it is not this one. */
export function noteDateLabel(writtenAt: number, now: number = Date.now(), timeZone?: string): string {
	const day = readerClock(writtenAt, timeZone).date;
	return day.slice(0, 4) === readerClock(now, timeZone).date.slice(0, 4) ? monthDay(day) : monthDayYear(day);
}

function noteResults(q: string, data: NotesData): SearchResult[] {
	const hits = matchNotes(q, data);
	// The Try row's word lists notes rather than matching them: nothing to mark.
	const mark = q.trim().toLowerCase() === NOTES_WORD ? '' : q.trim();
	const shown: SearchResult[] = hits.slice(0, NOTE_LIMIT).map(({ symbol, note }) => ({
		key: `n:${symbol}:${note.id}`,
		kind: 'note' as const,
		lead: symbol,
		sub: '',
		meta: noteDateLabel(note.writtenAt),
		action: { to: 'note' as const, symbol, id: note.id },
		note: {
			text: noteSnippet(note.text, mark),
			highlight: mark
		}
	}));
	const rest = hits.length - shown.length;
	if (rest > 0) {
		shown.push({ key: 'n:more', kind: 'more', lead: `${rest} more in your notes`, sub: '' });
	}
	return shown;
}

/* -------------------------------------------------------------------------
 * Query parsing
 * ---------------------------------------------------------------------- */

/** Option shorthand: `nvda 185c`, `tsla 340 p`, `aapl $232.50 put`. */
const OPTION_SHORTHAND = /^([a-z.]{1,6})\s*\$?(\d+(?:\.\d+)?)\s*(c|p|call|put)?$/;

function optionResults(ql: string): SearchResult[] {
	const match = OPTION_SHORTHAND.exec(ql);
	if (!match) return [];

	const [, ticker, strike, side] = match;
	// Any listing can be asked for a chain; whether it has one is the chain
	// tab's answer to give, not a reason to withhold the shorthand.
	const sym = ticker.toUpperCase();

	const put = (side ?? 'c').startsWith('p');
	const K = parseFloat(strike);

	/*
	 * One result, at the nearest expiry — not a row per expiry.
	 *
	 * This used to list three, taken from a frozen array of six date labels that
	 * never advanced. Real expiries are per-symbol and change weekly, and search
	 * is synchronous: it re-derives from whatever has settled and cannot await a
	 * chain to find out which dates exist. So the shorthand resolves to the
	 * strike and side, opens the tab, and lets the chain name its own expiries —
	 * `expiry` is left undefined, which the store reads as "the nearest".
	 */
	return [
		{
			key: `o:${sym}:${K}:${put ? 'p' : 'c'}`,
			kind: 'option' as const,
			lead: `${sym} ${K} ${put ? 'put' : 'call'}`,
			sub: 'Opens the option chain at the nearest expiry',
			meta: put ? 'Put' : 'Call',
			action: { to: 'option' as const, symbol: sym }
		}
	];
}

function universeRows(rows: readonly ScreenerName[], ql: string): ScreenerName[] {
	return rows
		.filter(
			(row) => row.sym.toLowerCase().startsWith(ql) || row.name.toLowerCase().startsWith(ql)
		)
		.toSorted((a, b) => {
		// An exact ticker always leads; otherwise the biggest name wins.
			const aExact = a.sym.toLowerCase() === ql;
			const bExact = b.sym.toLowerCase() === ql;
			if (aExact !== bExact) return aExact ? -1 : 1;
			return (b.cap ?? -Infinity) - (a.cap ?? -Infinity) || 0;
		});
}

/**
 * Which universe symbols a query is about to show — what the lookup layer
 * quotes before the rows render. Exported rather than recomputed there so the
 * two can't disagree about what "matches" means.
 */
export function universeMatches(rows: readonly ScreenerName[], ql: string): string[] {
	return universeRows(rows, ql.trim().toLowerCase())
		.slice(0, SYMBOL_LIMIT + LISTING_LIMIT)
		.map((row) => row.sym);
}

/** A live quote if one has arrived, else the universe snapshot's own price. */
function priceLabel(symbol: string, fallback?: number): string {
	const px = live.get(symbol)?.px ?? fallback;
	return px === undefined ? '' : num(px);
}

function symbolResult(row: ScreenerName): SearchResult {
	// A live quote first, then the price from the universe snapshot. There is no
	// third fallback any more — the fixture that used to sit between them held a
	// price that could never tick.
	const l = live.get(row.sym);

	return {
		key: `s:${row.sym}`,
		kind: 'symbol',
		lead: row.sym,
		sub: row.name,
		meta: row.sector,
		value: numOr(l?.px ?? row.px),
		change: l?.pct ?? row.pct,
		action: { to: 'symbol', symbol: row.sym }
	};
}

/**
 * The listings that belong to what is typed *now*.
 *
 * A lookup settles a beat after the keystroke that asked for it, so
 * `remote.symbols` briefly belongs to the query before this one. While the two
 * are prefixes of each other the same word is still being typed, and holding
 * the older rows is what stops the list flickering on every character; once
 * they diverge those rows would be answering a question nobody asked.
 *
 * Deciding this by the query rather than by re-matching each row is what keeps
 * the vendor's judgement intact — it resolves names, ISINs and CUSIPs, and a
 * local re-match would throw away everything that isn't a prefix.
 */
function currentListings(ql: string, remote: RemoteData): SymbolMatch[] {
	const answered = remote.query;
	if (!answered || !(ql.startsWith(answered) || answered.startsWith(ql))) return [];
	return remote.symbols;
}

/**
 * Listings off the remote lookup.
 *
 * De-duplication against the local universe happens at the call site now, which
 * has the rows to compare against — this used to filter against a module-level
 * set built from the fixture.
 */
function listingResults(matches: SymbolMatch[]): SearchResult[] {
	return matches
		.map((match) => {
			const l = live.get(match.symbol);

			return {
				key: `l:${match.symbol}`,
				kind: 'listing' as const,
				lead: match.symbol,
				sub: match.name,
				// The security type stands in until a quote lands; after that the
				// row has a real price to show in the same slot.
				meta: l ? undefined : match.type || 'Listing',
				value: l ? num(l.px) : undefined,
				change: l?.pct,
				// These open now. A listing off the lookup used to carry no action —
				// a real price and nothing to do with it — because the terminal was
				// built from a fixture that had never heard of it.
				action: { to: 'symbol' as const, symbol: match.symbol }
			};
		});
}

/**
 * Sectors, counted from the live universe.
 *
 * Both the list and the counts used to come from the fixture's nine hard-coded
 * sector names. The tape names its own sectors and there are twelve of them, so
 * hard-coding the list meant a real sector could be un-searchable.
 */
function sectorResults(rows: readonly ScreenerName[], ql: string): SearchResult[] {
	const counts = new Map<string, number>();
	for (const row of rows) {
		if (!row.sector) continue;
		counts.set(row.sector, (counts.get(row.sector) ?? 0) + 1);
	}

	return [...counts.entries()]
		.filter(([sector]) => sector.toLowerCase().startsWith(ql))
		.map(([sector, size]) => ({
		key: `x:${sector}`,
		kind: 'sector' as const,
		lead: sector,
		sub: `${size} names`,
		meta: 'Sector',
		action: { to: 'sector' as const, sector }
	}));
}


/**
 * The live wire. Matches the headline, the publication, or a ticker the vendor
 * tagged — which is how `nvda` finds an article that never spells out NVIDIA.
 */
function wireResults(ql: string, headlines: Headline[]): SearchResult[] {
	const upper = ql.toUpperCase();
	const out: SearchResult[] = [];

	for (const item of headlines) {
		if (out.length >= NEWS_LIMIT) break;

		const hit =
			item.title.toLowerCase().includes(ql) ||
			item.source?.toLowerCase().startsWith(ql) ||
			item.related.includes(upper);
		if (!hit) continue;

		out.push({
			key: `h:${item.id}`,
			kind: 'news',
			lead: item.title,
			sub: [item.source, item.at === undefined ? undefined : ago(item.at)].filter(Boolean).join(' · '),
			meta: item.related[0] ?? 'Wire',
			// Opens the publisher's page — the article body is theirs, and a
			// summary is all the wire carries.
			action: { to: 'article', url: item.url }
		});
	}

	return out;
}

