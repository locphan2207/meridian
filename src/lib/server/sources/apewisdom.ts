/**
 * ApeWisdom — how loud a name is on Reddit.
 *
 * `apewisdom.io/api/v1.0/filter/{filter}/page/{n}` counts ticker mentions and
 * the upvotes behind them across a dozen investing subreddits — wallstreetbets,
 * stocks, options, investing, Daytrading, SPACs and others — refreshed
 * continuously. Free, no key, no account, same as every other market upstream
 * here.
 *
 * It replaces a route that no longer exists. Reddit's own `.json` endpoints
 * returned public data without authentication for years and now answer **403**
 * to anything that is not a browser; the Data API behind OAuth is free only for
 * non-commercial use and needs a negotiated contract otherwise. Reading an
 * aggregator instead of Reddit is a deliberate trade: less fidelity, no licence
 * to negotiate.
 *
 * ## What this is not
 *
 * **There is no sentiment here.** ApeWisdom counts mentions; it does not read
 * them. A name at the top of this list is being *talked about*, which is not
 * the same as being liked, and the two get conflated constantly. Direction
 * comes from `tradestie.ts` and covers far fewer names — see `domain/social.ts`
 * for how the two are joined and why the join is one-directional.
 *
 * ## Why the whole universe, every time
 *
 * The endpoint is a leaderboard, not a lookup: there is no per-symbol path, so
 * a single name costs the same as all of them. That inverts the usual shape —
 * one cached fetch answers every symbol at once, where `stocktwits.ts` pays
 * three requests per name. Measured live: 801 tickers over 9 pages in ~5s.
 *
 * ## Why the names are dropped
 *
 * Each row carries a company name, HTML-escaped (`SPDR S&amp;P 500 ETF Trust`).
 * Nasdaq is already the app's source of company names; keeping a second one
 * would let the social panel and the screener disagree about what a ticker is
 * called. Symbols join to names the client already holds.
 */

import type { MentionRow } from '$lib/domain/social';
import { cached } from '../cache';
import { upstream } from '../http';

const BASE = 'https://apewisdom.io/api/v1.0/filter';

/**
 * Stock-focused subreddits.
 *
 * `all` exists and folds in the crypto boards, which drags Bitcoin and Ethereum
 * to the top of a list this app renders next to equities.
 */
const FILTER = 'all-stocks';

/** Mentions move over hours, not minutes; the source recomputes on its own clock. */
const TTL_MS = 15 * 60_000;
const SWR_MS = 60 * 60_000;

/**
 * A ceiling on pagination, not an expectation.
 *
 * The response reports its own page count and that is what the loop follows.
 * This only stops a malformed or hostile `pages` value from turning one read
 * into an unbounded crawl.
 */
const MAX_PAGES = 12;

/** Tickers the app can render. Crypto arrives as `BTC.X` and is not one. */
const SYMBOL = /^[A-Z]{1,6}(-[A-Z]{1,2})?$/;

interface Row {
	ticker?: string;
	mentions?: number;
	upvotes?: number;
}

interface Body {
	pages?: number;
	results?: Row[];
}

const count = (value: unknown): number | undefined =>
	typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/**
 * Every mentioned ticker, most-mentioned first.
 *
 * Throws if the first page fails — that is the read failing. A *later* page
 * failing is a thinner sample rather than a failure, and returns what it has,
 * the same rule `stocktwits.ts` applies to its own pagination.
 */
export async function mentions(): Promise<MentionRow[]> {
	return cached(`apewisdom:${FILTER}`, { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const rows: MentionRow[] = [];
		const seen = new Set<string>();
		let pages = 1;

		for (let page = 1; page <= Math.min(pages, MAX_PAGES); page++) {
			let body: Body;
			try {
				body = await upstream<Body>(`${BASE}/${FILTER}/page/${page}`, {
					source: 'apewisdom/filter'
				});
			} catch (e) {
				if (page === 1) throw e;
				break;
			}

			if (page === 1) pages = count(body.pages) ?? 1;
			if (!body.results?.length) break;

			for (const row of body.results) {
				const symbol = row.ticker?.trim().toUpperCase();
				if (!symbol || !SYMBOL.test(symbol) || seen.has(symbol)) continue;

				const mentions = count(row.mentions);
				if (mentions === undefined) continue;

				seen.add(symbol);
				rows.push({ symbol, mentions, upvotes: count(row.upvotes) ?? 0 });
			}
		}

		return rows;
	});
}
