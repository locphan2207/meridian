/**
 * The provider that reads Meridian's own API.
 *
 * Every method here is one `fetch` against a route on this origin, and the
 * routes do the work: reaching Nasdaq, CNN and Stocktwits, composing
 * their answers, and caching the result for every tab at once.
 *
 * ## Why the browser cannot skip the middle
 *
 * None of those upstreams sends CORS headers, and CNN answers `418` unless the
 * `Referer` names one of its own pages — a browser only ever sends a page on our
 * own origin there, or nothing. So this is not indirection for its own
 * sake — a `fetch` from the page to `api.nasdaq.com` fails, and no amount of
 * client code fixes that. The server is the only place this data is reachable,
 * which is also, conveniently, the only place a cache can be shared.
 *
 * ## No key, which is the whole point
 *
 * The provider this replaces needed one, and without it the entire terminal
 * fell back to a simulated dataset. Every upstream behind these routes is free
 * and unauthenticated, so the default state of the app is now real data rather
 * than invented data. There is nothing to configure and nothing to leak.
 *
 * It does not stream. Prices poll every 20 seconds, which is a slower feed
 * rather than a fake one. The live prints that used to come from Finnhub's
 * websocket are gone: its free plan is personal-use only and its key had to
 * ship in the bundle, so neither could survive a public deployment. A licensed
 * feed relayed through our own server would come back as `stream` here.
 */

import {
	API,
	isApiError,
	type ApiBar,
	type ApiIntradayHistory,
	type ApiMapReplay,
	type ApiMapSessions,
	type ApiChain,
	type ApiCompany,
	type ApiCrowd,
	type ApiEarningsAnswer,
	type ApiExtended,
	type ApiIncome,
	type ApiMacroAnswer,
	type ApiMatch,
	type ApiNews,
	type ApiOverview,
	type ApiOwnershipAnswer,
	type ApiPolitician,
	type ApiPoliticiansAnswer,
	type ApiPoliticiansWindow,
	type ApiProfile,
	type ApiSignalRead,
	type ApiSymbolSocial,
	type ApiSnapshot,
	type ApiScreen,
	type ApiScreenRow,
	type BarRange
} from './api';
import { previewInit } from './preview';
import type { Headline, MarketDataProvider, Snapshot, SymbolMatch } from './provider';

/**
 * One `fetch`, with the two behaviours every call site depends on.
 *
 * **Error sentences survive.** The routes answer a failure as
 * `{ error: "..." }` carrying the upstream's own words, and those are rendered
 * — in the status chip's tooltip and search's footer. Flattening them to
 * "request failed" would throw away the only part a reader can act on.
 *
 * **Aborts are not failures.** Search supersedes its own request on every
 * keystroke. If those surfaced as errors the footer would flicker red while
 * someone types, so an abort rethrows as-is and callers check for it.
 */
async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
	// `no-store` only in a browser previewing Plus (`data/preview.ts`).
	const response = await fetch(path, previewInit(signal));

	if (!response.ok) {
		// A 404 is "no such symbol", which several callers turn into `null`
		// rather than an error. It still throws here so there is one place that
		// decides, and `notFoundError` is how they recognise it.
		const body = await response.json().catch(() => null);
		const message = isApiError(body) ? body.error : `${response.status} ${response.statusText}`;
		throw new NotOk(message, response.status);
	}

	return (await response.json()) as T;
}

/** An error that knows the status behind it, so `404` can be told from `502`. */
export class NotOk extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
		this.name = 'NotOk';
	}
}

export const isAbort = (e: unknown): boolean =>
	e instanceof DOMException ? e.name === 'AbortError' : (e as Error)?.name === 'AbortError';

/**
 * `null` for a 404, rethrow anything else.
 *
 * The distinction matters more than it looks: a symbol with no listed options
 * and a feed that is down both leave the option chain empty, and only one of
 * them should raise the stale banner.
 */
async function orNull<T>(work: Promise<T>): Promise<T | null> {
	try {
		return await work;
	} catch (e) {
		if (e instanceof NotOk && e.status === 404) return null;
		throw e;
	}
}

export const meridian: MarketDataProvider = {
	name: 'meridian',

	/* ---- Price ---------------------------------------------------------- */

	async snapshot(symbols: string[]): Promise<Snapshot[]> {
		if (!symbols.length) return [];
		return await get<ApiSnapshot[]>(API.snapshots(symbols));
	},

	async extended(symbol: string, signal?: AbortSignal): Promise<ApiExtended | null> {
		return orNull(get<ApiExtended>(API.extended(symbol), signal));
	},

	async bars(symbol: string, range: BarRange, signal?: AbortSignal): Promise<ApiBar[]> {
		return await get<ApiBar[]>(API.bars(symbol, range), signal);
	},

	async extendedBars(symbol: string, signal?: AbortSignal): Promise<ApiBar[]> {
		return await get<ApiBar[]>(API.extendedBars(symbol), signal);
	},

	async sessions(symbol: string, signal?: AbortSignal): Promise<ApiIntradayHistory> {
		return await get<ApiIntradayHistory>(API.sessions(symbol), signal);
	},

	/* ---- The company ---------------------------------------------------- */

	async company(symbol: string, signal?: AbortSignal): Promise<ApiCompany | null> {
		return orNull(get<ApiCompany>(API.company(symbol), signal));
	},

	async chain(symbol: string, expiry?: string, signal?: AbortSignal): Promise<ApiChain | null> {
		return orNull(get<ApiChain>(API.chain(symbol, expiry), signal));
	},

	/**
	 * Reported quarters.
	 *
	 * `orNull` guards a malformed symbol, not a quiet one: a listing with no
	 * reported quarters answers 200 with an empty `prints`, because "this has
	 * never reported" is a fact the route can establish and a 404 would instead
	 * claim the symbol does not exist.
	 */
	async earningsHistory(
		symbol: string,
		signal?: AbortSignal
	): Promise<ApiEarningsAnswer | null> {
		return orNull(get<ApiEarningsAnswer>(API.earnings(symbol), signal));
	},

	async income(symbol: string, signal?: AbortSignal): Promise<ApiIncome | null> {
		return orNull(get<ApiIncome>(API.income(symbol), signal));
	},

	async crowd(symbol: string, signal?: AbortSignal): Promise<ApiCrowd | null> {
		return orNull(get<ApiCrowd>(API.crowd(symbol), signal));
	},

	/**
	 * Reddit chatter, from our own store.
	 *
	 * `orNull` still wraps it, but the 404 it guards against is a malformed
	 * symbol rather than a quiet one: a name nobody is posting about answers
	 * 200 with its counts absent, because we hold a complete snapshot of the
	 * hour and can say the name is verifiably not in it.
	 */
	async social(symbol: string, signal?: AbortSignal): Promise<ApiSymbolSocial | null> {
		return orNull(get<ApiSymbolSocial>(API.social(symbol), signal));
	},

	/**
	 * The 13F register and the Form 4s, in one read.
	 *
	 * `orNull` rather than a throw for the same reason `social` uses it: a
	 * symbol nothing has filed on is a normal state, and the tab distinguishes
	 * that from a failed upstream through `partial` rather than through an
	 * exception.
	 */
	async ownership(symbol: string, signal?: AbortSignal): Promise<ApiOwnershipAnswer | null> {
		return orNull(get<ApiOwnershipAnswer>(API.ownership(symbol), signal));
	},

	/**
	 * The company profile. A fund answers 200 with its facts absent, so `null`
	 * here is a malformed symbol, as for the reads above.
	 */
	async companyProfile(symbol: string, signal?: AbortSignal): Promise<ApiProfile | null> {
		return orNull(get<ApiProfile>(API.profile(symbol), signal));
	},

	async signalRead(symbol: string, signal?: AbortSignal): Promise<ApiSignalRead | null> {
		return orNull(get<ApiSignalRead>(API.signalRead(symbol), signal));
	},

	/** The policy view. No symbol — it is a fact about rates, not about a listing. */
	async macro(signal?: AbortSignal): Promise<ApiMacroAnswer | null> {
		return orNull(get<ApiMacroAnswer>(API.macro(), signal));
	},

	/** The Politicians feed for one window. Any failure throws, with its words. */
	async politicians(window: ApiPoliticiansWindow, signal?: AbortSignal): Promise<ApiPoliticiansAnswer | null> {
		return await get<ApiPoliticiansAnswer>(API.politicians(window), signal);
	},

	/** A member page. `null` for a 404 — a malformed ID, or no sitting member — anything else throws. */
	async politician(id: string, signal?: AbortSignal): Promise<ApiPolitician | null> {
		return orNull(get<ApiPolitician>(API.politician(id), signal));
	},

	/* ---- The market ----------------------------------------------------- */

	/** The sessions the map can replay. A store that did not answer throws, with its words. */
	async mapSessions(signal?: AbortSignal): Promise<ApiMapSessions> {
		return await get<ApiMapSessions>(API.mapSessions(), signal);
	},

	/** One session as frames; `null` for a 404 — nothing stored for the date. */
	async mapReplay(date: string, signal?: AbortSignal): Promise<ApiMapReplay | null> {
		return orNull(get<ApiMapReplay>(API.mapReplay(date), signal));
	},

	async overview(signal?: AbortSignal): Promise<ApiOverview | null> {
		return orNull(get<ApiOverview>(API.overview(), signal));
	},

	async universe(signal?: AbortSignal): Promise<ApiScreenRow[]> {
		return await get<ApiScreenRow[]>(API.universe(), signal);
	},

	async screen(query: string, signal?: AbortSignal): Promise<ApiScreen> {
		return await get<ApiScreen>(API.screen(query), signal);
	},

	/* ---- Lookup and the wire -------------------------------------------- */

	async lookup(query: string, signal?: AbortSignal): Promise<SymbolMatch[]> {
		const matches = await get<ApiMatch[]>(API.search(query), signal);
		return matches.map((m) => ({ symbol: m.symbol, name: m.name, type: m.type }));
	},

	async headlines(signal?: AbortSignal): Promise<Headline[]> {
		return toHeadlines(await get<ApiNews[]>(API.news(undefined, 40), signal));
	},

	async companyNews(symbol: string, signal?: AbortSignal): Promise<Headline[]> {
		return toHeadlines(await get<ApiNews[]>(API.news(symbol, 40), signal));
	}

	/*
	 * No `stream`. Its absence is what sends `live.svelte.ts` down the polling
	 * path — it checks for the method rather than calling and catching.
	 */
};

/** `ApiNews` is already the shape `Headline` describes, minus the name. */
function toHeadlines(articles: ApiNews[]): Headline[] {
	return articles.map((a) => ({
		id: a.id,
		title: a.title,
		source: a.source,
		at: a.at,
		url: a.url,
		summary: a.summary,
		related: a.related,
		category: a.category,
		...(a.origin ? { origin: a.origin } : {})
	}));
}
