/**
 * `/reset` — the action URL before `/account/action`, kept as a redirect.
 *
 * Reset mails already sent link here, so this answers every one of them with
 * the same query on the action page (#324). A link with no `mode` was a reset
 * mail's, and `resetRedirect` says so; `/account/action` itself takes no such
 * inference and answers a missing mode with a 404.
 *
 * A server redirect rather than a page, so a mail client's link lands on the
 * right URL before any script runs.
 */

import { redirect } from '@sveltejs/kit';
import { resetRedirect } from '$lib/domain/accountAction';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = ({ url }) => {
	redirect(308, resetRedirect(url.searchParams));
};
