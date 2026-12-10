/**
 * `GET /api/plus` — the terms, the same answer for everyone.
 *
 * `billable`, and the two prices read from Stripe's own price objects
 * (`GET /v1/prices/{id}`, held an hour in `cache.ts`; the memory driver
 * answers USD 200 / 2000) — because Stripe is what publishes the amount it
 * charges. A failed read leaves `prices` out, never a figure typed here.
 *
 * `offer`, the launch offer (#366), present only while it runs and billing
 * sells — `offer.ts`, from two variables:
 *
 * - `LAUNCH_OFFER` — `on` runs it; unset or `off` does not; anything else is
 *   logged and off.
 * - `LAUNCH_OFFER_UNTIL` — optional, `YYYY-MM-DD`, the offer's last day in
 *   New York, inclusive. Unset: no end date, and no surface says when it
 *   ends. Not a real date: the whole offer is off, logged.
 *
 * Every offer surface — the lock buttons, the sign-up box, the plans page's
 * line, the corner card — reads this field and nothing else.
 */

import type { ApiPlusPreview, ApiPlusTerms } from '$lib/data/api';
import { offerTerms } from '$lib/domain/offer';
import { previewOffer } from '$lib/domain/plusPreview';
import { billable } from './config';
import { plusPrices } from './index';
import { launchOffer } from './offer';
import { MEMORY_AMOUNTS } from './payments-memory';

/**
 * `preview` is a `PLUS_PREVIEW` account's chosen state: the terms as a
 * selling deployment would answer them — billable, the memory driver's
 * amounts (the same $2 and $20 the Stripe prices are set to, typed once in
 * `payments-memory.ts`; no driver is built and nothing is asked of Stripe),
 * and the launch offer as the state chose it rather than as `LAUNCH_OFFER`
 * says.
 */
export async function plusTerms(now = Date.now(), preview?: ApiPlusPreview): Promise<ApiPlusTerms> {
	if (preview) {
		const offer = offerTerms(previewOffer(preview), true, now);
		return {
			billable: true,
			prices: {
				month: { amount: MEMORY_AMOUNTS.month, currency: 'usd' },
				year: { amount: MEMORY_AMOUNTS.year, currency: 'usd' }
			},
			...(offer ? { offer } : {})
		};
	}
	const terms: ApiPlusTerms = { billable: billable() };
	const prices = await plusPrices();
	if (prices) terms.prices = prices;
	const offer = launchOffer(now);
	if (offer) terms.offer = offer;
	return terms;
}
