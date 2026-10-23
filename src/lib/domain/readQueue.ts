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
