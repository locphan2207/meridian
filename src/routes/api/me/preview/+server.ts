/**
 * `/api/me/preview` — the owner's "View as" control (`PLUS_PREVIEW`,
 * `lib/server/billing/preview.ts`).
 *
 * `GET` answers the state this browser is viewing as; `POST` takes a new one
 * (`ApiPlusPreview`), writes it to this browser's cookie and answers it — a
 * 422 for a state that is not one, never a default. Nothing here touches the
 * accounts store or Stripe: the state is the cookie, and every other route
 * builds its answer from it per request.
 *
 * For anyone the switch does not name — signed out, unlisted, unverified —
 * both are a `404`, as an endpoint that cannot do anything for the caller
 * does not exist for them. Authorised by `locals.preview`, not by the
 * session, because Visitor answers the account as signed out.
 */

import type { ApiPlusPreview } from '$lib/data/api';
import { viewFromBody } from '$lib/domain/plusPreview';
import { InvalidInput } from '$lib/domain/account';
import { accountFailure, privateJson } from '$lib/server/accounts';
import { setView } from '$lib/server/billing/preview';
import type { RequestHandler } from './$types';

export const prerender = false;

const none = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store, private' } });

export const GET: RequestHandler = async ({ locals }) =>
	locals.preview ? privateJson(locals.preview.view satisfies ApiPlusPreview) : none();

export const POST: RequestHandler = async ({ locals, request, cookies, url }) => {
	if (!locals.preview) return none();
	const view = viewFromBody(await request.json().catch(() => null));
	if (!view) {
		return accountFailure(new InvalidInput('That is not a state the preview shows', 'view_invalid', 'as'));
	}
	setView(cookies, url, view);
	return privateJson(view satisfies ApiPlusPreview);
};
