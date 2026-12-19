/**
 * Which queued row the rail reads next.
 *
 * The queue is asked in list order, but the open name is the one the reader is
 * looking at, so it goes ahead of everything still waiting. Decided when a turn
 * starts rather than when a row asks, because the open name is not known when
 * the rail first asks (the terminal route syncs the URL into the selection a
 * moment later) and can change while rows wait. A row already on the wire is
 * not in the queue and is never displaced.
 *
 * Returns an index into `queued`, or -1 when nothing is waiting.
 */
export function nextRead(queued: readonly string[], open: string): number {
	if (queued.length === 0) return -1;
	const at = open ? queued.indexOf(open.toUpperCase()) : -1;
	return at === -1 ? 0 : at;
}

/** What the queue's timer does when it fires: nothing, wait, or start one row. */
export type Turn = { kind: 'none' } | { kind: 'hold' } | { kind: 'start'; at: number };

/**
 * The turn the queue takes when its timer fires.
 *
 * `none` when nothing is waiting: a row can be withdrawn after the timer was
 * armed (`droppedReads` — the account's list answering, or a switch to a
 * list, while the queue was held), so the queue the timer finds may be empty.
 * Read as a row, that was `waiting[-1].key`, an uncaught error on the
 * signed-in shell. `hold` while the open name's band is loading and the row
 * that would go is not the open name's own, which shares every read with the
 * band and is exempt. Otherwise `start` the row at `at`, as `nextRead` picks.
 */
export function nextTurn(queued: readonly string[], open: string, bandLoading: boolean): Turn {
	const at = nextRead(queued, open);
	if (at === -1) return { kind: 'none' };
	if (bandLoading && queued[at].toUpperCase() !== open.toUpperCase()) return { kind: 'hold' };
	return { kind: 'start', at };
}

/**
 * Which queued rows the rail no longer lists, and so must not be read.
 *
 * A row waits in the queue until its turn, and the list can change under it:
 * on a signed-in cold load the rail draws the browser's list until `/api/me`
 * answers, then the account's, and switching lists does the same. A row left
 * queued from the list before would still be composed on the server — about
 * fifteen Nasdaq reads for a name nobody can see — and answered into a cache
 * no row draws (the `desk: lists and notes` refetch flake, 16 December 2026:
 * thirteen reads, the eight defaults and the account's eight, five shared).
 * Only queued rows: the one on the wire is not in `queued` and runs out.
 *
 * Case-insensitive, as the queue's keys are upper case and the list's may not
 * be. Returns the keys to drop, in queue order.
 */
export function droppedReads(queued: readonly string[], listed: readonly string[]): string[] {
	const wanted = new Set(listed.map((s) => s.toUpperCase()));
	return queued.filter((key) => !wanted.has(key.toUpperCase()));
}
