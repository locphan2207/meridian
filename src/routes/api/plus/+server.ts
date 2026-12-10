/**
 * `GET /api/plus` — Meridian Plus's terms: whether this deployment sells
 * anything, and (from #358 and #366) the prices and the launch offer.
 *
 * Public and the same for everyone, so `public, max-age=300`. Signed out, the
 * lock cards, the sign-up form and the X poster read it; signed in, the
 * account's own `entitlements` say what it may do.
 *
 * The one exception is the owner's preview (`PLUS_PREVIEW`): a preview
 * account is answered as if billing were on — billable, the memory driver's
 * prices and the offer its state chose — `private, no-store`, so no cache
 * holds it for anyone else. Everyone else's answer and header are unchanged.
 */

import type { ApiPlusTerms } from '$lib/data/api';
import { plusTerms } from '$lib/server/billing/terms';
import { ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ locals }) =>
	ok(
		(await plusTerms(Date.now(), locals.preview?.view)) satisfies ApiPlusTerms,
		locals.preview ? { maxAge: 0, store: false } : { maxAge: 300, swr: 300 }
	);
