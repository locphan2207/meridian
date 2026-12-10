/**
 * How every `/api` route answers.
 *
 * The routes are thin on purpose — parse, call one composition function, hand
 * back JSON — so the two things they all need are here rather than repeated
 * eight times: a cache header that matches the TTL the data actually has, and
 * an error shape the UI can read a sentence out of.
 *
 * `s-maxage` is set from the same number the server-side cache uses, so a CDN
 * or a browser can't hold a quote longer than the process would. The
 * `stale-while-revalidate` half is what keeps a redeploy or a cold cache from
 * showing anyone a spinner.
 */

import { json } from '@sveltejs/kit';
import { UpstreamError } from './http';

interface CacheSpec {
	/** Seconds the response is fresh. */
	maxAge: number;
	/** Seconds a stale response may still be served while revalidating. */
	swr?: number;
	/**
	 * Set on anything behind the paywall while billing is on (`gatedCache` in
	 * `server/billing`).
	 *
	 * A gated route answers different things to different callers, so its
	 * response must never reach a shared cache. `public` on `/api/ownership`
	 * would let a CDN take one Plus reader's whole register and hand it to the
	 * next free reader, or a free reader's slice to a subscriber — a paywall
	 * defeated by a cache header rather than by an attack.
	 *
	 * The cost is only the *edge* cache. `lib/server/cache.ts` still holds the
	 * upstream read and still single-flights it across every open tab, so the
	 * request budget this project cares about is untouched; what is lost is a
	 * CDN hop the gated routes were never entitled to.
	 */
	private?: boolean;
	/**
	 * `false`: `private, no-store` — kept by no cache at all, the browser's
	 * included. Only the owner's preview of Plus sets it (`gatedCache`,
	 * `/api/plus`): its body is a cookie's choice and changes at a click.
	 */
	store?: false;
}

export function ok<T>(data: T, cache: CacheSpec): Response {
	if (cache.store === false) return json(data, { headers: { 'Cache-Control': 'private, no-store' } });
	const scope = cache.private ? 'private' : 'public';
	return json(data, {
		headers: {
			'Cache-Control': `${scope}, max-age=${cache.maxAge}, stale-while-revalidate=${cache.swr ?? cache.maxAge}`
		}
	});
}

/**
 * An upstream failure, translated.
 *
 * Every `UpstreamError` is our `502`, whatever the upstream answered: its
 * `403`, `429` or `404` is not a `403`, `429` or `404` of ours. The difference
 * matters to the caller — a `404` is "no such thing" and leaves the terminal
 * alone, while a `502` is "the feed is down" and is what draws the panel's
 * error — so an upstream refusing us (Nasdaq's CDN, a gate's cool-down,
 * Cloudflare) must never read as an unknown ticker or as the reader being
 * forbidden. A genuinely absent thing is a `404` only where a route says so
 * with `notFound`, after its composition answered `null`; a source that knows
 * an upstream's `404` means "none" turns it into `null` itself
 * (`sources/sec.ts`, `wikipedia.ts`, `commons.ts`, `stocktwits.ts`).
 *
 * The body keeps the upstream's own words and its own status — `0` when it
 * never answered (DNS, a refused socket, a reset) — so the panel can say who
 * refused and how. Anything that isn't an `UpstreamError` is a bug in our own
 * code, so it becomes a 500 and says so.
 */
export function failed(e: unknown): Response {
	if (e instanceof UpstreamError) {
		return json(
			{ error: e.message, source: e.source, status: e.status },
			{ status: 502, headers: { 'Cache-Control': 'no-store' } }
		);
	}

	return json(
		{ error: e instanceof Error ? e.message : 'unexpected server error' },
		{ status: 500, headers: { 'Cache-Control': 'no-store' } }
	);
}

export function notFound(what: string): Response {
	return json(
		{ error: `${what} not found` },
		// Held briefly: a typo'd ticker shouldn't re-scan every upstream on each
		// keystroke, and a genuinely new listing appearing within a minute is not
		// a case worth optimising for.
		{ status: 404, headers: { 'Cache-Control': 'public, max-age=60' } }
	);
}

/** `?symbols=AAPL,msft , nvda` -> `['AAPL','MSFT','NVDA']`, capped and deduped. */
export function symbolList(raw: string | null, max = 40): string[] {
	if (!raw) return [];
	const seen = new Set<string>();
	for (const part of raw.split(',')) {
		const s = part.trim().toUpperCase();
		// Tickers are letters with at most one dotted or hyphenated class suffix.
		// Anything else is a malformed query rather than a symbol we lack.
		if (s && /^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(s)) seen.add(s);
		if (seen.size >= max) break;
	}
	return [...seen];
}
