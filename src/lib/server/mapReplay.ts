/**
 * The market map's replay, composed: which stored sessions can be replayed,
 * and one of them as frames (`design/heatmap-replay.md`, tasks A and C).
 *
 * Nothing here reads an upstream for prices. The frames are the sessions the
 * intraday collection already stores for `5D` (`server/intraday.ts`), read as
 * the newest six — the same window `5D` reads — and held ten minutes; the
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
import type { SessionPack } from '$lib/domain/intraday';
import { replayOf, replayable, sessionEntries, type ReplaySource, type SessionBase } from '$lib/domain/mapReplay';
import { cached } from './cache';
import { intradayHistory } from './history/drivers';
import { UpstreamError } from './http';
import { sp500 } from './sources/ssga';

/** The sessions `5D` reads, and the ones replay offers (decision 2). */
const READ_SESSIONS = 6;
/** Sessions change once a day; ten minutes, as `5D` holds them. */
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

/**
 * The bases a stored session carries, as `"AAPL 349.51 344.17"` rows: symbol,
 * previous close, close. Read defensively, as `unpackSession` reads rows — a
 * row that does not parse is a name without a base, drawn uncoloured.
 */
function basesOf(pack: SessionPack): Record<string, SessionBase> {
	const raw = (pack as SessionPack & { bases?: unknown }).bases;
	const out: Record<string, SessionBase> = {};
	if (Array.isArray(raw)) {
		for (const row of raw) {
			if (typeof row !== 'string') continue;
			const [symbol, previous, close, ...rest] = row.split(' ');
			const p = Number(previous);
			const c = Number(close);
			if (symbol && !rest.length && p > 0 && c > 0) out[symbol] = { previous: p, close: c };
		}
	} else if (raw && typeof raw === 'object') {
		for (const [symbol, b] of Object.entries(raw as Record<string, unknown>)) {
			const base = b as Partial<SessionBase>;
			if (Number(base?.previous) > 0 && Number(base?.close) > 0) {
				out[symbol] = { previous: Number(base.previous), close: Number(base.close) };
			}
		}
	}
	return out;
}

const sourceOf = (pack: SessionPack): ReplaySource => ({
	date: pack.date,
	closeMinute: pack.closeMinute,
	rows: pack.rows,
	bases: basesOf(pack),
	collectedAt: pack.collectedAt
});

/** A store failure as a gateway failure, in the store's own words. */
function storeFailure(e: unknown): never {
	if (e instanceof UpstreamError) throw e;
	throw new UpstreamError(intradayHistory().name, 502, e instanceof Error ? e.message : String(e));
}

async function latest(): Promise<ReplaySource[]> {
	return cached('mapReplay:latest', { ttl: READ_TTL_MS }, async () => {
		const packs = await intradayHistory().latest(READ_SESSIONS).catch(storeFailure);
		return packs.map(sourceOf);
	});
}

/** The sessions the map can replay, newest first. */
export async function sessions(): Promise<ApiMapSessions> {
	const store = intradayHistory();
	return { durable: store.durable, sessions: sessionEntries(await latest()) };
}

/** One stored session as frames over today's membership. */
export async function replay(date: string): Promise<ApiMapReplay> {
	const store = intradayHistory();
	const source = (await latest()).find((s) => s.date === date);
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
