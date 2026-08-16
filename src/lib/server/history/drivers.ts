/**
 * Which history driver this process runs on, decided once.
 *
 * The same shape as `accounts/drivers.ts`, and the same reason for the startup
 * log line: whether chatter history survives a restart is invisible from the
 * outside — the social panel renders either way — so the process says which it
 * is rather than leaving it to be discovered from a chart that never grows past
 * an hour.
 *
 * The difference from accounts is what the memory case *means*. There, memory
 * in production is a refusal. Here it is a supported deployment: no database,
 * no cron, live snapshot only, no history. That is a smaller product, not a
 * broken one, and it is what a fresh clone gets.
 */

import { historyConfig } from './config';
import { firestoreHistory } from './store-firestore';
import { memoryHistory } from './store-memory';
import type { SocialHistory } from './ports';

let store: SocialHistory | undefined;

export function socialHistory(): SocialHistory {
	if (store) return store;

	const config = historyConfig();
	store = config.driver === 'firestore' ? firestoreHistory() : memoryHistory();

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] social history is in-memory: the chatter series resets when this process stops. ' +
				'Set GOOGLE_CLOUD_PROJECT to keep it in Firestore.'
		);
	} else {
		console.info(
			`[meridian] social history on ${store.name}, project ${config.projectId}, ` +
				`${config.retentionDays}d retention`
		);
	}

	return store;
}

/**
 * Test seam: installs a store directly.
 *
 * Tests use this rather than environment variables so two suites can each hold
 * an isolated history in one process with no reset step between them.
 */
export function setSocialHistory(next: SocialHistory | undefined): void {
	store = next;
}
