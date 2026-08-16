/**
 * The two things an account needs from the outside world, as interfaces.
 *
 * `Identity` is credentials and sessions; `AccountStore` is the personal data
 * behind them. Both are ports rather than direct calls to Google, for one
 * reason that is worth more than the indirection costs: **the account layer has
 * to be testable without a cloud project.** `npm test` runs against in-memory
 * drivers, in about a second, with no network and no credentials — the same
 * property the market layer gets from `src/lib/domain/` being pure.
 *
 * It is not an abstraction over vendors, and it should not grow into one. Each
 * method exists because a route needs it; nothing here is speculative
 * portability. The real driver is Identity Platform and Firestore, exactly as
 * the design specifies, and the in-memory one exists so that a clone of this
 * repository still runs.
 */

import type { ApiList, ApiPrefs } from '$lib/data/api';

/**
 * A failure with a status attached.
 *
 * Thrown by drivers and by the operations above them, and turned into a
 * response in exactly one place — `respondToAccountError` in `index.ts`. The
 * `code` is what a client branches on; the message is what it renders.
 */
export class AccountError extends Error {
	status: number;
	code: string;
	field: string | undefined;

	constructor(status: number, message: string, code: string, field?: string) {
		super(message);
		this.name = 'AccountError';
		this.status = status;
		this.code = code;
		this.field = field;
	}
}

/** An account as the identity provider knows it. Never carries a credential. */
export interface IdentityUser {
	uid: string;
	email: string;
	displayName?: string;
	emailVerified: boolean;
	createdAt: number;
}

/**
 * The short-lived token a sign-in produces.
 *
 * It exists for exactly one step — exchanging it for a session cookie — and is
 * never stored, never logged and never sent to the browser. Identity Platform's
 * refresh token is discarded outright at the same point: holding one would mean
 * holding the ability to mint credentials for someone else's account.
 */
export interface Credentials {
	user: IdentityUser;
	idToken: string;
}

/** What a verified session cookie tells us. */
export interface Session {
	uid: string;
	email: string;
	/** When the underlying sign-in happened, epoch ms. */
	authAt: number;
}

export interface Identity {
	/** Human-readable driver name, logged once at startup. */
	readonly name: string;

	/** Throws `AccountError(409, 'email_taken')` when the address is in use. */
	createUser(input: {
		email: string;
		password: string;
		displayName: string;
	}): Promise<Credentials>;

	/**
	 * Verifies a password.
	 *
	 * Returns `null` for *any* failure a caller must not distinguish — no such
	 * user, wrong password, disabled account. Telling those apart is the
	 * enumeration oracle the sign-in route exists to avoid, so the port refuses
	 * to carry the difference rather than trusting each caller to discard it.
	 */
	signIn(email: string, password: string): Promise<Credentials | null>;

	/** Mints the cookie value. `expiresInMs` is the server-side lifetime. */
	createSession(credentials: Credentials, expiresInMs: number): Promise<string>;

	/**
	 * Verifies a cookie value, or returns `null`.
	 *
	 * `checkRevoked` costs a round trip and is passed only on writes — the
	 * design's trade, and its stated residual: a stolen cookie can read profile
	 * data until it expires or a write is attempted.
	 */
	verifySession(cookie: string, checkRevoked: boolean): Promise<Session | null>;

	/** Ends every session for the account — the "sign out everywhere" button. */
	revokeSessions(uid: string): Promise<void>;

	/**
	 * Sends the reset mail.
	 *
	 * Resolves for an address with no account, because whether one exists is not
	 * something this endpoint may disclose.
	 */
	sendPasswordReset(email: string): Promise<void>;

	deleteUser(uid: string): Promise<void>;
}

/** Profile, preferences and lists, as stored. */
export interface StoredAccount {
	uid: string;
	email: string;
	displayName?: string;
	emailVerified: boolean;
	createdAt: number;
	lastSeenAt: number;
	prefs: ApiPrefs;
	lists: ApiList[];
}

export interface AccountStore {
	readonly name: string;

	read(uid: string): Promise<StoredAccount | null>;

	/**
	 * Creates the profile, its preferences and its first list.
	 *
	 * One call rather than three, because an account without a preferences
	 * document is a shape the rest of the code is entitled to assume cannot
	 * exist. `seed` is the starting watchlist; an empty array is a legitimate
	 * value and means the tape could not be read at sign-up.
	 */
	create(input: {
		uid: string;
		email: string;
		displayName?: string;
		emailVerified: boolean;
		createdAt: number;
		seed: string[];
	}): Promise<StoredAccount>;

	/** Records that the account was seen, at minute granularity. */
	touch(uid: string, at: number): Promise<void>;

	patch(
		uid: string,
		changes: { displayName?: string; prefs?: Omit<ApiPrefs, 'updatedAt'> },
		at: number
	): Promise<StoredAccount>;

	/** Replaces a list's symbols wholesale. Creates it if it does not exist. */
	putList(
		uid: string,
		id: string,
		input: { name?: string; symbols: string[] },
		at: number
	): Promise<ApiList>;

	/** Deletes the profile and everything under it. */
	deleteAll(uid: string): Promise<void>;
}
