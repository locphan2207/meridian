/**
 * The browser's read of `GET /api/plus` — Meridian Plus's terms, the same for
 * everyone (`design/plus.md` §1). One function, for `state/plus.svelte.ts`.
 *
 * A failure throws `NotOk` with the route's own sentence, as the market reads
 * in `meridian.ts` do, so the `Resource` holding it records the status.
 */

import { API, isApiError, type ApiPlusTerms } from './api';
import { NotOk } from './meridian';

export async function plusTerms(signal?: AbortSignal): Promise<ApiPlusTerms> {
	const response = await fetch(API.plus(), { signal });
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		throw new NotOk(isApiError(body) ? body.error : `${response.status} ${response.statusText}`, response.status);
	}
	return (await response.json()) as ApiPlusTerms;
}
