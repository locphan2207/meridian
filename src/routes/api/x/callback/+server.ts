/**
 * `GET /api/x/callback?code=…&state=…` (or `?error=…&state=…`) — where X sends
 * the browser after the owner taps Approve, for the **Approve X** workflow
 * (`.github/workflows/x-authorize.yml`, `scripts/post/x-approve.mjs`).
 *
 * This server holds no X keys and trades nothing: it keeps what X sent under
 * its `state` for two minutes, in memory, for the runner that is polling
 * `/api/x/callback/{state}` (`domain/xCallback.ts` says why that is safe),
 * and tells the owner they can close the tab. A missing or malformed state,
 * or neither a code nor an error, is a 404. Never cached: the page is one
 * person's, once.
 */

import { readRedirect } from '$lib/domain/xCallback';
import { approvals } from '$lib/server/xCallback';
import type { RequestHandler } from './$types';

export const prerender = false;

const HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };

function escape(s: string): string {
	return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function page(status: number, title: string, line: string): Response {
	const html =
		'<!doctype html><html lang="en"><head><meta charset="utf-8">' +
		'<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">' +
		`<title>${escape(title)}</title></head><body><h1>${escape(title)}</h1><p>${escape(line)}</p></body></html>\n`;
	return new Response(html, { status, headers: HEADERS });
}

export const GET: RequestHandler = ({ url }) => {
	const redirect = readRedirect(url.searchParams);
	if (!redirect) return page(404, 'Not found', 'This address carries no approval from X.');

	approvals.put(redirect.state, redirect.approval, Date.now());
	return 'code' in redirect.approval
		? page(200, 'Approved', 'Approved — Meridian will finish signing in. You can close this tab.')
		: page(200, 'Not approved', `X answered ${redirect.approval.error}. Meridian will not post. You can close this tab.`);
};
