/**
 * `POST /api/billing/portal` — where a card is changed and a plan is cancelled.
 *
 * Stripe's hosted Customer Portal, which is why this app has no billing screen,
 * no invoice list and no card form of its own. Everything behind this URL is a
 * page Stripe renders and PCI-scopes, and the alternative — rebuilding it here —
 * would mean this repository handling card details to show someone a receipt.
 *
 * `POST` rather than `GET` for a read-shaped thing, because it is not one: each
 * call mints a single-use session at Stripe. A `GET` would be prefetched by a
 * browser and burnt before anyone clicked.
 */

import type { ApiRedirect } from '$lib/data/api';
import { privateJson } from '$lib/server/accounts';
import { billingFailure, openPortal } from '$lib/server/billing';
import { billable } from '$lib/server/billing/config';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	if (!billable()) return new Response(null, { status: 404 });

	try {
		return privateJson((await openPortal(event.locals.session)) satisfies ApiRedirect);
	} catch (e) {
		return billingFailure(e);
	}
};
