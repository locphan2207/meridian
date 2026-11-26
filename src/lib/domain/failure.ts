/**
 * Which of five things a panel is drawing, when a read can fail.
 *
 * Every keyed store answers three questions — what is known, is a request out,
 * has one settled — and for a long time that was taken to be enough. It is not:
 * "settled with nothing" was the only shape a failure could leave behind, so a
 * upstream outage, a paywall refusal and a name with genuinely no listed options
 * all reached the same branch and the same sentence. The reader was told
 * something false about the stock in two cases out of three.
 *
 * So a failure is kept as its own fact, with the status that came with it, and
 * this decides what wins. The order is the whole content:
 *
 * 1. **Data** — something in hand is drawn, even if a refresh behind it failed.
 *    A figure from two minutes ago beats an error panel over a figure.
 * 2. **Pending** — a request is out and nothing is known. A skeleton.
 * 3. **Refused** — a `402`. The server's sentence says what is behind the wall,
 *    and it is a fact about the reader's plan, not about the feed: no Retry,
 *    because retrying cannot change the answer.
 * 4. **Failed** — anything else. The upstream's own words, and a Retry.
 * 5. **None** — settled, no failure, no value. Only this one is an answer
 *    about the name.
 */

/** One read that did not answer, in the words and status it came back with. */
export interface Failure {
	message: string;
	/** The HTTP status, where there was a response at all. */
	status?: number;
}

export type Outcome = 'data' | 'pending' | 'refused' | 'failed' | 'none';

/** `402` is reserved for "a payment is what is missing" — see `requireFeature`. */
export function isRefusal(failure: Failure | undefined): boolean {
	return failure?.status === 402;
}

export function outcome(has: boolean, pending: boolean, failure: Failure | undefined): Outcome {
	if (has) return 'data';
	if (pending) return 'pending';
	if (failure) return isRefusal(failure) ? 'refused' : 'failed';
	return 'none';
}
