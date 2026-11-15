/**
 * What a Nasdaq envelope with no `data` is saying: that there is nothing, or
 * that the feed failed.
 *
 * `api.nasdaq.com` wraps every answer in `{ data, status }` and reports both
 * of those as HTTP 200 with `data: null`. They differ only in `status`:
 *
 * - **No such listing**: `rCode: 400`, `{ code: 1001, errorMessage: "Symbol
 *   not exists." }`. This is also how a listing answers under the wrong asset
 *   class — NVDA asked as an `etf`, SPY as a `stocks`, measured 15 November
 *   2026 — which is what `assetClass()` probes on.
 * - **The vendor behind the page failed**: `rCode: 200`, `{ code: 3004,
 *   errorMessage: "Error while calling vendor" }`. From about 23:30 UTC on 14
 *   November 2026 every `/info`, `/summary`, `/watchlist` and `rs` chart read
 *   answered this for NVDA, AAPL, MSFT, JPM and SPY, under their right class,
 *   while `/historical` answered normally. Read as "nothing", it made
 *   `assetClass()` cache "no such listing" for a day and `/api/company` a 404
 *   for every symbol.
 *
 * The words decide before the code: on 20 October 2026 the batch quote sent
 * the vendor fault under code 1001 (`sources/nasdaq.test.ts`).
 *
 * A failure is not an absence, so the second is a `fault` in Nasdaq's own
 * words, which `get` throws as a 502. The class check runs before the vendor
 * is called — the wrong class answers 1001 while the right one answers 3004 —
 * so a fault still says the listing exists under the class asked
 * (`assetClass()` reads it so). Any other `data: null` stays an absence, as it always read.
 */

export interface EnvelopeStatus {
	rCode?: number;
	bCodeMessage?: { code?: number; errorMessage?: string }[] | null;
}

export type EnvelopeVerdict =
	| { kind: 'data' }
	| { kind: 'absent' }
	| { kind: 'fault'; message: string };

/** Nasdaq's "Symbol not exists." */
const NO_SUCH_SYMBOL = 1001;
/** Nasdaq's "Error while calling vendor." */
const VENDOR_FAULT = 3004;

export function envelopeVerdict(body: { data?: unknown; status?: EnvelopeStatus | null } | null): EnvelopeVerdict {
	if (body?.data !== null && body?.data !== undefined) return { kind: 'data' };

	const messages = body?.status?.bCodeMessage ?? [];
	const rCode = body?.status?.rCode;

	// The words before the code: on 20 October 2026 the batch quote sent
	// "Error while calling vendor" under code 1001, the code that otherwise
	// means "Symbol not exists.", so a code alone cannot call it absent.
	const fault =
		messages.find((m) => /vendor/i.test(m.errorMessage ?? '')) ??
		messages.find((m) => m.code === VENDOR_FAULT && !/symbol not exists/i.test(m.errorMessage ?? ''));
	if (fault) return { kind: 'fault', message: `Nasdaq: ${fault.errorMessage ?? `code ${fault.code}`}` };

	if (messages.some((m) => m.code === NO_SUCH_SYMBOL || /symbol not exists/i.test(m.errorMessage ?? ''))) {
		return { kind: 'absent' };
	}

	if (rCode !== undefined && rCode >= 500) {
		const said = messages.map((m) => m.errorMessage).find(Boolean);
		return { kind: 'fault', message: said ? `Nasdaq: ${said}` : `Nasdaq answered rCode ${rCode} with no data` };
	}

	return { kind: 'absent' };
}
