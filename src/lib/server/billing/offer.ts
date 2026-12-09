/**
 * The launch offer's switch, read from the environment (#366;
 * `design/plus.md` §5). The rule is `domain/offer.ts`; this reads the two
 * variables once, logs a value it cannot honour, and adds the condition the
 * domain cannot know: the offer runs only while the deployment sells Plus.
 *
 * - `LAUNCH_OFFER=on` runs it; unset or `off` does not; anything else is
 *   logged and off.
 * - `LAUNCH_OFFER_UNTIL=YYYY-MM-DD`, optional: its last day, New York,
 *   inclusive. Not a real date and the whole offer is off, logged.
 *
 * Read per request against the clock, so the offer ends at New York
 * midnight on its last day without a restart. Billing off, there is no
 * offer, whatever the switch says.
 */

import type { ApiPlusTerms } from '$lib/data/api';
import { offerTerms, parseOffer, type OfferConfig } from '$lib/domain/offer';
import { billable } from './config';

let cached: OfferConfig | undefined;

/** The parsed switch, logged once when a set value is not honoured. */
export function offerConfig(): OfferConfig {
	if (cached) return cached;
	cached = parseOffer({
		LAUNCH_OFFER: process.env.LAUNCH_OFFER,
		LAUNCH_OFFER_UNTIL: process.env.LAUNCH_OFFER_UNTIL
	});
	if (cached.problem) console.warn(`[meridian] ${cached.problem}`);
	else if (cached.on && !billable()) console.log('[meridian] LAUNCH_OFFER=on, but billing is off: no offer runs');
	else if (cached.on) console.log(`[meridian] launch offer on${cached.until ? ` through ${cached.until}` : ', no end date'}`);
	return cached;
}

/** `ApiPlusTerms.offer` now: present only while the offer runs and billing sells. */
export function launchOffer(now = Date.now()): ApiPlusTerms['offer'] {
	return offerTerms(offerConfig(), billable(), now);
}

/** Test seam: forgets the parsed switch so a suite can vary the environment. */
export function resetOfferConfig(): void {
	cached = undefined;
}
