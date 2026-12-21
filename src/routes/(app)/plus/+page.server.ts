/**
 * `/plus` — server guard for the plans page (#456).
 *
 * When billing is off (`!terms.billable`), redirect on the server before the
 * client shell mounts so a direct hit to `/plus` never flashes a blank canvas.
 * A `PLUS_PREVIEW` account gets `terms.billable === true` from `plusTerms` and
 * passes through with `Cache-Control: private, no-store` so no CDN caches a
 * preview or billing-state decision for other visitors.
 */

import { redirect } from '@sveltejs/kit';
import { BILLING_OFF_HREF } from '$lib/domain/plusPlans';
import { plusTerms } from '$lib/server/billing/terms';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, setHeaders }) => {
	const terms = await plusTerms(Date.now(), locals.preview?.view);
	if (locals.preview || !terms.billable) {
		setHeaders({ 'cache-control': 'private, no-store' });
	}
	if (!terms.billable) {
		redirect(302, BILLING_OFF_HREF);
	}
};
