/**
 * `POST /api/billing/webhook` — Stripe telling us who is paying.
 *
 * The second write endpoint in this app that authenticates its own callers, and
 * it does so for a stronger reason than `/api/ingest/social`: this is the only
 * request in the entire codebase that can grant someone the paid product. It
 * carries no session and no cookie — Stripe calls it from its own servers — so
 * the HMAC over the raw body is the whole of its authentication.
 *
 * ## Three things this route must get right
 *
 * **The body is read as text, first, and never parsed here.** The signature
 * covers the exact bytes Stripe sent, and `JSON.parse` followed by re-encoding
 * does not reproduce them. `request.text()` is the only thing that touches the
 * body before verification.
 *
 * **Almost everything gets a 200.** An event this app does not act on is still a
 * delivery Stripe expects acknowledged; answering anything else earns days of
 * retries for events that were never interesting. The two exceptions are a body
 * that fails verification, which is a 400, and a *write* that failed, which is a
 * 500 — that one is the case where a retry is exactly what should happen, and
 * swallowing it would leave someone who paid without what they paid for.
 *
 * **Nothing here is cached, by anything.** `no-store`, like the rest of the
 * private API.
 */

import { handleWebhook } from '$lib/server/billing';
import { billable } from '$lib/server/billing/config';
import { BillingError } from '$lib/server/billing/ports';
import type { RequestHandler } from './$types';

export const prerender = false;

const NO_STORE = { 'Cache-Control': 'no-store, private' };

export const POST: RequestHandler = async ({ request }) => {
	if (!billable()) return new Response(null, { status: 404 });

	// Read before anything else looks at it. SvelteKit's CSRF check does not
	// apply: it guards form-encoded and text bodies, and Stripe sends JSON.
	const raw = await request.text();
	const signature = request.headers.get('stripe-signature') ?? '';

	try {
		await handleWebhook(raw, signature, Date.now());
		return new Response(null, { status: 204, headers: NO_STORE });
	} catch (e) {
		if (e instanceof BillingError) {
			// A forged or malformed body. Stripe will retry, and it will keep
			// failing, which is the correct outcome for something Stripe did not
			// send. The body says nothing about *how* it was detected.
			return new Response(JSON.stringify({ error: e.message, status: e.status, code: e.code }), {
				status: e.status,
				headers: { ...NO_STORE, 'Content-Type': 'application/json' }
			});
		}

		// A store write failed, or the driver threw. 500 asks Stripe to deliver it
		// again — the one thing that repairs a dropped subscription by itself.
		console.error('[meridian] webhook failed, asking Stripe to retry', e);
		return new Response(null, { status: 500, headers: NO_STORE });
	}
};
