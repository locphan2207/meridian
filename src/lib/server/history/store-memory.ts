/**
 * Chatter history in the process, for development and tests.
 *
 * Everything here dies with the process, and unlike the accounts equivalent
 * that is an accepted state rather than a refused one — see the docblock on
 * `ports.ts`. What it buys is that `npm run dev` and `npm test` exercise the
 * real ingest path, the real packing and the real series maths with no Google
 * Cloud project anywhere, which is the property the market half of this app has
 * always had and the reason a fresh clone of it runs.
 *
 * It is not a stub. The trimming, the hour-keyed overwrite and the prune bound
 * all behave exactly as the Firestore driver does, because a development
 * environment where re-ingesting an hour silently doubles a series would teach
 * the wrong thing about production.
 */

import {
	appendPoint,
	hourBucket,
	hourKey,
	SERIES_HOURS,
	type SocialPoint,
	type SocialSnapshot
} from '$lib/domain/social';
import type { SocialHistory, StoredSeries } from './ports';

/** Matches the Firestore driver's bound, for the same reason it has one. */
const PRUNE_LIMIT = 200;

export function memoryHistory(): SocialHistory {
	const snapshots = new Map<string, SocialSnapshot>();
	const series = new Map<string, SocialPoint[]>();

	return {
		name: 'memory',
		durable: false,

		async latest() {
			// Keys are sortable ISO hours, so the newest is the last one in order.
			// The same property the Firestore driver relies on for its query.
			const keys = [...snapshots.keys()].sort();
			const newest = keys[keys.length - 1];
			return newest ? (snapshots.get(newest) ?? null) : null;
		},

		async putSnapshot(snapshot) {
			snapshots.set(hourKey(snapshot.at), { ...snapshot, at: hourBucket(snapshot.at) });
		},

		async series(symbol): Promise<StoredSeries> {
			const key = symbol.toUpperCase();
			return { symbol: key, points: [...(series.get(key) ?? [])] };
		},

		async putPoints(at, rows) {
			for (const { symbol, point } of rows) {
				const key = symbol.toUpperCase();
				series.set(
					key,
					appendPoint(series.get(key) ?? [], { ...point, at: hourBucket(at) }, SERIES_HOURS)
				);
			}
		},

		async prune(before) {
			const cutoff = hourKey(before);
			let dropped = 0;

			for (const key of [...snapshots.keys()].sort()) {
				if (key >= cutoff || dropped >= PRUNE_LIMIT) break;
				snapshots.delete(key);
				dropped++;
			}

			return dropped;
		}
	};
}
