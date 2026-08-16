/**
 * Identity, in this process, for development and tests.
 *
 * It implements the port honestly — scrypt-hashed passwords, opaque session
 * handles, revocation that actually revokes — and holds all of it in two `Map`s
 * that die with the process. That last part is the point, and it is why
 * `config.ts` refuses to start this driver under `NODE_ENV=production`.
 *
 * What it does **not** implement is the half of Identity Platform that is the
 * reason for choosing Identity Platform: `sendPasswordReset` writes a line to
 * the server console instead of sending mail, because there is no mail
 * transport here and printing a link is the only thing that is both useful in
 * development and impossible to mistake for a delivered email.
 */

import { randomBytes, randomUUID } from 'node:crypto';
import { AccountError } from './ports';
import type { Identity, IdentityUser } from './ports';
import { fakeVerify, hashPassword, verifyPassword } from './password';

interface Record_ {
	user: IdentityUser;
	passwordHash: string;
	/** Sessions minted before this instant no longer verify. */
	revokedBefore: number;
}

interface Handle {
	uid: string;
	authAt: number;
	expiresAt: number;
}

export function memoryIdentity(now: () => number = Date.now): Identity {
	const byEmail = new Map<string, Record_>();
	const byUid = new Map<string, Record_>();
	const sessions = new Map<string, Handle>();
	/** The one-step token a sign-in hands to `createSession`. */
	const pending = new Map<string, { uid: string; authAt: number }>();

	const issueIdToken = (uid: string, authAt: number): string => {
		const token = randomBytes(24).toString('base64url');
		pending.set(token, { uid, authAt });
		return token;
	};

	return {
		name: 'memory',

		async createUser({ email, password, displayName }) {
			if (byEmail.has(email)) {
				throw new AccountError(409, 'That email already has an account', 'email_taken', 'email');
			}

			const at = now();
			const user: IdentityUser = {
				uid: randomUUID(),
				email,
				displayName,
				// Nothing here can send a verification mail, so nothing here may
				// claim an address is verified.
				emailVerified: false,
				createdAt: at
			};
			const record: Record_ = {
				user,
				passwordHash: await hashPassword(password),
				revokedBefore: 0
			};
			byEmail.set(email, record);
			byUid.set(user.uid, record);

			return { user, idToken: issueIdToken(user.uid, at) };
		},

		async signIn(email, password) {
			const record = byEmail.get(email);
			if (!record) {
				// Same cost as a real verification, so the two are not told apart
				// with a stopwatch.
				await fakeVerify(password);
				return null;
			}
			if (!(await verifyPassword(password, record.passwordHash))) return null;

			const at = now();
			return { user: record.user, idToken: issueIdToken(record.user.uid, at) };
		},

		async createSession(credentials, expiresInMs) {
			const claim = pending.get(credentials.idToken);
			if (!claim) throw new AccountError(401, 'Sign in again', 'session_failed');
			// One exchange per token, like the real thing: an id token is a step in
			// a handshake, not a credential to keep.
			pending.delete(credentials.idToken);

			const cookie = randomBytes(32).toString('base64url');
			sessions.set(cookie, {
				uid: claim.uid,
				authAt: claim.authAt,
				expiresAt: now() + expiresInMs
			});
			return cookie;
		},

		async verifySession(cookie, checkRevoked) {
			const handle = sessions.get(cookie);
			if (!handle) return null;

			if (handle.expiresAt <= now()) {
				sessions.delete(cookie);
				return null;
			}

			const record = byUid.get(handle.uid);
			if (!record) return null;
			if (checkRevoked && handle.authAt < record.revokedBefore) return null;

			return { uid: handle.uid, email: record.user.email, authAt: handle.authAt };
		},

		async revokeSessions(uid) {
			const record = byUid.get(uid);
			if (record) record.revokedBefore = now();
			// The real driver's revocation is only observed on a `checkRevoked`
			// verification, so this one drops the handles too — otherwise a signed
			// cookie would keep passing the cheap read path, and the test that
			// covers "signed out everywhere" would be testing nothing.
			for (const [cookie, handle] of sessions) {
				if (handle.uid === uid) sessions.delete(cookie);
			}
		},

		async sendPasswordReset(email) {
			// Resolves either way: whether an address has an account is not
			// something this endpoint may disclose.
			if (!byEmail.has(email)) return;
			console.info(
				`[meridian] password reset requested for ${email}. ` +
					'No mail transport is configured on the in-memory driver — Identity Platform sends this in the real one.'
			);
		},

		async deleteUser(uid) {
			const record = byUid.get(uid);
			if (!record) return;
			byUid.delete(uid);
			byEmail.delete(record.user.email);
			for (const [cookie, handle] of sessions) {
				if (handle.uid === uid) sessions.delete(cookie);
			}
		}
	} satisfies Identity;
}
