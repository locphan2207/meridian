/**
 * `GET /api/plus` — the terms, the same answer for everyone.
 *
 * `billable` only, for now: the prices are read from Stripe's own price
 * objects by #358, and the launch offer is #366's. Both fields exist on
 * `ApiPlusTerms` already and are absent until then — absent, never a
 * placeholder figure.
 */

import type { ApiPlusTerms } from '$lib/data/api';
import { billable } from './config';

export function plusTerms(): ApiPlusTerms {
	return { billable: billable() };
}
