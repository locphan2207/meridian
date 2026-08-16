/**
 * Turning a request into a signed-in user, or a 401.
 *
 * Every route except signup, login and health starts here. It is one function
 * rather than middleware because there is nothing conditional about it — a
 * route either needs an account or does not — and a guard you can see at the
 * top of a handler is harder to forget to apply than one configured elsewhere.
 *
 * ## Two ways to present a token
 *
 * The browser sends the session cookie automatically, which is the property
 * that makes it convenient and the property that makes CSRF possible: another
 * page can cause the request and the cookie rides along. That is guarded a
 * layer up, in `app.ts`, where every write is checked against the origin
 * allowlist — one place rather than one per route.
 *
 * A bearer token is the other way, and is what makes the API usable from
 * something that is not a browser. Nothing attaches it automatically, so a
 * caller that sends no `Origin` at all is authenticated by the token alone.
 *
 * The cookie wins a tie only in the sense that it is checked second: an
 * explicit `Authorization` header is the more deliberate of the two, so it is
 * read first.
 */

import type { Auth, Ctx } from '../http/context.ts';
import { parseCookies } from '../http/cookies.ts';
import { bearerToken } from '../http/request.ts';
import { unauthorized } from '../http/respond.ts';
import { extendSession, sessionForToken, touchSession } from '../store/sessions.ts';
import { findUserById } from '../store/users.ts';

export function requireUser(ctx: Ctx, now = Date.now()): Auth {
	if (ctx.auth) return ctx.auth;

	const bearer = bearerToken(ctx.request);
	const cookie = parseCookies(ctx.request.headers.get('cookie'))[ctx.config.cookieName];
	const token = bearer ?? cookie;

	if (!token) throw unauthorized();

	const session = sessionForToken(ctx.db, token, now);
	if (!session) {
		// Expired or revoked. The two are the same answer on purpose: telling a
		// caller which one it was tells them whether the token was ever real.
		throw unauthorized('Your session has expired — sign in again', 'session_expired');
	}

	const user = findUserById(ctx.db, session.user_id);
	if (!user) {
		// The cascade should make this unreachable. If it ever happens, the
		// session is a credential for nothing and should not survive the request.
		throw unauthorized('Your session has expired — sign in again', 'session_expired');
	}

	touchSession(ctx.db, session, now);
	extendSession(ctx.db, session, now);

	ctx.auth = { user, session };
	return ctx.auth;
}
