/**
 * Sign up, sign in, sign out, and the list of where you are signed in.
 *
 * ## What a failed sign-in is allowed to say
 *
 * "Email or password is incorrect", for both, always. Distinguishing the two is
 * the difference between an attacker having to guess a pair and having to guess
 * a password for an address they have confirmed exists — and confirming the
 * address is itself a disclosure: this is a trading product, and whether a
 * given person has an account is not public information.
 *
 * That is also why an unknown email still spends a scrypt derivation
 * (`fakeVerify`). Without it the two answers are told apart by a stopwatch
 * rather than by the sentence, and the sentence would be the only careful half.
 *
 * Signup is the exception and cannot be: a service that accepted a second
 * account for an address it already holds would have to fail the sign-in
 * afterwards. The email is taken, the form has to say so, and the mitigation is
 * the rate limit rather than a vague answer.
 */

import type { ApiLogin, ApiSignup } from '../api.ts';
import { assertPasswordAllowed, normaliseEmail, normaliseName } from '../domain/credentials.ts';
import { fakeVerify, hashPassword, needsRehash, verifyPassword } from '../domain/password.ts';
import type { Ctx } from '../http/context.ts';
import { clearedCookie, sessionCookie } from '../http/cookies.ts';
import {
	LOGIN_PER_EMAIL,
	LOGIN_PER_IP,
	SIGNUP_PER_IP
} from '../http/rate-limit.ts';
import { readJson } from '../http/request.ts';
import { json, noContent, notFound, unauthorized } from '../http/respond.ts';
import {
	createSession,
	listSessions,
	publicSession,
	revokeAllSessions,
	revokeSession
} from '../store/sessions.ts';
import { createUser, findUserByEmail, updatePassword, type UserRow } from '../store/users.ts';
import { requireUser } from './guard.ts';
import { accountSnapshot } from './snapshot.ts';

/**
 * Issues a session and answers with the whole account.
 *
 * The cookie's `Max-Age` is set only when "keep me signed in" was ticked — see
 * `cookies.ts` on why a session cookie and a short-lived one are different
 * things, and why the server keeps its own expiry either way.
 */
function signedIn(ctx: Ctx, user: UserRow, remember: boolean, status: number, now: number): Response {
	const ttlMs = remember ? ctx.config.sessionMs : ctx.config.shortSessionMs;
	const { token } = createSession(
		ctx.db,
		{ userId: user.id, ttlMs, userAgent: ctx.client.userAgent, ip: ctx.client.ip },
		now
	);

	return json(accountSnapshot(ctx.db, user), {
		status,
		headers: { 'Set-Cookie': sessionCookie(ctx.config, token, remember ? ttlMs : undefined) }
	});
}

/** Absent is false: the safer reading of a box nobody ticked. */
const wants = (value: unknown): boolean => value === true;

export async function signup(ctx: Ctx): Promise<Response> {
	ctx.limiter.check(`signup:${ctx.client.ip}`, SIGNUP_PER_IP);

	const body = await readJson<ApiSignup>(ctx.request);
	const fullName = normaliseName(body.fullName);
	const email = normaliseEmail(body.email);
	const password = assertPasswordAllowed(body.password);

	const now = Date.now();
	// Hashing before the insert means the unique-index failure and the expensive
	// work happen in that order for everyone, so a taken address is not the fast
	// path — the one place signup could otherwise be timed for membership.
	const passwordHash = await hashPassword(password);
	const user = createUser(ctx.db, { email, fullName, passwordHash }, now);

	return signedIn(ctx, user, wants(body.remember), 201, now);
}

export async function login(ctx: Ctx): Promise<Response> {
	const body = await readJson<ApiLogin>(ctx.request);

	// Read before validating, so a malformed address still costs an attempt —
	// otherwise the limiter is trivially bypassed by sending junk in between.
	ctx.limiter.check(`login-ip:${ctx.client.ip}`, LOGIN_PER_IP);

	const raw = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
	if (raw) ctx.limiter.check(`login-email:${raw}`, LOGIN_PER_EMAIL);

	const wrong = unauthorized('Email or password is incorrect', 'bad_credentials');
	if (!raw || typeof body.password !== 'string' || !body.password) throw wrong;

	const user = findUserByEmail(ctx.db, raw);
	if (!user) {
		await fakeVerify(body.password);
		throw wrong;
	}

	if (!(await verifyPassword(body.password, user.password_hash))) throw wrong;

	const now = Date.now();
	// The one moment the plaintext is in hand *and* known to be correct, which
	// is the only time a hash made with older parameters can be upgraded.
	if (needsRehash(user.password_hash)) {
		const rehashed = await hashPassword(body.password);
		updatePassword(ctx.db, user.id, rehashed, user.password_changed_at);
		user.password_hash = rehashed;
	}

	// A correct password clears the counters: someone who mistyped four times
	// and then got it right should not be one attempt from a lockout tomorrow.
	ctx.limiter.forget(`login-ip:${ctx.client.ip}`);
	ctx.limiter.forget(`login-email:${raw}`);

	return signedIn(ctx, user, wants(body.remember), 200, now);
}

/** Ends this session only. The cookie is cleared whether or not the row was there. */
export function logout(ctx: Ctx): Response {
	const { session } = requireUser(ctx);
	revokeSession(ctx.db, session.user_id, session.id);
	return noContent({ headers: { 'Set-Cookie': clearedCookie(ctx.config) } });
}

/** Ends every session, this one included — the "someone else has my password" button. */
export function logoutEverywhere(ctx: Ctx): Response {
	const { user } = requireUser(ctx);
	revokeAllSessions(ctx.db, user.id);
	return noContent({ headers: { 'Set-Cookie': clearedCookie(ctx.config) } });
}

export function sessions(ctx: Ctx): Response {
	const { user, session } = requireUser(ctx);
	const rows = listSessions(ctx.db, user.id, Date.now());
	return json({ sessions: rows.map((row) => publicSession(row, session.id)) });
}

/**
 * Revokes one session by id.
 *
 * Revoking the current one is allowed and is the same thing as signing out, so
 * it clears the cookie too — a 204 that left the browser holding a token for a
 * row that no longer exists would present as "signed in until you click
 * something", which is the worst version of both states.
 */
export function revoke(ctx: Ctx): Response {
	const { user, session } = requireUser(ctx);
	const id = ctx.params.id ?? '';

	if (!revokeSession(ctx.db, user.id, id)) throw notFound('No such session');

	return id === session.id
		? noContent({ headers: { 'Set-Cookie': clearedCookie(ctx.config) } })
		: noContent();
}
