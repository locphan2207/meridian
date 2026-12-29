/**
 * In-memory daily metrics store for `npm run dev` and Vitest.
 *
 * Uses the same pure `mergeDailyDelta` reducer as the Firestore driver and
 * returns cloned documents on read so callers cannot mutate stored state.
 */

import {
	emptyDailyMetrics,
	mergeDailyDelta,
	type DailyMetricsDoc
} from '$lib/domain/metrics';
import type { MetricsStore } from './ports';

function clone(doc: DailyMetricsDoc): DailyMetricsDoc {
	const copy: DailyMetricsDoc = {
		date: doc.date,
		counts: { ...doc.counts },
		symbols: { ...doc.symbols },
		uniqueVisitors: doc.uniqueVisitors,
		uniqueUsers: doc.uniqueUsers,
		updatedAt: doc.updatedAt
	};
	if (doc.visitorHashes !== undefined) copy.visitorHashes = [...doc.visitorHashes];
	if (doc.userHashes !== undefined) copy.userHashes = [...doc.userHashes];
	if (doc.emailedAt !== undefined) copy.emailedAt = doc.emailedAt;
	return copy;
}

export function memoryMetricsStore(): MetricsStore {
	const days = new Map<string, DailyMetricsDoc>();

	return {
		name: 'memory',
		durable: false,

		async mergeDelta(date, delta, updatedAt) {
			const merged = mergeDailyDelta(days.get(date) ?? null, date, delta, updatedAt);
			days.set(date, merged);
		},

		async getDay(date) {
			const doc = days.get(date);
			return doc ? clone(doc) : null;
		},

		async getDays(dates) {
			const result = new Map<string, DailyMetricsDoc>();
			for (const date of dates) {
				if (result.has(date)) continue;
				const doc = days.get(date);
				if (doc) result.set(date, clone(doc));
			}
			return result;
		},

		async markEmailed(date, at) {
			const existing = days.get(date) ?? emptyDailyMetrics(date, at);
			days.set(date, {
				...clone(existing),
				updatedAt: at,
				emailedAt: at
			});
		}
	};
}
