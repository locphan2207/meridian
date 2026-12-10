/**
 * The browser's half of the owner's preview of Plus without Stripe
 * (`PLUS_PREVIEW`; `domain/plusPreview.ts`, `server/billing/preview.ts`).
 *
 * `previewing()` is whether this browser carries the preview cookie, which
 * the server sets only for an account the switch names and deletes from
 * every other browser. While it does, its market reads (`meridian.ts`'s
 * `get`, which the gated routes go through) and `/api/plus` are made
 * `no-store`, past the browser's own HTTP cache: a body stored `public`
 * before the preview (signed out, or before the switch was set) must not be
 * drawn as the state's. The whole of `get` rather than a list of gated
 * paths, so a route gated later cannot be missed; it costs only the owner's
 * own browser cache. Everyone else's reads are exactly as they were.
 */

import { API, type ApiError, type ApiPlusPreview } from './api';
import { call } from './account';
import { PREVIEW_COOKIE } from '$lib/domain/plusPreview';

export function previewing(): boolean {
	if (typeof document === 'undefined') return false;
	try {
		return document.cookie.split(';').some((part) => part.trim().startsWith(`${PREVIEW_COOKIE}=`));
	} catch {
		return false;
	}
}

/** `fetch`'s init for a read whose answer a preview state chooses. */
export function previewInit(signal?: AbortSignal): RequestInit {
	return previewing() ? { signal, cache: 'no-store' } : { signal };
}

export const readPreview = (): Promise<ApiPlusPreview | ApiError> => call<ApiPlusPreview>(API.plusPreview());

export const writePreview = (view: ApiPlusPreview): Promise<ApiPlusPreview | ApiError> =>
	call<ApiPlusPreview>(API.plusPreview(), {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(view)
	});
