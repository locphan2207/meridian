/**
 * Whether a non-OK answer from Stocktwits' symbol stream is Stocktwits saying
 * it has no such symbol.
 *
 * `api.stocktwits.com/api/2/streams/symbol/{SYMBOL}.json` answers a symbol it
 * does not carry `404` with its own JSON — measured 20 November 2026:
 * `{"errors":[{"message":"Symbol not found"}],"response":{"status":404}}`.
 * That is an answer, "nobody here has heard of it", and `/api/crowd` says so
 * with its own 404. Anything else — a 403 or 429 refusal, Cloudflare's page,
 * a 404 that is not Stocktwits' own document — is the feed failing, a 502 in
 * its own words, never read as an unknown name.
 */
export function stocktwitsUnknown(status: number, body: string | undefined): boolean {
	if (status !== 404 || !body) return false;
	try {
		const parsed = JSON.parse(body) as { response?: { status?: unknown } };
		return parsed?.response?.status === 404;
	} catch {
		return false;
	}
}
