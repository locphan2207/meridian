/**
 * What Cboe's delayed-quotes feed answered: a chain, no chain, or a failure.
 *
 * The feed is static files per options root, so a name with no listed
 * options has no file, and the object store behind the CDN answers a missing
 * key `403` with its own XML — `<Error><Code>AccessDenied</Code>…` — rather
 * than `404` (as `cdn-api.cboe.com/robots.txt`, a key that is not there,
 * still answered on 20 November 2026). So "403 means no options" was true
 * for as long as nothing else answered 403, and `server/chain.ts` read every
 * 403 that way.
 *
 * It stopped being true on or before 20 November 2026. `cdn.cboe.com` now
 * answers `307` to `cdn-api.cboe.com`, and Cloudflare in front of that
 * answered a cloud container — for AAPL, SPY, `_SPX` and an unknown root
 * alike — `403` with its "Sorry, you have been blocked" page; production's
 * 404 for AAPL that day is the same answer read the old way. Read as "no
 * options", it took the chain off every name as a 404, cached as absent, and
 * the tab said the name had no options. A missing file and a refused address share a
 * status; only the body tells them apart.
 *
 * So "none" is narrow and named: a `404`, or a `403` whose body is the object
 * store's own error. Everything else — Cloudflare's page, an empty body, a
 * page nobody has seen yet — is a failure, which keeps its words and is
 * drawn as the tab's error panel (CLAUDE.md, "A failure keeps its status").
 *
 * The body is checked the same way. A `200` whose JSON has no `data` object,
 * or whose `options` is not a list, is not "Cboe has no record" but a shape
 * this code does not know — a failure, never cached as an absent chain.
 */

/** The object store's own error document: a key that is not there. */
const STORE_ERROR = /<Error>\s*<Code>\s*(AccessDenied|NoSuchKey)\s*<\/Code>/i;

/**
 * A non-OK answer to `options/{root}.json` or `quotes/{root}.json`: `none`
 * when it says the root has no file, `failed` for anything else.
 */
export function cboeRefusal(status: number, body: string | undefined): 'none' | 'failed' {
	if (status === 404) return 'none';
	if (status === 403 && body !== undefined && STORE_ERROR.test(body)) return 'none';
	return 'failed';
}

/**
 * Whether a `200`'s parsed body is the shape the feed has always sent:
 * `{ data: { … } }`, and for the chain `data.options` a list when present.
 * Anything else is `unrecognised`, which the source throws as a 502.
 */
export function cboeShape(body: unknown, kind: 'quote' | 'chain'): 'known' | 'unrecognised' {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return 'unrecognised';
	const data = (body as { data?: unknown }).data;
	if (!data || typeof data !== 'object' || Array.isArray(data)) return 'unrecognised';
	if (kind === 'chain') {
		const options = (data as { options?: unknown }).options;
		if (options !== undefined && !Array.isArray(options)) return 'unrecognised';
	}
	return 'known';
}
