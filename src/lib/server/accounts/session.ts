/**
 * The session cookie, and why every attribute on it is the one it is.
 *
 * ## `__Host-`
 *
 * Not decoration. The prefix is a promise a browser enforces: a cookie whose
 * name starts with it is rejected unless it is `Secure`, has `Path=/`, and
 * carries **no `Domain`**. The last is the one that matters — it means no
 * sibling subdomain can write this cookie, so a compromised
 * `something.example.com` cannot plant a session for the app.
 *
 * The cost is that it cannot be set over plain `http`. Browsers treat
 * `localhost` as a secure context, so `npm run dev` works; a deployment behind
 * anything but TLS does not, which is the correct place for that to break.
 *
 * ## `Max-Age`, conditionally
 *
 * "Keep me signed in" is the difference between a cookie the browser keeps and
 * one it drops when it closes. Unchecked, no `Max-Age` is set — but the session
 * itself is still minted with a server-side lifetime, because a cookie's
 * lifetime is a request rather than a promise. A client that keeps sending the
 * value after the browser was meant to forget it is exactly what the shorter
 * expiry is for.
 *
 * ## `SameSite=Lax`
 *
 * Every mutation here is a `POST`, `PATCH`, `PUT` or `DELETE`, and Lax withholds
 * the cookie from all of those when they are cross-site. It permits top-level
 * `GET` navigation, which is why no route in this app mutates on `GET`.
 */

import type { Cookies } from '@sveltejs/kit';
import { accountsConfig } from './config';

/**
 * `__Host-session` in production; the prefix is dropped only when a deployment
 * has explicitly said it is serving plain http, because a browser would refuse
 * the cookie outright and sign-in would appear to succeed and then not stick.
 */
export function sessionCookieName(): string {
	return accountsConfig().secureCookie ? '__Host-session' : 'session';
}

export interface SessionCookie {
	value: string;
	/** Absent means a session cookie: gone when the browser closes. */
	maxAgeMs?: number;
}

export function setSessionCookie(cookies: Cookies, session: SessionCookie): void {
	const { secureCookie } = accountsConfig();

	cookies.set(sessionCookieName(), session.value, {
		path: '/',
		httpOnly: true,
		secure: secureCookie,
		sameSite: 'lax',
		...(session.maxAgeMs === undefined ? {} : { maxAge: Math.floor(session.maxAgeMs / 1000) })
	});
}

/**
 * Clears it.
 *
 * Every attribute has to match the cookie being replaced — a browser treats
 * name, domain and path as the identity, so an expiry sent with a different
 * `Path` leaves the original sitting there.
 */
export function clearSessionCookie(cookies: Cookies): void {
	cookies.delete(sessionCookieName(), {
		path: '/',
		httpOnly: true,
		secure: accountsConfig().secureCookie,
		sameSite: 'lax'
	});
}

export function readSessionCookie(cookies: Cookies): string | undefined {
	return cookies.get(sessionCookieName());
}
