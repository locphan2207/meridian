/**
 * The market map's replay, composed: which stored sessions can be replayed,
 * and one of them as frames (`design/heatmap-replay.md`, tasks A and C).
 *
 * Nothing here reads an upstream for prices. The frames are the sessions the
 * intraday collection already stores for `5D` (`server/intraday.ts`): the
 * newest six packs `5D` already holds in `cache.ts` (decision 2); the
 * membership is State Street's, which the map already reads and `cache.ts`
 * already holds. What a replay costs is two requests from the page and no
 * upstream request at all.
 *
 * - **A session without bases is not offered.** The previous close and the
 *   close each frame is measured from are stamped at ingest; a session stored
 *   before that has neither and would end on a frame that disagrees with the
 *   map (`domain/mapReplay.ts`).
 * - **Missing is counted against today's membership**, never read from the
 *   stored gaps.
 * - **A store that does not answer is a 502 in its own words**, never an
 *   empty list or an empty replay; a date with nothing stored is a 404 in
 *   ours (`MissingSession`).
 */

import type { ApiMapReplay, ApiMapSessions } from '$lib/data/api';
import { basesOf, type SessionPack } from '$lib/domain/intraday';
import { replayOf, replayable, sessionEntries, type ReplaySource } from '$lib/domain/mapReplay';
import { cached } from './cache';
import { intradayHistory } from './history/drivers';
import { latest } from './intraday';
import { UpstreamError } from './http';
import { sp500 } from './sources/ssga';

/** A derived replay is held as long as the packs it came from. */
const READ_TTL_MS = 10 * 60_000;
/** The edge holds a body five minutes: shorter than the server's ten. */
export const EDGE_MAX_AGE = 300;

/** A well-formed date with no stored session: a 404, in our words. */
export class MissingSession extends Error {
	constructor(readonly date: string) {
		super(`no stored session for ${date}`);
		this.name = 'MissingSession';
	}
}

const sourceOf = (pack: SessionPack): ReplaySource => ({
	date: pack.date,
	closeMinute: pack.closeMinute,
	rows: pack.rows,
	bases: Object.fromEntries(basesOf(pack)),
	collectedAt: pack.collectedAt
});

/** A store failure as a gateway failure, in the store's own words. */
function storeFailure(e: unknown): never {
	if (e instanceof UpstreamError) throw e;
	throw new UpstreamError(intradayHistory().name, 502, e instanceof Error ? e.message : String(e));
}

/**
 * The packs `5D` already holds (`intraday.latest`, keyed by the ingest's
 * read version, so a new session is offered as soon as it is written), as
 * replay sources. No read of its own.
 */
async function sources(): Promise<ReplaySource[]> {
	const packs = await latest().catch(storeFailure);
	return packs.map(sourceOf);
}

/** The sessions the map can replay, newest first. */
export async function sessions(): Promise<ApiMapSessions> {
	const store = intradayHistory();
	return { durable: store.durable, sessions: sessionEntries(await sources()) };
}

/** One stored session as frames over today's membership. */
export async function replay(date: string): Promise<ApiMapReplay> {
	const store = intradayHistory();
	const source = (await sources()).find((s) => s.date === date);
	if (!source || !replayable(source)) throw new MissingSession(date);

	return cached(`mapReplay:${date}:${source.collectedAt}`, { ttl: READ_TTL_MS }, async () => {
		const membership = await sp500();
		return replayOf(
			source,
			membership.members.map((m) => m.symbol),
			store.durable
		);
	});
}
