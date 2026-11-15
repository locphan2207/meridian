/**
 * One symbol's read, for the watchlist rail — composed from the reads the
 * terminal already makes for an open symbol, and nothing else.
 *
 * It carries the band's sentence too, in its parts, for the sign-in screen's
 * live card (#207) — `readFor`'s own words, never re-worded here.
 *
 * The band computes its read in the browser from five stores: the company
 * record, a year of daily bars, the crowd, the ownership record and the
 * earnings history. This calls the five functions those stores' routes call —
 * the same `cached` keys, so a rail row and an open terminal on the same name
 * share one upstream read, single-flighted across every tab and every user —
 * and hands them to `readFor`, the function the page builds the band with. No
 * cache of its own: the inputs are cached at their own cadences and the checks
 * over them cost microseconds, so a cache here could only hold a verdict
 * longer than the inputs behind it.
 *
 * Nothing here is gated. The options check reads `company.positioning`, which
 * `/api/company` serves every caller; the chain the paywall guards is a
 * different read this does not make. So a free account's rail shows what its
 * band shows, and the response can be `public`.
 *
 * ## Degrading
 *
 * Settled, not chained, as everywhere else. A read that fails leaves its
 * checks absent — which is what the band draws when the same read fails in the
 * browser — and is named in `partial`, which shortens how long the answer is
 * held. When every read failed there is nothing honest to draw, so it throws
 * with the first one's status rather than answering eleven absent cells.
 * `null` is the company record's "nobody has heard of this symbol".
 */

import type { ApiSignalRead } from '$lib/data/api';
import { emptyView, withCompany } from '$lib/data/view';
import type { Failure } from '$lib/domain/failure';
import { meterOf, readFor } from '$lib/domain/signalRead';
import { bars, company, earningsHistory } from './market';
import { ownership } from './ownership';
import { crowd } from './sources/stocktwits';

const READS = ['company', 'bars', 'crowd', 'ownership', 'earnings'] as const;

export async function signalRead(symbol: string): Promise<ApiSignalRead | null> {
	const sym = symbol.toUpperCase();

	const settled = await Promise.allSettled([
		company(sym),
		// `1Y` is the range `bars.daily` reads — see `state/bars.svelte.ts`.
		bars(sym, '1Y'),
		crowd(sym),
		ownership(sym),
		earningsHistory(sym)
	]);
	const [recordRes, dailyRes, crowdRes, ownershipRes, earningsRes] = settled;

	if (settled.every((r) => r.status === 'rejected')) {
		throw (recordRes as PromiseRejectedResult).reason;
	}
	if (recordRes.status === 'fulfilled' && recordRes.value === null) return null;

	const value = <T>(r: PromiseSettledResult<T | null>): T | undefined =>
		r.status === 'fulfilled' ? (r.value ?? undefined) : undefined;
	const failure = (r: PromiseSettledResult<unknown>): Failure | undefined =>
		r.status === 'rejected'
			? { message: r.reason instanceof Error ? r.reason.message : String(r.reason) }
			: undefined;

	const record = value(recordRes);
	const view = record ? withCompany(emptyView(sym), record) : emptyView(sym);

	const r = readFor(view, {
		daily: value(dailyRes),
		crowd: value(crowdRes),
		ownership: value(ownershipRes),
		ownershipFailure: failure(ownershipRes),
		earnings: value(earningsRes),
		earningsFailure: failure(earningsRes)
	});

	const partial = [
		...settled.flatMap((s, i) => (s.status === 'rejected' ? [READS[i]] : [])),
		...(record?.partial ?? []).map((p) => `company/${p}`),
		...(value(ownershipRes)?.partial ?? []).map((p) => `ownership/${p}`)
	];

	// The sentence and its parts are `readFor`'s own, copied: the sign-in card
	// draws what the band draws (#207), so nothing here words it again.
	return {
		symbol: sym,
		...meterOf(r),
		sentence: r.sentence,
		parts: r.parts.map((p) => ({ ...p })),
		partial,
		at: Date.now()
	};
}
