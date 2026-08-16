/**
 * Which pair of drivers this process is running on, decided once.
 *
 * The selection is in `config.ts`; this is where it is acted on, and where the
 * one line of startup logging lives. That line matters more than it looks: the
 * difference between "accounts persist" and "accounts vanish at the next
 * restart" is invisible from the outside — sign-up works either way — so the
 * process says which it is rather than leaving it to be discovered.
 */

import { accountsConfig } from './config';
import { gcpIdentity } from './identity-gcp';
import { memoryIdentity } from './identity-memory';
import { firestoreStore } from './store-firestore';
import { memoryStore } from './store-memory';
import type { AccountStore, Identity } from './ports';

export interface Drivers {
	identity: Identity;
	store: AccountStore;
}

let drivers: Drivers | undefined;

export function accounts(): Drivers {
	if (drivers) return drivers;

	const config = accountsConfig();

	drivers =
		config.driver === 'gcp'
			? { identity: gcpIdentity(), store: firestoreStore() }
			: { identity: memoryIdentity(), store: memoryStore() };

	if (config.driver === 'memory') {
		console.warn(
			'[meridian] accounts are in-memory: sign-ups work and are lost when this process stops. ' +
				'Set IDENTITY_PLATFORM_API_KEY and GOOGLE_CLOUD_PROJECT for Identity Platform and Firestore.'
		);
	} else {
		console.info(
			`[meridian] accounts on ${drivers.identity.name} + ${drivers.store.name}, project ${config.projectId}`
		);
	}

	return drivers;
}

/**
 * Test seam: installs a pair directly.
 *
 * Tests use this rather than environment variables so that two suites can each
 * have their own isolated identity and store in the same process, with no reset
 * step between them.
 */
export function setDrivers(next: Drivers | undefined): void {
	drivers = next;
}
