/**
 * Getting a typed body and a client identity out of a request.
 *
 * Both are places where being lax is a bug rather than a kindness:
 *
 * **The body must be JSON and must be small.** A route that accepted
 * `application/x-www-form-urlencoded` would accept a cross-site form post,
 * which is the one request shape a browser will send anywhere without a
 * preflight. Requiring `application/json` means every write is preflighted,
 * which is a second lock on the same door the origin check guards.
 *
 * **The client address is only as trustworthy as the hop in front.**
 * `X-Forwarded-For` is a header like any other: anyone can send one. It is read
 * only when the deployment says there is a proxy that sets it, because a rate
 * limiter keyed on a forgeable value is a rate limiter with an unlimited number
 * of buckets.
 */

import { badRequest } from './respond.ts';
import type { ClientInfo } from './context.ts';

/** Bodies here are a handful of short strings. 64 KiB is already generous. */
export const MAX_BODY_BYTES = 64 * 1024;

/**
 * Parses a JSON object body.
 *
 * An absent body is `{}` rather than an error: several routes take an entirely
 * optional payload (`POST /api/auth/logout` takes none at all), and the
 * per-field validators say better things about what is missing than a generic
 * "expected a body" would.
 */
export async function readJson<T>(request: Request): Promise<T> {
	const type = request.headers.get('content-type') ?? '';
	const text = await request.text();

	if (!text.trim()) return {} as T;

	if (!/^application\/json\b/i.test(type)) {
		throw badRequest('Send a JSON body with Content-Type: application/json', {
			code: 'unsupported_media_type'
		});
	}

	if (text.length > MAX_BODY_BYTES) {
		throw badRequest('Request body is too large', { code: 'body_too_large' });
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw badRequest('Request body is not valid JSON', { code: 'malformed_json' });
	}

	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		throw badRequest('Request body must be a JSON object', { code: 'malformed_json' });
	}

	return parsed as T;
}

/** The bearer token, if one was sent. Cookies are read separately. */
export function bearerToken(request: Request): string | undefined {
	const header = request.headers.get('authorization');
	if (!header) return undefined;
	const match = /^Bearer\s+(.+)$/i.exec(header.trim());
	return match?.[1]?.trim() || undefined;
}

export function clientInfo(
	headers: Headers,
	remoteAddress: string | undefined,
	trustProxy: boolean
): ClientInfo {
	let ip = remoteAddress ?? 'unknown';

	if (trustProxy) {
		const forwarded = headers.get('x-forwarded-for');
		// Left-most is the original client; everything after is a proxy that
		// appended itself. Only meaningful when the nearest hop is one we run.
		const first = forwarded?.split(',')[0]?.trim();
		if (first) ip = first;
	}

	// `::ffff:127.0.0.1` and `127.0.0.1` are the same client arriving over a
	// dual-stack socket, and they should share a rate-limit bucket.
	if (ip.startsWith('::ffff:')) ip = ip.slice(7);

	// Stored on sessions and shown back to their owner, so it is trimmed to
	// something a row can hold rather than whatever a client chose to send.
	const userAgent = (headers.get('user-agent') ?? '').slice(0, 300);

	return { ip, userAgent };
}
