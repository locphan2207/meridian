/**
 * `GET /api/me/export` — Download your data (design/account.md §7, #326).
 *
 * The account as one JSON file: `{ exportedAt, user, prefs, lists, notes }`,
 * each in the wire's own shape (`ApiAccountExport`). Signed out it is a 401,
 * like every other `/api/me` read.
 *
 * `private, no-store` like all account data (`privateJson`), plus an
 * attachment disposition so a direct `GET` saves a file named by New York's
 * date. The page fetches it instead and names its copy by the reader's date,
 * because only the browser knows the reader's zone; `domain/accountExport.ts`
 * says why.
 *
 * A `GET` and a read, so it pays no `checkRevoked` (`exportAccount` says why).
 */

import type { ApiAccountExport } from '$lib/data/api';
import { accountFailure, exportAccount, privateJson } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async (event) => {
	try {
		const { data, fileName } = await exportAccount(event.locals.session);
		const response = privateJson(data satisfies ApiAccountExport);
		response.headers.set('Content-Disposition', `attachment; filename="${fileName}"`);
		return response;
	} catch (e) {
		return accountFailure(e);
	}
};
