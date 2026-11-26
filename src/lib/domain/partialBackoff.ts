/**
 * How long a partial read waits before the rail asks for it again.
 *
 * A read with a failed input is asked again sooner than a complete one, since
 * a one-off upstream blip should heal within about a minute. But an outage
 * that lasts (Nasdaq refusing our server answers every company `partial:
 * ['chain']`) must not be asked for every row every minute: each further
 * consecutive partial answer for the same name doubles the wait, up to the
 * complete read's own TTL. A complete answer resets the count to zero.
 */

/** The wait after a name's first partial answer. */
export const PARTIAL_BASE_MS = 60_000;

/**
 * The wait before re-asking, given how many consecutive partial answers the
 * name has had (1 = the first). Doubles each time, capped at `capMs`.
 * Zero or fewer partials is no backoff: the base wait is returned.
 */
export function partialRetryDelay(partials: number, capMs: number): number {
	const n = Math.max(1, Math.floor(partials));
	// Past 30 doublings the cap has long since won; avoid an enormous shift.
	return Math.min(capMs, PARTIAL_BASE_MS * 2 ** Math.min(n - 1, 30));
}
