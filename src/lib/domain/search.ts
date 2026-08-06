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

import { DB } from '$lib/data/mock/db';
import { NEWS } from '$lib/data/mock/newsData';
import { SECTORS, UNIVERSE } from '$lib/data/mock/universe';
import type { Headline, SymbolMatch } from '$lib/data/provider';
import { live } from '$lib/state/live.svelte';
import { ago, num } from './format';
import { EXPIRIES } from './options';
import { SCREENER_UNIVERSE, type ScreenerName } from './screenerQuery';

export type ResultKind = 'symbol' | 'listing' | 'action' | 'option' | 'sector' | 'news' | 'hint';

/** What running a result does. */
export type SearchAction =
	| { to: 'symbol'; symbol: string }
	| { to: 'map' }
	| { to: 'screener' }
	| { to: 'movers' }
	| { to: 'sector'; sector: string }
	| { to: 'option'; symbol: string; expiry: string }
	| { to: 'news'; symbol: string; index: number }
	| { to: 'article'; url: string };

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

/** Seeded so the first open has something to show. */
export const DEFAULT_RECENTS = ['NVDA', 'TSLA', 'XOM'] as const;

export const RECENTS_KEPT = 3;

/** Per group, so one crowded ticker can't push every other group off-screen. */
const SYMBOL_LIMIT = 6;
const LISTING_LIMIT = 6;
const NEWS_LIMIT = 4;

const UNIVERSE_SYMBOLS = new Set(SCREENER_UNIVERSE.map((row) => row.sym));

export function searchModel(
	query: string,
	recents: readonly string[],
	remote: RemoteData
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
		add('Try', 'Search understands more than tickers', TRY_HINTS);
	} else {
		// Order matters: the most specific reading of the query wins the top slot,
		// which is also what ↵ runs by default.
		add('Option', 'Opens the chain and stages the leg', optionResults(ql));

		// The universe splits by coverage rather than by match quality. A name
		// the terminal can't open is still worth showing — the price is real —
		// but it belongs under a heading that says so, not mixed in with rows
		// that ↵ will open.
		const universe = universeRows(ql);
		const covered = universe.filter((row) => row.covered).slice(0, SYMBOL_LIMIT);
		const uncovered = universe.filter((row) => !row.covered);

		add(
			'Symbols',
			covered.length === 1 ? 'One match' : `${covered.length} matches`,
			covered.map(symbolResult)
		);

		add(
			'Listings',
			remote.available ? 'Live quote only — nothing to open' : 'No terminal data for these',
			[
				...uncovered.map(symbolResult),
				...listingResults(currentListings(ql, remote))
			].slice(0, LISTING_LIMIT)
		);

		add('Sectors', 'Loads the screener filtered', sectorResults(ql));

		// The wire replaces the simulated headlines rather than joining them:
		// one list of real articles and one of invented ones, interleaved under
		// a single heading, is the exact confusion the disclosure chip exists to
		// prevent.
		if (remote.headlines.length) {
			add('News', 'Live wire — opens the article', wireResults(ql, remote.headlines));
		} else {
			add('News', 'Headline text match', newsResults(ql));
		}
	}

	const flat = groups.flatMap((g) => g.items);
	return {
		groups,
		flat,
		count: flat.length,
		empty: flat.length === 0 && q !== '' && !remote.loading,
		note: coverageNote(remote.available)
	};
}

/** Counts come from the data — see the universe note in the root README. */
function coverageNote(remoteAvailable: boolean): string {
	const base = `Coverage is ${SCREENER_UNIVERSE.length} large caps across ${SECTORS.length} sectors`;
	return remoteAvailable
		? `${base}, and the feed resolves any US listing beyond them. ` +
				'Try a ticker, a company name, a sector, or a word from a headline.'
		: `${base}. Try a ticker, a sector name, or a word from a headline.`;
}

/* -------------------------------------------------------------------------
 * Empty query
 * ---------------------------------------------------------------------- */

function recentResults(recents: readonly string[]): SearchResult[] {
	return recents
		.map((symbol) => SCREENER_UNIVERSE.find((row) => row.sym === symbol))
		.filter((row) => row !== undefined)
		.map(symbolResult);
}

function jumpTo(): SearchResult[] {
	return [
		{
			key: 'j:map',
			kind: 'action',
			lead: 'Market map',
			sub: `All ${SCREENER_UNIVERSE.length} names by sector`,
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

/* -------------------------------------------------------------------------
 * Query parsing
 * ---------------------------------------------------------------------- */

/** Option shorthand: `nvda 185c`, `tsla 340 p`, `aapl $232.50 put`. */
const OPTION_SHORTHAND = /^([a-z.]{1,6})\s*\$?(\d+(?:\.\d+)?)\s*(c|p|call|put)?$/;

function optionResults(ql: string): SearchResult[] {
	const match = OPTION_SHORTHAND.exec(ql);
	if (!match) return [];

	const [, ticker, strike, side] = match;
	const hit = SCREENER_UNIVERSE.find((row) => row.sym.toLowerCase() === ticker);
	// Only a fully modelled name has a chain to open.
	if (!hit || !(hit.sym in DB)) return [];

	const put = (side ?? 'c').startsWith('p');
	const K = parseFloat(strike);

	return EXPIRIES.slice(0, 3).map((expiry) => ({
		key: `o:${expiry.label}`,
		kind: 'option' as const,
		lead: `${hit.sym} ${expiry.label} ${K} ${put ? 'put' : 'call'}`,
		sub: `${expiry.dte} days to expiry`,
		meta: put ? 'Put' : 'Call',
		action: { to: 'option' as const, symbol: hit.sym, expiry: expiry.label }
	}));
}

function universeRows(ql: string): ScreenerName[] {
	return SCREENER_UNIVERSE.filter(
		(row) => row.sym.toLowerCase().startsWith(ql) || row.name.toLowerCase().startsWith(ql)
	).toSorted((a, b) => {
		// An exact ticker always leads; otherwise the biggest name wins.
		const aExact = a.sym.toLowerCase() === ql;
		const bExact = b.sym.toLowerCase() === ql;
		if (aExact !== bExact) return aExact ? -1 : 1;
		return b.cap - a.cap;
	});
}

/**
 * Which universe symbols a query is about to show — what the lookup layer
 * quotes before the rows render. Exported rather than recomputed there so the
 * two can't disagree about what "matches" means.
 */
export function universeMatches(ql: string): string[] {
	const rows = universeRows(ql.trim().toLowerCase());
	return [
		...rows.filter((r) => r.covered).slice(0, SYMBOL_LIMIT),
		...rows.filter((r) => !r.covered).slice(0, LISTING_LIMIT)
	].map((row) => row.sym);
}

function symbolResult(row: ScreenerName): SearchResult {
	// Price precedence: a real quote, then the modelled record, then the coarse
	// daily move the universe tuple carries. Reading `DB` first — as this did —
	// is a value that will never tick.
	const l = live.get(row.sym);
	const modelled = DB[row.sym];
	const px = l?.px ?? modelled?.px ?? row.px;
	const pct = l?.pct ?? modelled?.pct ?? row.pct;

	return {
		key: `s:${row.sym}`,
		kind: row.covered ? 'symbol' : 'listing',
		lead: row.sym,
		sub: row.name,
		meta: row.sector,
		value: num(px),
		change: pct,
		// Only a modelled name has a terminal to open, which is the same rule
		// the map and the screener apply to the same names.
		action: row.covered ? { to: 'symbol', symbol: row.sym } : undefined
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

/** Listings off the provider that the local universe has never heard of. */
function listingResults(matches: SymbolMatch[]): SearchResult[] {
	return matches
		.filter((match) => !UNIVERSE_SYMBOLS.has(match.symbol))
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
				change: l?.pct
			};
		});
}

function sectorResults(ql: string): SearchResult[] {
	return SECTORS.filter((sector) => sector.toLowerCase().startsWith(ql)).map((sector) => ({
		key: `x:${sector}`,
		kind: 'sector' as const,
		lead: sector,
		sub: `${sectorSize(sector)} names`,
		meta: 'Sector',
		action: { to: 'sector' as const, sector }
	}));
}

const sectorSize = (sector: string) => UNIVERSE.find(([name]) => name === sector)?.[1].length ?? 0;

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
			item.source.toLowerCase().startsWith(ql) ||
			item.related.includes(upper);
		if (!hit) continue;

		out.push({
			key: `h:${item.id}`,
			kind: 'news',
			lead: item.title,
			sub: `${item.source} · ${ago(item.at)}`,
			meta: item.related[0] ?? 'Wire',
			// Opens the publisher's page: the article body is theirs, and the
			// terminal's news tab reads from the simulated set, not this one.
			action: { to: 'article', url: item.url }
		});
	}

	return out;
}

/** Hand-written coverage only: generated items restate the fundamentals. */
function newsResults(ql: string): SearchResult[] {
	const out: SearchResult[] = [];

	for (const symbol of Object.keys(NEWS)) {
		for (const [index, item] of NEWS[symbol].entries()) {
			if (out.length >= NEWS_LIMIT) return out;
			if (!item.title.toLowerCase().includes(ql) && !item.tag.toLowerCase().startsWith(ql)) {
				continue;
			}
			out.push({
				key: `n:${symbol}:${index}`,
				kind: 'news',
				lead: item.title,
				sub: `${symbol} · ${item.src} · ${item.time}`,
				meta: item.tag,
				change: item.move,
				action: { to: 'news', symbol, index }
			});
		}
	}

	return out;
}
