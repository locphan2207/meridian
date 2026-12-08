/**
 * `POST /api/billing/portal` — where a card is changed and a plan is cancelled.
 *
 * Stripe's hosted Customer Portal, which is why this app has no billing screen,
 * no invoice list and no card form of its own. Everything behind this URL is a
 * page Stripe renders and PCI-scopes, and the alternative — rebuilding it here —
 * would mean this repository handling card details to show someone a receipt.
 *
 * Optional body `{ flow: 'payment_method_update' }` opens it on adding a card
 * (the trial's "Keep Plus", a past-due renewal); any other `flow` is a 422.
 * It returns to Account › Plan & billing (`/account#billing`).
 *
 * `POST` rather than `GET` for a read-shaped thing, because it is not one: each
 * call mints a single-use session at Stripe. A `GET` would be prefetched by a
 * browser and burnt before anyone clicked.
 */

import type { ApiRedirect } from '$lib/data/api';
import { privateJson, readBody } from '$lib/server/accounts';
import { billingFailure, openPortal } from '$lib/server/billing';
import { billable } from '$lib/server/billing/config';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	if (!billable()) return new Response(null, { status: 404 });

	try {
		// The body is optional: no body is no flow, and one that is sent is read
		// as JSON like every other mutation's.
		const body = event.request.headers.has('content-type')
			? await readBody<{ flow?: unknown }>(event.request)
			: {};
		return privateJson((await openPortal(event.locals.session, body)) satisfies ApiRedirect);
	} catch (e) {
		return billingFailure(e);
	}
};
