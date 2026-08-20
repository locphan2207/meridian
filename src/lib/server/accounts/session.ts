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
 * ## `SameSite=Lax`, until the app is on another origin
 *
 * Every mutation here is a `POST`, `PATCH`, `PUT` or `DELETE`, and Lax withholds
 * the cookie from all of those when they are cross-site. It permits top-level
 * `GET` navigation, which is why no route in this app mutates on `GET`.
 *
 * A GitHub Pages deployment cannot have that. Pages runs no server, so the SPA
 * is on `github.io` and the API is somewhere else, and *every* request the app
 * makes is cross-site — which under Lax means the session cookie is never sent
 * and sign-in appears to work and then does not stick. So `ALLOWED_ORIGINS`,
 * the one declaration that this deployment is split, also switches the cookie to
 * `SameSite=None`.
 *
 * That is a real downgrade and worth naming precisely. What Lax was buying is
 * that a form on someone else's page cannot carry this cookie into a mutation.
 * Two things take over, and they are in `lib/server/cors.ts` in full:
 * SvelteKit refuses cross-origin `POST`/`PUT`/`PATCH`/`DELETE` in the three
 * content types a browser will send without asking, and every route here reads
 * `request.json()` — so the only content type that works is the one that gets
 * preflighted, and the preflight is checked against the allowlist first.
 *
 * The `__Host-` prefix survives all of this: it demands `Secure`, `Path=/` and
 * no `Domain`, none of which `SameSite=None` disturbs. `Secure` it does demand,
 * which is why the combination below is refused rather than downgraded.
 */

import type { Cookies } from '@sveltejs/kit';
import { corsConfigured } from '../cors';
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

/**
 * `'none'` when the app is served from an origin this API merely permits,
 * `'lax'` otherwise.
 *
 * The refusal is not defensive tidiness: a browser drops a `SameSite=None`
 * cookie that is not also `Secure`, silently, so the pair would produce a
 * deployment where sign-in returns 200 and nothing is ever signed in. Failing at
 * the first sign-in with a sentence naming both variables is the cheaper place
 * to find that out.
 */
function sameSite(): 'lax' | 'none' {
	if (!corsConfigured()) return 'lax';

	if (!accountsConfig().secureCookie) {
		throw new Error(
			'ALLOWED_ORIGINS is set with COOKIE_INSECURE=true. A cross-site session cookie has ' +
				'to be SameSite=None, and a browser discards a SameSite=None cookie that is not ' +
				'Secure — so the session would never be stored. Serve the API over https and ' +
				'unset COOKIE_INSECURE.'
		);
	}

	return 'none';
}

export function setSessionCookie(cookies: Cookies, session: SessionCookie): void {
	const { secureCookie } = accountsConfig();

	cookies.set(sessionCookieName(), session.value, {
		path: '/',
		httpOnly: true,
		secure: secureCookie,
		sameSite: sameSite(),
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
		sameSite: sameSite()
	});
}

export function readSessionCookie(cookies: Cookies): string | undefined {
	return cookies.get(sessionCookieName());
}
