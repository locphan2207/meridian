import { goto } from '$app/navigation';

import type { ApiPlusTerms, PlusFeature } from '$lib/data/api';
import { plusTerms } from '$lib/data/plus';
import { lockAction, marked, plusFeatures, PLANS_HREF } from '$lib/domain/plusLock';
import { Resource } from './resource.svelte';
import { session } from './session.svelte';

/**
 * Meridian Plus as the chrome sees it (#359; `design/plus.md` §1, "Two
 * readers, two jobs").
 *
 * Two things, both for the parts of the screen that have no response of
 * their own to draw from — the PLUS chips beside the nav items and drawer
 * tabs, the phone bar's dots, and the lock card's button:
 *
 * - **`terms`**, `GET /api/plus`, loaded once a session (five minutes'
 *   TTL, the route's own `max-age`) through the shared `Resource`. The
 *   app shell kicks it off; nothing else does.
 * - **`features`**, what the chrome treats as open — the account's own list
 *   signed in, `[]` or everything signed out by `billable`. The rule is
 *   `plusFeatures` in `domain/plusLock.ts`, and it is the only one.
 *
 * Everything here but the load is `$derived`. A panel never reads
 * `features`: it draws from its own answer (`preview`, a `402`, or the
 * whole), so a chip and a panel cannot be made to disagree by this module.
 *
 * **`openSheet(intent)`** is the seam #364 fills with the upgrade sheet.
 * Until then it goes to the plans page, `/plus`, which #363 builds.
 */

const TERMS = 'terms';

/** Why the sheet was opened: the feature whose lock was pressed, or the plans in general. */
export type SheetIntent = PlusFeature | 'plans';

class PlusState {
	#terms = new Resource<ApiPlusTerms>((_, signal) => plusTerms(signal), { ttl: 5 * 60_000 });

	/** `GET /api/plus`, once it has answered. */
	terms = $derived(this.#terms.get(TERMS));

	features = $derived(
		plusFeatures({
			settled: session.settled,
			signedIn: session.signedIn,
			accountFeatures: session.entitlements?.features,
			terms: this.terms
		})
	);

	/** Why the terms read failed, with nothing in hand: the plans page says so, with Retry (#363). */
	termsFailure = $derived(this.terms ? undefined : this.#terms.failure(TERMS)?.message);

	/** The lock card's button for this reader: `unlock`, `trial` or `join`. */
	action = $derived(lockAction(session.signedIn, this.terms));

	/** Idempotent and TTL-gated: safe from an `$effect` on every render. */
	load(): void {
		this.#terms.load(TERMS);
	}

	/** Try the terms again, past the TTL — the plans page's Retry (#363). */
	retryTerms(): void {
		this.#terms.load(TERMS, true);
	}

	/** Whether the chrome marks this feature PLUS — false for an entitled reader. */
	locked(feature: PlusFeature | undefined): boolean {
		return marked(this.features, feature);
	}

	/** The upgrade sheet (#364). Until it exists, the plans page. */
	openSheet(intent: SheetIntent): void {
		void intent;
		void goto(PLANS_HREF);
	}
}

export const plus = new PlusState();
