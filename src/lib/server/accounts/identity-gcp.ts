/**
 * Identity Platform, driven from this server.
 *
 * The unusual half of the design's recommendation is not *which* identity
 * provider but **where it is called from**. The Firebase JS SDK in the browser
 * is the idiomatic path; this deliberately does not take it. Reasons, in order:
 *
 * 1. **No token is reachable from JavaScript.** The browser holds an `httpOnly`
 *    session cookie and nothing else, so an XSS in the app cannot walk off with
 *    a credential. The SDK keeps tokens in IndexedDB, which script can read.
 * 2. **One wire contract.** The browser talks to `/api/*` and only `/api/*`,
 *    which is the seam `data/api.ts` exists to protect. A second network client
 *    with its own source of truth would route around it.
 * 3. **We can throttle.** See the note below — this cuts both ways, and the
 *    cost of it is `throttle.ts`.
 *
 * ## Two APIs, because they do different jobs
 *
 * - The **REST endpoints** (`identitytoolkit.googleapis.com`) are the ones that
 *   take a password. They need the project's browser API key, which is not a
 *   secret — it identifies the project, it does not authorise anything.
 * - The **Admin SDK** mints and verifies session cookies, revokes, and deletes.
 *   It authenticates with the service account the process runs as, which in
 *   production is the VM's — the one `deploy/bootstrap.sh` creates.
 *
 * ## The cost of calling from the server
 *
 * Every attempt arrives at Identity Platform from our server's egress address,
 * so its own per-IP abuse heuristics see one client rather than thousands. The
 * throttle in `throttle.ts` is not belt-and-braces; it is the replacement for a
 * defence this architecture switches off.
 */

import type { ApiAppliedMode } from '$lib/data/api';
import { actionFailure, addressAfter } from '$lib/domain/accountAction';
import { AccountError } from './ports';
import type { Identity, IdentityUser, Session } from './ports';
import { accountsConfig } from './config';

/** Identity Platform's `requestType` for each mode the action page applies. */
const REQUEST_TYPE: Record<ApiAppliedMode, string> = {
	verifyEmail: 'VERIFY_EMAIL',
	verifyAndChangeEmail: 'VERIFY_AND_CHANGE_EMAIL',
	recoverEmail: 'RECOVER_EMAIL'
};

const IDENTITY_REST = 'https://identitytoolkit.googleapis.com/v1/accounts';

/** Long enough to fail a hung socket, short enough not to hold a handler open. */
const TIMEOUT_MS = 10_000;

interface SignInResponse {
	idToken: string;
	localId: string;
	email: string;
	displayName?: string;
	registered?: boolean;
}

/**
 * Calls one REST endpoint.
 *
 * Google's failures arrive as `{ error: { message: 'EMAIL_EXISTS' } }`, and the
 * mapping of those codes onto ours is the only interesting part of this file —
 * see `translate`.
 */
async function rest<T>(
	method: string,
	body: Record<string, unknown>,
	{ token = true }: { token?: boolean } = {}
): Promise<T> {
	const { apiKey } = accountsConfig();
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

	let response: Response;
	try {
		response = await fetch(`${IDENTITY_REST}:${method}?key=${encodeURIComponent(apiKey)}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			// `token: false` for a call whose tokens would only be thrown away.
			body: JSON.stringify(token ? { ...body, returnSecureToken: true } : body),
			signal: controller.signal
		});
	} catch (e) {
		const aborted = e instanceof Error && e.name === 'AbortError';
		throw new AccountError(
			503,
			aborted ? 'Sign-in timed out — try again' : 'Sign-in is unavailable — try again',
			'identity_unreachable'
		);
	} finally {
		clearTimeout(timer);
	}

	const payload = (await response.json().catch(() => ({}))) as {
		error?: { message?: string };
	} & T;

	if (!response.ok) throw translate(payload.error?.message ?? '', response.status);
	return payload;
}

/**
 * Google's error strings, as ours.
 *
 * `INVALID_LOGIN_CREDENTIALS` is what a modern project returns for both a wrong
 * password and an unknown address — Google closed that enumeration hole itself.
 * Older projects still answer `EMAIL_NOT_FOUND`, so both are collapsed here
 * rather than relying on a project-level setting we do not control.
 */
function translate(code: string, status: number): AccountError {
	const head = code.split(' :')[0] ?? code;

	switch (head) {
		case 'EMAIL_EXISTS':
			return new AccountError(409, 'That email already has an account', 'email_taken', 'email');
		case 'INVALID_LOGIN_CREDENTIALS':
		case 'EMAIL_NOT_FOUND':
		case 'INVALID_PASSWORD':
		case 'MISSING_PASSWORD':
			return new AccountError(401, 'Email or password is incorrect', 'bad_credentials');
		case 'USER_DISABLED':
			return new AccountError(403, 'That account has been disabled', 'account_disabled');
		case 'WEAK_PASSWORD':
			// The policy configured in Identity Platform disagreed with ours. The
			// sentence stays the form's sentence rather than Google's, because the
			// form is what has to be satisfied.
			return new AccountError(
				422,
				'Use at least 10 characters, one of them not a letter',
				'password_weak',
				'password'
			);
		case 'TOO_MANY_ATTEMPTS_TRY_LATER':
			return new AccountError(429, 'Too many attempts — wait a moment', 'rate_limited');
		case 'INVALID_OOB_CODE':
		case 'EXPIRED_OOB_CODE':
			return new AccountError(
				400,
				'This reset link has expired or was already used — ask for a new one',
				'reset_link_invalid'
			);
		case 'INVALID_EMAIL':
			return new AccountError(422, 'That does not look like an email address', 'email_invalid', 'email');
		default:
			return new AccountError(
				status >= 500 ? 503 : 400,
				'Sign-in is unavailable — try again',
				'identity_error'
			);
	}
}

/** The Admin SDK, initialised once, lazily — importing it costs ~300ms. */
async function admin() {
	const { projectId } = accountsConfig();
	const [{ getApps, initializeApp, applicationDefault }, { getAuth }] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/auth')
	]);

	// On the VM, application-default credentials are its service account, from
	// the metadata server. Locally they are whatever `gcloud auth
	// application-default login` left behind.
	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return getAuth(app);
}

/**
 * An ID token for `uid`, without the password (#328).
 *
 * `sendOobCode` sends `VERIFY_EMAIL` and `VERIFY_AND_CHANGE_EMAIL` only for an
 * ID token; a service account's credential can make the link
 * (`returnOobLink`) but not send it, and Meridian has no mail transport of
 * its own. So the Admin SDK mints a custom token and it is exchanged here,
 * server-side, for an ID token that lives for this one call. Its refresh token
 * is discarded with the response, as a sign-in's is.
 *
 * The minted token's `auth_time` is now, so Identity Platform's own
 * recent-login check is satisfied by construction: `reauthDue` on the
 * session's sign-in, in `index.ts`, is the recency check, and runs first.
 *
 * Signing needs `iam.serviceAccounts.signBlob` on the VM's own service account
 * and the IAM Credentials API (`deploy/bootstrap.sh`). A refusal there is an
 * outage of this one feature, said as one.
 */
async function idTokenFor(uid: string): Promise<string> {
	let token: string;
	try {
		token = await (await admin()).createCustomToken(uid);
	} catch (e) {
		// Our own failure, never a 204 that sent nothing: a missing grant must
		// look like an outage, not like a working feature (lead, #328).
		const words = e instanceof Error ? e.message : String(e);
		console.error('[meridian] custom token could not be signed', e);
		throw new AccountError(502, `Email is unavailable — ${words}`, 'identity_unreachable');
	}
	const { idToken } = await rest<{ idToken: string }>('signInWithCustomToken', { token });
	return idToken;
}

function toUser(response: SignInResponse, createdAt: number, emailVerified = false): IdentityUser {
	const user: IdentityUser = {
		uid: response.localId,
		email: response.email,
		emailVerified,
		createdAt
	};
	if (response.displayName) user.displayName = response.displayName;
	return user;
}

/**
 * The service account's OAuth token, held until a minute before it expires.
 *
 * Only `passwordUpdatedAt` needs it: the Admin SDK reads an account through
 * `accounts:lookup` and drops that field from the `UserRecord` it builds, so
 * the lookup is made here, as the project's admin, with the credential the SDK
 * itself was initialised with.
 */
let adminToken: { value: string; until: number } | undefined;

async function adminAccessToken(): Promise<string> {
	if (adminToken && adminToken.until > Date.now()) return adminToken.value;
	await admin();
	const { getApps } = await import('firebase-admin/app');
	const credential = getApps()[0]?.options.credential;
	if (!credential) throw new Error('No Admin SDK credential to read the account with');
	const token = await credential.getAccessToken();
	adminToken = {
		value: token.access_token,
		until: Date.now() + Math.max(0, token.expires_in - 60) * 1000
	};
	return adminToken.value;
}

/** `accounts:lookup` as the project's admin, for the fields the SDK leaves out. */
async function lookupAccount(uid: string): Promise<{ passwordUpdatedAt?: unknown } | undefined> {
	const { projectId } = accountsConfig();
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const response = await fetch(
			`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:lookup`,
			{
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${await adminAccessToken()}`
				},
				body: JSON.stringify({ localId: [uid] }),
				signal: controller.signal
			}
		);
		if (!response.ok) return undefined;
		const payload = (await response.json()) as { users?: { passwordUpdatedAt?: unknown }[] };
		return payload.users?.[0];
	} finally {
		clearTimeout(timer);
	}
}

export function gcpIdentity(): Identity {
	return {
		name: 'identity-platform',

		async createUser({ email, password, displayName }) {
			const created = await rest<SignInResponse>('signUp', { email, password });

			// The display name is a second call because `signUp` does not take one,
			// and no call at all when there is no name to set.
			// Failing here would leave an account that exists and cannot be named,
			// so the update is best-effort and the name is carried locally either
			// way — a missing display name is cosmetic; a failed sign-up is not.
			if (displayName) {
				try {
					await rest('update', { idToken: created.idToken, displayName });
				} catch {
					// Deliberately swallowed. `store.create` records the name too, and
					// that copy is the one `/api/me` reads.
				}
			}

			return {
				user: { ...toUser(created, Date.now()), ...(displayName ? { displayName } : {}) },
				idToken: created.idToken
			};
		},

		async signIn(email, password) {
			try {
				const response = await rest<SignInResponse>('signInWithPassword', { email, password });
				return { user: toUser(response, Date.now()), idToken: response.idToken };
			} catch (e) {
				// `null` for anything that means "these credentials do not work",
				// so the route cannot accidentally tell the two apart. Everything
				// else — a timeout, a 500 from Google — must still surface.
				if (e instanceof AccountError && e.code === 'bad_credentials') return null;
				throw e;
			}
		},

		async createSession(credentials, expiresInMs) {
			const auth = await admin();
			return auth.createSessionCookie(credentials.idToken, { expiresIn: expiresInMs });
		},

		async verifySession(cookie, checkRevoked) {
			try {
				const auth = await admin();
				// Without `checkRevoked` this is a local signature check against
				// Google's cached public certificates — no network call, cheap enough
				// to run on every request including the price polls.
				const claims = await auth.verifySessionCookie(cookie, checkRevoked);
				return {
					uid: claims.uid,
					email: typeof claims.email === 'string' ? claims.email : '',
					authAt: (claims.auth_time ?? 0) * 1000,
					// The cookie's own expiry, so the account page says when this
					// session ends rather than assuming the five-day kind.
					...(typeof claims.exp === 'number' ? { expiresAt: claims.exp * 1000 } : {})
				} satisfies Session;
			} catch {
				// Expired, revoked, malformed, or signed by another project. All of
				// them mean the same thing to a caller: there is no session.
				return null;
			}
		},

		async revokeSessions(uid) {
			const auth = await admin();
			await auth.revokeRefreshTokens(uid);
		},

		async sendPasswordReset(email) {
			try {
				await rest('sendOobCode', { requestType: 'PASSWORD_RESET', email });
			} catch (e) {
				// An address with no account answers `EMAIL_NOT_FOUND`, which this
				// endpoint must not disclose. Anything else is a real fault.
				if (e instanceof AccountError && e.code === 'bad_credentials') return;
				throw e;
			}
		},

		async confirmPasswordReset(code, password) {
			// Identity Platform marks the account's tokens invalid as of now, so
			// existing sessions fail their next `checkRevoked` verification.
			await rest('resetPassword', { oobCode: code, newPassword: password });
		},

		async deleteUser(uid) {
			const auth = await admin();
			await auth.deleteUser(uid);
		},

		async applyActionCode(mode, code) {
			// Every refusal is the one sentence: a used code and a change to an
			// address taken since (`EMAIL_EXISTS`) must not be told apart. A
			// throttle or an outage keeps its own status and words.
			const refused = () => new AccountError(400, actionFailure(mode), 'action_link_invalid');
			const keep = (e: unknown) =>
				e instanceof AccountError && (e.status === 429 || e.status >= 500) ? e : refused();

			// `resetPassword` with a code and no password only reads it — the
			// REST half of the SDK's `checkActionCode` — so a code of another
			// kind is refused here, before anything is applied.
			let checked: { requestType?: string; email?: string; newEmail?: string };
			try {
				checked = await rest('resetPassword', { oobCode: code }, { token: false });
			} catch (e) {
				throw keep(e);
			}
			if (checked.requestType !== REQUEST_TYPE[mode]) throw refused();

			let applied: { email?: string; localId?: string; emailVerified?: boolean };
			try {
				applied = await rest('update', { oobCode: code }, { token: false });
			} catch (e) {
				throw keep(e);
			}

			// `localId` and `emailVerified` are what the store's copy is synced
			// from (#328): the route is signed out, so the code is the only
			// thing that says whose account just changed.
			const email = addressAfter(mode, checked) ?? applied.email;
			return {
				...(email ? { email } : {}),
				...(applied.localId ? { uid: applied.localId } : {}),
				...(typeof applied.emailVerified === 'boolean' ? { emailVerified: applied.emailVerified } : {})
			};
		},

		async requestEmailChange(uid, newEmail, idToken) {
			const token = idToken ?? (await idTokenFor(uid));
			try {
				await rest('sendOobCode', { requestType: 'VERIFY_AND_CHANGE_EMAIL', idToken: token, newEmail }, { token: false });
			} catch (e) {
				// A taken address answers `EMAIL_EXISTS` (measured against the
				// Auth emulator, #328). Swallowed: the answer must be the same as
				// for a free one, and nothing is sent either way. Only that: the
				// exchange failing, a 5xx, a 429 or a timeout keep their status.
				if (e instanceof AccountError && e.code === 'email_taken') return;
				throw e;
			}
		},

		async sendVerification(uid) {
			const idToken = await idTokenFor(uid);
			await rest('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken }, { token: false });
		},

		async lookupEmail(uid) {
			// The Admin SDK's `getUser` is `accounts:lookup` as the project's
			// admin. An unknown uid is "no such account", not a failure.
			try {
				const user = await (await admin()).getUser(uid);
				return { email: user.email ?? '', emailVerified: user.emailVerified === true };
			} catch (e) {
				if ((e as { code?: unknown })?.code === 'auth/user-not-found') return undefined;
				throw e;
			}
		},

		async changePassword(uid, password) {
			// The Admin SDK's `updateUser` is `accounts:update` as the project's
			// admin, which needs no ID token — so a session inside the re-auth
			// window can change its password without one. Identity Platform
			// marks the account's tokens invalid as of now, which the caller's
			// `revokeSessions` then makes certain of.
			const auth = await admin();
			await auth.updateUser(uid, { password });
		},

		async passwordUpdatedAt(uid) {
			try {
				// Milliseconds, as a number, in `accounts:lookup`'s answer.
				const at = Number((await lookupAccount(uid))?.passwordUpdatedAt);
				return Number.isFinite(at) && at > 0 ? at : undefined;
			} catch (e) {
				console.warn('[meridian] passwordUpdatedAt lookup failed', e);
				return undefined;
			}
		}
	} satisfies Identity;
}
