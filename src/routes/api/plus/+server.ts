/**
 * `GET /api/plus` — Meridian Plus's terms: whether this deployment sells
 * anything, and (from #358 and #366) the prices and the launch offer.
 *
 * Public and the same for everyone, so `public, max-age=300`. Signed out, the
 * lock cards, the sign-up form and the X poster read it; signed in, the
 * account's own `entitlements` say what it may do.
 */

import type { ApiPlusTerms } from '$lib/data/api';
import { plusTerms } from '$lib/server/billing/terms';
import { ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async () =>
	ok((await plusTerms()) satisfies ApiPlusTerms, { maxAge: 300, swr: 300 });
