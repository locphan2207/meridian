/**
 * Intraday sessions in the process, for development and tests.
 *
 * Gone when the process stops, and allowed to be — see `ports.ts`. It merges
 * exactly as the Firestore driver does (both call `mergeSession` and
 * `noteRecent` in `domain/intraday.ts`), and it reports `durable: false`, so a
 * fresh clone's `5D` is the daily fallback labelled as a deployment that does
 * not keep intraday history — even after an ingest has been run by hand, since
 * one process's memory is not history.
 */

import {
	mergeSession,
	noteRecent,
	packSession,
	readableSession,
	type RecentRequest,
	type SessionPack
} from '$lib/domain/intraday';
import type { IntradayHistory } from './ports';

export function memoryIntraday(): IntradayHistory {
	const sessions = new Map<string, SessionPack>();
	let recent: RecentRequest[] = [];

	return {
		name: 'memory',
		durable: false,

		async latest(limit) {
			const now = Date.now();
			return [...sessions.values()]
				.filter((p) => readableSession(p, now))
				.sort((a, b) => (a.date < b.date ? 1 : -1))
				.slice(0, limit)
				.map((p) => structuredClone(p));
		},

		async session(date) {
			const p = sessions.get(date);
			return p ? structuredClone(p) : null;
		},

		async mergeSession(pack) {
			const merged = mergeSession(sessions.get(pack.date) ?? null, structuredClone(pack));
			sessions.set(pack.date, merged);
			// The TTL Firestore would apply, applied on write.
			const now = Date.now();
			for (const [date, p] of sessions) if (!readableSession(p, now)) sessions.delete(date);
			return {
				pack: structuredClone(merged),
				bytes: Buffer.byteLength(JSON.stringify(packSession(merged)))
			};
		},

		async recent() {
			return structuredClone(recent);
		},

		async noteRecent(incoming, today) {
			recent = noteRecent(recent, incoming, today);
		}
	};
}
