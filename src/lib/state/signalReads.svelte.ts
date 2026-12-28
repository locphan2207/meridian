import { isLocked } from '$lib/data/api';
import type { ReadInputs } from '$lib/domain/signalRead';
import { bars } from './bars.svelte';
import { company } from './company.svelte';
import { crowd } from './crowd.svelte';
import { earningsHistory } from './earningsHistory.svelte';
import { ownership } from './ownership.svelte';

/**
 * The Signal Read's inputs, in one place.
 *
 * `bandInputs` is what the terminal page hands `readFor`: the daily bars, the
 * crowd, and the Ownership and Earnings tabs' own records, each failure
 * travelling with its record so a feed that is down is never read as a name
 * with no filings or no prints. `bandPending` is the condition the meter and
 * the signal board both wait on.
 */

/** What the band's read is built from, for one symbol. Pure reads. */
export function bandInputs(symbol: string): ReadInputs {
	// A locked ownership answer withholds the Form 4 rows the insider check
	// counts, and carries that check's finding instead, judged on the server
	// over the whole record; the locked earnings answer keeps each print's
	// period, date and EPS, all the Earnings check reads. So the sentence does
	// not change by plan.
	const owned = ownership.answer(symbol);
	return {
		daily: bars.daily(symbol),
		crowd: crowd.get(symbol),
		ownership: owned && !isLocked(owned) ? owned : undefined,
		...(owned && isLocked(owned) ? { insider: owned.insider } : {}),
		ownershipFailure: ownership.failure(symbol),
		earnings: earningsHistory.answer(symbol),
		earningsFailure: earningsHistory.failure(symbol)
	};
}

/**
 * Whether any of the band's five reads is still out.
 *
 * It matters because `checksFor` returns `ABSENT` for a missing input, which
 * is a real verdict for a thinly-covered name and indistinguishable from one
 * that simply has not loaded. Pure — `pending`/`settled` never start a
 * request, so this is safe in a `$derived`.
 */
export function bandPending(symbol: string): boolean {
	return (
		bars.dailyPending(symbol) ||
		!company.get(symbol).settled ||
		!crowd.settled(symbol) ||
		!ownership.settled(symbol) ||
		!earningsHistory.settled(symbol)
	);
}
