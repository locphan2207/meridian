/**
 * The browser's read of `GET /api/plus` — Meridian Plus's terms, the same for
 * everyone (`design/plus.md` §1). One function, for `state/plus.svelte.ts`.
 *
 * A failure throws `NotOk` with the route's own sentence, as the market reads
 * in `meridian.ts` do, so the `Resource` holding it records the status.
 */

import { API, isApiError, type ApiPlusTerms, type ApiRedirect } from './api';
import { call } from './account';
import { NotOk } from './meridian';
import { previewInit } from './preview';

export async function plusTerms(signal?: AbortSignal): Promise<ApiPlusTerms> {
	const response = await fetch(API.plus(), previewInit(signal));
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		throw new NotOk(isApiError(body) ? body.error : `${response.status} ${response.statusText}`, response.status);
	}
	return (await response.json()) as ApiPlusTerms;
}

/**
 * `POST /api/billing/checkout` — the Stripe Checkout URL for the chosen
 * period, opening on the account's customer (#358). The upgrade sheet's one
 * write; the browser follows the URL itself. An `ApiError` carries the
 * route's own sentence (`409` for an account that already has Plus).
 */
export const startCheckout = (interval: 'month' | 'year', returnTo: string) =>
	call<ApiRedirect>(API.checkout(), {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ interval, returnTo })
	});
