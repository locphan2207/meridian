/**
 * `POST /api/billing/checkout` — start a subscription.
 *
 * Answers a URL rather than redirecting, because the caller is `fetch` from a
 * client-rendered page: a 303 here would be followed by the fetch and land the
 * Stripe page inside a promise nobody can show. The browser navigates itself.
 *
 * Nothing is granted here. The response says where to pay, and only a signed
 * webhook can turn a payment into access — see `lib/server/billing/index.ts`.
 */

import type { ApiRedirect } from '$lib/data/api';
import { privateJson } from '$lib/server/accounts';
import { billingFailure, startCheckout } from '$lib/server/billing';
import { billable } from '$lib/server/billing/config';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	// A deployment that sells nothing has no checkout, and an endpoint that
	// cannot do anything should not pretend to exist.
	if (!billable()) return new Response(null, { status: 404 });

	try {
		return privateJson((await startCheckout(event.locals.session)) satisfies ApiRedirect);
	} catch (e) {
		return billingFailure(e);
	}
};
