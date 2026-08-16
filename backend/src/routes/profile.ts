/**
 * The account itself: who you are, what you prefer, and how to stop being here.
 *
 * ## Why a password is asked for again
 *
 * Changing the email changes the thing you sign in with, and deleting the
 * account cannot be undone. Both re-ask for the current password, because a
 * session is a claim that *this browser was signed in at some point* and these
 * two writes want a stronger claim than that — the case they defend against is
 * an unlocked laptop, which a session cookie does nothing about.
 *
 * Changing the display name does not ask, because the harm of a stranger
 * renaming you is a strange name.
 */

import type { ApiAccountDelete, ApiPasswordChange, ApiProfilePatch, ApiSettingsPatch } from '../api.ts';
import {
	assertPasswordAllowed,
	normaliseEmail,
	normaliseName,
	type Email
} from '../domain/credentials.ts';
import { hashPassword, verifyPassword } from '../domain/password.ts';
import { applySettingsPatch } from '../domain/settings.ts';
import type { Ctx } from '../http/context.ts';
import { clearedCookie } from '../http/cookies.ts';
import { PASSWORD_PER_USER } from '../http/rate-limit.ts';
import { readJson } from '../http/request.ts';
import { badRequest, json, noContent, unauthorized, unprocessable } from '../http/respond.ts';
import { getSettings, publicSettings, saveSettings } from '../store/settings.ts';
import { revokeAllSessions } from '../store/sessions.ts';
import { deleteUser, publicUser, updatePassword, updateProfile } from '../store/users.ts';
import { requireUser } from './guard.ts';
import { accountSnapshot } from './snapshot.ts';

/**
 * Re-checks the current password, rate limited per account.
 *
 * The limit is keyed on the user rather than the address: the attacker this
 * defends against is already holding the session, so their address is whatever
 * they like, and the thing worth counting is attempts against *this account*.
 */
async function reauthenticate(ctx: Ctx, userId: string, hash: string, supplied: unknown): Promise<void> {
	ctx.limiter.check(`reauth:${userId}`, PASSWORD_PER_USER);

	if (typeof supplied !== 'string' || !supplied) {
		throw unprocessable('Enter your current password to confirm', {
			code: 'password_required',
			field: 'currentPassword'
		});
	}
	if (!(await verifyPassword(supplied, hash))) {
		throw unauthorized('That password is not correct', 'bad_credentials');
	}

	ctx.limiter.forget(`reauth:${userId}`);
}

/** `GET /api/me` — everything the shell needs to draw itself. */
export function me(ctx: Ctx): Response {
	const { user } = requireUser(ctx);
	return json(accountSnapshot(ctx.db, user));
}

export async function patchProfile(ctx: Ctx): Promise<Response> {
	const { user } = requireUser(ctx);
	const body = await readJson<ApiProfilePatch>(ctx.request);

	if (!('fullName' in body) && !('email' in body)) {
		throw badRequest('Send a fullName or an email to change', { code: 'nothing_to_change' });
	}

	const changes: { fullName?: string; email?: Email } = {};

	if ('fullName' in body) changes.fullName = normaliseName(body.fullName);

	if ('email' in body) {
		const email = normaliseEmail(body.email);
		// A no-op change is not a credential change: re-sending the address you
		// already have should not demand a password.
		if (email.key !== user.email) {
			await reauthenticate(ctx, user.id, user.password_hash, body.currentPassword);
			changes.email = email;
		} else if (email.display !== user.display_email) {
			// Same mailbox, different capitalisation. That is a display change.
			changes.email = email;
		}
	}

	const updated = updateProfile(ctx.db, user.id, changes, Date.now());
	return json({ user: publicUser(updated) });
}

/**
 * `PUT /api/password`.
 *
 * Other sessions end unless the caller asks to keep them, because the usual
 * reason to change a password is that somebody else might know the old one, and
 * a change that leaves their session live has not achieved anything. The
 * current session survives either way — signing someone out of the screen they
 * are looking at, immediately after they did the responsible thing, teaches
 * them not to do it again.
 */
export async function changePassword(ctx: Ctx): Promise<Response> {
	const { user, session } = requireUser(ctx);
	const body = await readJson<ApiPasswordChange>(ctx.request);

	await reauthenticate(ctx, user.id, user.password_hash, body.currentPassword);
	const next = assertPasswordAllowed(body.newPassword, 'newPassword');

	if (await verifyPassword(next, user.password_hash)) {
		throw unprocessable('That is already your password', {
			code: 'password_unchanged',
			field: 'newPassword'
		});
	}

	updatePassword(ctx.db, user.id, await hashPassword(next), Date.now());

	if (body.keepOtherSessions !== true) revokeAllSessions(ctx.db, user.id, session.id);

	return noContent();
}

export function getUserSettings(ctx: Ctx): Response {
	const { user } = requireUser(ctx);
	return json(publicSettings(getSettings(ctx.db, user.id)));
}

/**
 * `PATCH /api/settings` — one key or all of them.
 *
 * Answers with the settled state rather than 204, so a client never has to
 * guess what the server made of a partial write. It is also what lets the UI
 * apply a preference optimistically and reconcile with one response.
 */
export async function patchSettings(ctx: Ctx): Promise<Response> {
	const { user } = requireUser(ctx);
	const body = await readJson<ApiSettingsPatch>(ctx.request);

	const current = getSettings(ctx.db, user.id);
	const next = applySettingsPatch(current.values, body);
	const saved = saveSettings(ctx.db, user.id, next, Date.now());

	return json(publicSettings(saved));
}

/**
 * `DELETE /api/account`.
 *
 * Everything goes — sessions, settings, watchlist — through the schema's
 * cascade. The cookie is cleared in the same response, because the alternative
 * is a browser holding a credential for an account that no longer exists.
 */
export async function deleteAccount(ctx: Ctx): Promise<Response> {
	const { user } = requireUser(ctx);
	const body = await readJson<ApiAccountDelete>(ctx.request);

	await reauthenticate(ctx, user.id, user.password_hash, body.password);
	deleteUser(ctx.db, user.id);

	return noContent({ headers: { 'Set-Cookie': clearedCookie(ctx.config) } });
}
