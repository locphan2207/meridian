/**
 * Metrics store driver resolution, decided lazily once per process.
 *
 * Follows `history/drivers.ts`: memory is an accepted deployment in dev and
 * tests (no GCP credentials required); production with `GOOGLE_CLOUD_PROJECT`
 * persists to Firestore (`metricsDaily/{YYYY-MM-DD}`).
 */

import { metricsConfig, type MetricsDriver } from './config';
import type { MetricsStore } from './ports';
import { firestoreMetricsStore } from './store-firestore';
import { memoryMetricsStore } from './store-memory';

let store: MetricsStore | undefined;

export function metricsStore(): MetricsStore {
	if (store) return store;

	const config = metricsConfig();
	store = config.driver === 'firestore' ? firestoreMetricsStore() : memoryMetricsStore();

	if (!process.env.VITEST) {
		if (config.driver === 'memory') {
			console.warn(
				'[meridian] daily metrics are in-memory: counts reset when this process stops. ' +
					'Set GOOGLE_CLOUD_PROJECT to persist them in Firestore.'
			);
		} else {
			console.info(
				`[meridian] daily metrics on ${store.name}, project ${config.projectId}, ` +
					`flush every ${Math.round(config.flushMs / 1000)}s`
			);
		}
	}

	return store;
}

/** Active driver name (`firestore` or `memory`). */
export function metricsDriver(): MetricsDriver {
	return store ? store.name : metricsConfig().driver;
}

/** Test seam: installs a custom store or clears the cached driver when passed `null`/`undefined`. */
export function setMetricsStore(next: MetricsStore | null | undefined): void {
	store = next ?? undefined;
}
