/**
 * `GET /api/x/callback/{state}` — the Approve X runner asking, every second,
 * whether X has sent the owner back yet (`scripts/post/x-approve.mjs`).
 *
 * Answers `{ code }` or `{ error }` once, and forgets it as it answers; a 404
 * until then, after it was taken, after two minutes, and for a malformed
 * state. The state is the capability — 256 random bits the runner made and
 * only the authorize link carries — and the code it unlocks is useless
 * without the client secret and the PKCE verifier, which never leave the
 * runner (`domain/xCallback.ts`). Never cached.
 */

import { json } from '@sveltejs/kit';
import { isState } from '$lib/domain/xCallback';
import { approvals } from '$lib/server/xCallback';
import type { RequestHandler } from './$types';

export const prerender = false;

const NO_STORE = { 'cache-control': 'no-store' };

export const GET: RequestHandler = ({ params }) => {
	const approval = isState(params.state) ? approvals.take(params.state, Date.now()) : undefined;
	if (!approval) return json({ error: 'approval not found' }, { status: 404, headers: NO_STORE });
	return json(approval, { headers: NO_STORE });
};
