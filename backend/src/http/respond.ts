/**
 * How every route answers.
 *
 * Two shapes and nothing else: JSON with `no-store`, or an `ApiError` with a
 * status. Account data is never cacheable — not by a CDN, not by the browser's
 * back/forward cache — so unlike the market API's `respond.ts`, which spends
 * its time choosing a TTL, this one's only job is to make sure there isn't one.
 */

import type { ApiError } from '../api.ts';

const NO_STORE = {
	'Content-Type': 'application/json; charset=utf-8',
	'Cache-Control': 'no-store',
	// A response that is never cached still gets stored by a proxy that guesses
	// at the type. It also gets sniffed. Neither is wanted here.
	'X-Content-Type-Options': 'nosniff',
	// This service returns JSON to a fetch() and is never rendered as a page.
	'Referrer-Policy': 'no-referrer'
};

export function json<T>(data: T, init: ResponseInit = {}): Response {
	return new Response(JSON.stringify(data), {
		...init,
		headers: { ...NO_STORE, ...init.headers }
	});
}

/** 204, for the writes whose answer is "it happened": logout, delete, revoke. */
export function noContent(init: ResponseInit = {}): Response {
	return new Response(null, {
		...init,
		status: 204,
		headers: { 'Cache-Control': 'no-store', ...init.headers }
	});
}

/**
 * An `HttpError` — or anything else — as a body a form can render.
 *
 * The `status` is repeated inside the body on purpose. A client reading a
 * rejected response usually has the parsed body in hand and not the `Response`,
 * and the app's `isApiError` guard only looks at `error`, so carrying the code
 * along costs one field and saves a plumbing argument.
 */
export function errorResponse(error: unknown, init: ResponseInit = {}): Response {
	const known = error instanceof HttpError ? error : undefined;
	const status = known?.status ?? 500;

	const body: ApiError = {
		// An unexpected throw must not leak its message: a SQLite constraint name
		// or a stack frame tells an attacker about the schema and tells the reader
		// nothing. Deliberate failures carry deliberate sentences.
		error: known ? known.message : 'unexpected server error',
		status
	};
	if (known?.code) body.code = known.code;
	if (known?.field) body.field = known.field;

	return json(body, { ...init, status, headers: { ...known?.headers, ...init.headers } });
}

/**
 * A failure with a status attached.
 *
 * Routes throw these rather than returning them, because most of them surface
 * from three or four calls down — inside a validator, inside a store — where
 * returning would mean threading a result type through every layer for the
 * uninteresting case.
 */
export class HttpError extends Error {
	status: number;
	code: string | undefined;
	field: string | undefined;
	/** Headers the failure itself requires: `Allow` on a 405, `Retry-After` on a 429. */
	headers: Record<string, string>;

	constructor(
		status: number,
		message: string,
		options: { code?: string; field?: string; headers?: Record<string, string> } = {}
	) {
		super(message);
		this.name = 'HttpError';
		this.status = status;
		this.code = options.code;
		this.field = options.field;
		this.headers = options.headers ?? {};
	}
}

/** 400 — the request itself is wrong: unparseable body, missing key. */
export const badRequest = (message: string, options?: { code?: string; field?: string }) =>
	new HttpError(400, message, options);

/** 401 — no session, or one that has expired. */
export const unauthorized = (message = 'Sign in to continue', code = 'unauthenticated') =>
	new HttpError(401, message, { code });

/** 403 — a session exists but this request is not allowed to use it. */
export const forbidden = (message: string, code?: string) => new HttpError(403, message, { code });

export const notFound = (message = 'Not found') => new HttpError(404, message, { code: 'not_found' });

/** 409 — the write conflicts with what is already stored. */
export const conflict = (message: string, options?: { code?: string; field?: string }) =>
	new HttpError(409, message, options);

/**
 * 422 — the request parsed and the values are wrong.
 *
 * Split from 400 because the client does different things with them: a 400 is a
 * bug in the caller, a 422 is something to show the person filling in the form.
 */
export const unprocessable = (message: string, options?: { code?: string; field?: string }) =>
	new HttpError(422, message, options);
