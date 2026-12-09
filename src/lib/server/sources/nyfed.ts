/**
 * markets.newyorkfed.org — the policy rate, from the desk that sets it.
 *
 * The Federal Reserve Bank of New York publishes the reference rates as open
 * JSON with no key and no account, and `EFFR` carries `targetRateFrom` and
 * `targetRateTo` — the FOMC's target range, straight from the institution that
 * operates it. That is worth a source module of its own: every other way of
 * getting the current target band involves reading it off a press release or
 * hard-coding it, and a hard-coded policy rate is wrong within a quarter and
 * silently wrong at that.
 *
 * `SOFR` comes back in the same read, so it costs nothing to carry. Between
 * them they answer where the rate is set and where money is actually trading,
 * which are not the same number and occasionally diverge in a way worth seeing.
 *
 * Half an hour. These are published once a day, in the morning, for the
 * previous session — so a shorter TTL would spend requests to be handed the
 * same figure, and a longer one would delay the daily print past when a reader
 * would notice it.
 */

import type { RangeDay } from '$lib/domain/macro';
import { cached } from '../cache';
import { upstream } from '../http';

const LATEST = 'https://markets.newyorkfed.org/api/rates/all/latest.json';

/**
 * The last 500 published EFFR days — about two years, ~140 KB — for the
 * day the current target range was set (#361, `rangeSince` in
 * `domain/macro.ts`). A range held longer than that is not dated, and the
 * card says "Effective" instead.
 */
const HISTORY = 'https://markets.newyorkfed.org/api/rates/unsecured/effr/last/500.json';

const TTL_MS = 30 * 60_000;
const SWR_MS = 6 * 60 * 60_000;

interface RefRate {
	effectiveDate?: string;
	type?: string;
	percentRate?: number;
	targetRateFrom?: number;
	targetRateTo?: number;
	volumeInBillions?: number;
}

interface Body {
	refRates?: RefRate[];
}

/** Where policy is set, and where cash is trading. */
export interface PolicyRates {
	/** Lower bound of the FOMC's target range, in percent. */
	targetLow?: number;
	/** Upper bound of the FOMC's target range, in percent. */
	targetHigh?: number;
	/** Effective federal funds rate, in percent. */
	effr?: number;
	/** Secured overnight financing rate, in percent. */
	sofr?: number;
	/**
	 * The session these rates are effective for, `YYYY-MM-DD`.
	 *
	 * Carried because it is always a day or so behind — these are published the
	 * morning after — and a panel that showed an overnight rate without saying
	 * which night would be claiming it was current.
	 */
	effectiveDate?: string;
	/**
	 * The first day of the current target range, `YYYY-MM-DD`. Not read
	 * here: `server/macro.ts` adds it from `rangeHistory` (#361).
	 */
	rangeSince?: string;
}

/**
 * The latest reference rates.
 *
 * Every field is optional and a missing one stays missing. The endpoint returns
 * six rate types and there is no guarantee which are present on a given
 * morning; a band that failed to arrive must render as an em dash rather than
 * as zero, which would read as a policy rate of nothing.
 */
export async function policyRates(): Promise<PolicyRates> {
	return cached('nyfed:rates', { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const body = await upstream<Body>(LATEST, { source: 'nyfed/rates' });
		const rates = body?.refRates ?? [];

		const of = (type: string) => rates.find((r) => r.type?.toUpperCase() === type);
		const effr = of('EFFR');
		const sofr = of('SOFR');

		return {
			targetLow: effr?.targetRateFrom,
			targetHigh: effr?.targetRateTo,
			effr: effr?.percentRate,
			sofr: sofr?.percentRate,
			effectiveDate: effr?.effectiveDate ?? sofr?.effectiveDate
		};
	});
}

/**
 * The target range on each published day, newest first as the desk lists
 * them. A row without both bounds keeps them absent — `rangeSince` reads
 * that as a day it cannot vouch for, never as a change.
 *
 * The same half hour as the latest rates, so the two cannot disagree for
 * long after a decision: until the history carries the new range,
 * `rangeSince` sees its newest day differ and answers nothing.
 */
export async function rangeHistory(): Promise<RangeDay[]> {
	return cached('nyfed:effr-history', { ttl: TTL_MS, staleWhileRevalidate: SWR_MS }, async () => {
		const body = await upstream<Body>(HISTORY, { source: 'nyfed/effr-history' });
		return (body?.refRates ?? [])
			.filter((r) => r.type?.toUpperCase() === 'EFFR' && typeof r.effectiveDate === 'string')
			.map((r) => ({ date: r.effectiveDate as string, low: r.targetRateFrom, high: r.targetRateTo }));
	});
}
