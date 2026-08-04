/**
 * The search model: a query string in, grouped results out.
 *
 * Pure TypeScript — no Svelte, no navigation. Results carry a *declarative*
 * action rather than a callback, so this module never has to know how the app
 * routes. `SearchOverlay` maps an action onto state writes plus a `goto`,
 * which keeps `$app/navigation` in the component layer where the rest of the
 * codebase keeps it.
 */

import { DB } from '$lib/data/mock/db';
import { NEWS } from '$lib/data/mock/newsData';
import { SECTORS, UNIVERSE } from '$lib/data/mock/universe';
import { num } from './format';
import { EXPIRIES } from './options';
import { SCREENER_UNIVERSE, type ScreenerName } from './screenerQuery';

export type ResultKind = 'symbol' | 'action' | 'option' | 'sector' | 'news' | 'hint';

/** What running a result does. */
export type SearchAction =
	| { to: 'symbol'; symbol: string }
	| { to: 'map' }
	| { to: 'screener' }
	| { to: 'movers' }
	| { to: 'sector'; sector: string }
	| { to: 'option'; symbol: string; expiry: string }
	| { to: 'news'; symbol: string; index: number };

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
	/** Absent on the Try hints, which teach syntax rather than run. */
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
	/** A query was typed and nothing came back. */
	empty: boolean;
}

/** Seeded so the first open has something to show. */
export const DEFAULT_RECENTS = ['NVDA', 'TSLA', 'XOM'] as const;

export const RECENTS_KEPT = 3;

/** Counts come from the data — see the universe note in the root README. */
export const COVERAGE_NOTE =
	`Coverage is ${SCREENER_UNIVERSE.length} large caps across ${SECTORS.length} sectors. ` +
	'Try a ticker, a sector name, or a word from a headline.';

export function searchModel(query: string, recents: readonly string[]): SearchModel {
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

		const symbols = symbolMatches(ql);
		const hint = symbols.length === 1 ? 'One match' : `${symbols.length} matches`;
		add('Symbols', hint, symbols.map(symbolResult));

		add('Sectors', 'Loads the screener filtered', sectorResults(ql));
		add('News', 'Headline text match', newsResults(ql));
	}

	const flat = groups.flatMap((g) => g.items);
	return { groups, flat, count: flat.length, empty: flat.length === 0 && q !== '' };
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

function symbolMatches(ql: string): ScreenerName[] {
	return SCREENER_UNIVERSE.filter(
		(row) => row.sym.toLowerCase().startsWith(ql) || row.name.toLowerCase().startsWith(ql)
	)
		.toSorted((a, b) => {
			// An exact ticker always leads; otherwise the biggest name wins.
			const aExact = a.sym.toLowerCase() === ql;
			const bExact = b.sym.toLowerCase() === ql;
			if (aExact !== bExact) return aExact ? -1 : 1;
			return b.cap - a.cap;
		})
		.slice(0, 6);
}

function symbolResult(row: ScreenerName): SearchResult {
	// A modelled name quotes from DB so the row agrees with the watchlist — the
	// universe tuple carries a coarser daily move for the same symbol.
	const modelled = DB[row.sym];
	const px = modelled ? modelled.px : row.px;
	const pct = modelled ? modelled.pct : row.pct;

	return {
		key: `s:${row.sym}`,
		kind: 'symbol',
		lead: row.sym,
		sub: row.name,
		meta: row.sector,
		value: num(px),
		change: pct,
		action: { to: 'symbol', symbol: row.sym }
	};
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

/** Hand-written coverage only: generated items restate the fundamentals. */
function newsResults(ql: string): SearchResult[] {
	const out: SearchResult[] = [];

	for (const symbol of Object.keys(NEWS)) {
		for (const [index, item] of NEWS[symbol].entries()) {
			if (out.length >= 4) return out;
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
