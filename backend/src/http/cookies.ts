/**
 * Reading and writing the one cookie this service sets.
 *
 * The session cookie's attributes are the security boundary, so they are set in
 * exactly one place rather than at each call site that happens to sign someone
 * in:
 *
 * - **HttpOnly** — script cannot read the token, so an XSS in the app cannot
 *   walk off with a 30-day credential.
 * - **SameSite** — `lax` by default, which is enough for the app and this API
 *   sharing a registrable domain (ports do not affect same-site, so
 *   `localhost:5173` calling `localhost:5175` is a same-site request).
 * - **Secure** — on unless the service is bound to loopback, where a browser
 *   would refuse a `Secure` cookie over plain http and sign-in would appear to
 *   succeed and then not stick.
 * - **Path=/** — the API mounts everything under `/api`, but a cookie scoped
 *   to a path is a footgun the moment anything moves.
 *
 * ## Why `Max-Age` is conditional
 *
 * "Keep me signed in" unchecked means a *session cookie*: no `Max-Age`, so the
 * browser drops it when it closes. The server-side record still expires on its
 * own shorter clock, because a cookie's lifetime is a request, not a promise —
 * a client that keeps sending the token after the browser was meant to forget
 * it is exactly the case the expiry column exists for.
 */

import type { Config } from '../config.ts';

/** `a=1; b=2` -> `{ a: '1', b: '2' }`. Absent header, malformed pair -> skipped. */
export function parseCookies(header: string | null): Record<string, string> {
	const out: Record<string, string> = {};
	if (!header) return out;

	for (const part of header.split(';')) {
		const eq = part.indexOf('=');
		if (eq === -1) continue;
		const name = part.slice(0, eq).trim();
		if (!name) continue;
		const value = part.slice(eq + 1).trim();
		try {
			out[name] = decodeURIComponent(value);
		} catch {
			// A cookie we did not set, carrying a stray `%`. Take it verbatim
			// rather than dropping the whole header on the floor.
			out[name] = value;
		}
	}
	return out;
}

function attributes(config: Config): string[] {
	const sameSite =
		config.cookieSameSite.charAt(0).toUpperCase() + config.cookieSameSite.slice(1);
	const parts = ['Path=/', 'HttpOnly', `SameSite=${sameSite}`];
	if (config.cookieSecure) parts.push('Secure');
	return parts;
}

/**
 * The `Set-Cookie` that signs someone in.
 *
 * `maxAgeMs` absent issues a session cookie — see the note above on why that is
 * not the same thing as a short-lived one.
 */
export function sessionCookie(config: Config, token: string, maxAgeMs?: number): string {
	const parts = [`${config.cookieName}=${encodeURIComponent(token)}`, ...attributes(config)];
	if (maxAgeMs !== undefined) parts.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
	return parts.join('; ');
}

/**
 * The `Set-Cookie` that signs someone out.
 *
 * Every attribute has to match the cookie being replaced — a browser treats
 * name+domain+path as the identity, and an expiry sent with a different `Path`
 * leaves the original sitting there.
 */
export function clearedCookie(config: Config): string {
	return [
		`${config.cookieName}=`,
		...attributes(config),
		'Max-Age=0',
		'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
	].join('; ');
}
