/**
 * `/api/me` — the account, in one read.
 *
 * `GET` returns profile, preferences and lists together, for the same reason
 * `/api/company` composes eight upstream reads into one: a terminal that boots
 * with four round trips to draw its own chrome feels slower than one that boots
 * with a single read.
 *
 * `PATCH` takes a display name, a preferences patch, or both, and answers with
 * the settled account so a client never has to guess what the server made of a
 * partial write.
 *
 * `DELETE` removes everything — the Firestore subtree and the Identity Platform
 * record. Cheap to build now and expensive to retrofit, which is why it is here
 * in phase two rather than on a list.
 */

import type { ApiAccount, ApiProfilePatch } from '$lib/data/api';
import {
	accountFailure,
	callerOf,
	deleteAccount,
	patchAccount,
	privateJson,
	readAccount,
	readBody
} from '$lib/server/accounts';
import { billingFailure, stopBillingForDeletion } from '$lib/server/billing';
import { recordServerEvent } from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async (event) => {
	try {
		return privateJson((await readAccount(event.locals.session)) satisfies ApiAccount);
	} catch (e) {
		return accountFailure(e);
	}
};

export const PATCH: RequestHandler = async (event) => {
	try {
		const body = await readBody<ApiProfilePatch>(event.request);
		return privateJson((await patchAccount(event.locals.session, body)) satisfies ApiAccount);
	} catch (e) {
		return accountFailure(e);
	}
};

/**
 * The one handler here that composes two operations, and the order is the point.
 *
 * Cancelling needs the Stripe customer id, which lives in the record the second
 * call erases — and once that is gone there is nothing left that can reach the
 * portal to stop the charges. So billing is stopped first and is allowed to fail
 * the deletion: a card still being billed for a product whose account no longer
 * exists is a worse outcome than a delete that has to be retried.
 */
export const DELETE: RequestHandler = async (event) => {
	try {
		await stopBillingForDeletion(event.locals.session);
		await deleteAccount(callerOf(event), event.locals.session);
		recordServerEvent(event.locals, 'auth.account_deleted');
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return billingFailure(e);
	}
};
