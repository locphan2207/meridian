/**
 * `GET /api/plus` — the terms, the same answer for everyone.
 *
 * `billable`, and the two prices read from Stripe's own price objects
 * (`GET /v1/prices/{id}`, held an hour in `cache.ts`; the memory driver
 * answers USD 200 / 2000) — because Stripe is what publishes the amount it
 * charges. A failed read leaves `prices` out, never a figure typed here. The
 * launch offer is #366's; the field exists on `ApiPlusTerms` and is absent
 * until then.
 */

import type { ApiPlusTerms } from '$lib/data/api';
import { billable } from './config';
import { plusPrices } from './index';

export async function plusTerms(): Promise<ApiPlusTerms> {
	const terms: ApiPlusTerms = { billable: billable() };
	const prices = await plusPrices();
	if (prices) terms.prices = prices;
	return terms;
}
