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

import type {
	ApiAppliedMode,
	ApiList,
	ApiNote,
	ApiNoteIndexRow,
	ApiPlusPreview,
	ApiPrefs
} from '$lib/data/api';
import type { SubscriptionRecord } from '$lib/domain/billing';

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
	/**
	 * When this session's cookie expires, epoch ms: the decoded claims' `exp`
	 * in Identity Platform, the handle's expiry in memory. Absent when the
	 * driver cannot say.
	 */
	expiresAt?: number;
	/**
	 * The state a `PLUS_PREVIEW` account is viewing as, set by `hooks.server.ts`
	 * and nowhere else (`billing/preview.ts`). Entitlements and the subscription
	 * this session is answered with are built from it rather than read from the
	 * store; it is never written anywhere. Absent for everyone else.
	 */
	preview?: ApiPlusPreview;
}

export interface Identity {
	/** Human-readable driver name, logged once at startup. */
	readonly name: string;

	/** Throws `AccountError(409, 'email_taken')` when the address is in use. */
	createUser(input: {
		email: string;
		password: string;
		/** Absent when the person gave none; never an empty string. */
		displayName?: string;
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

	/**
	 * Sets a new password from the code in a reset mail's link.
	 *
	 * The caller checks the password against the form's rule first: Identity
	 * Platform's policy can hold a reset to the length but not to "one of them
	 * not a letter", and its hosted page applies only the policy. A code that is
	 * unknown, used or expired throws `reset_link_invalid`.
	 */
	confirmPasswordReset(code: string, password: string): Promise<void>;

	deleteUser(uid: string): Promise<void>;

	/**
	 * Applies a confirm, change-email or undo code from a mail's link (#324).
	 *
	 * Resolves with the address the account has afterwards, when the provider
	 * says. A code that is unknown, used, expired, of another mode — or a change
	 * to an address another account has taken since — throws one
	 * `AccountError(400, actionFailure(mode), 'action_link_invalid')`, the same
	 * for every cause, so the link cannot be used to learn who has an account.
	 */
	applyActionCode(
		mode: ApiAppliedMode,
		code: string
	): Promise<{ email?: string; uid?: string; emailVerified?: boolean }>;

	/**
	 * Sends the change-email link to `newEmail` (#328): Identity Platform's
	 * `sendOobCode` with `VERIFY_AND_CHANGE_EMAIL`. The address does not change
	 * until the link is followed.
	 *
	 * Resolves whether `newEmail` is free or already has an account — the
	 * second sends nothing — because the form must not answer who has one.
	 * `idToken` is the re-authentication's, when the caller just made one;
	 * without it the driver obtains its own for `uid`.
	 */
	requestEmailChange(uid: string, newEmail: string, idToken?: string): Promise<void>;

	/**
	 * Sends the confirmation link to the account's current address (#328):
	 * `sendOobCode` with `VERIFY_EMAIL`. Needs an ID token, and the server holds
	 * no password at that point, so the driver obtains one for `uid` itself.
	 */
	sendVerification(uid: string): Promise<void>;

	/**
	 * The account's address and whether the provider holds it as confirmed:
	 * one admin lookup by uid. `undefined` when it has no such account.
	 * Throws when the lookup fails, and the caller keeps the store's copy.
	 *
	 * The store's `emailVerified` is a copy, written when our action page
	 * applies a code; a link opened on Google's hosted page confirms the
	 * address here and nowhere else. This is how that copy is repaired
	 * (`domain/verifiedSync.ts`), only from `false` toward `true`, and only
	 * when the address is the one the store holds.
	 */
	lookupEmail(uid: string): Promise<{ email: string; emailVerified: boolean } | undefined>;

	/**
	 * Sets a signed-in account's password (#327): Identity Platform's
	 * `accounts:update`.
	 *
	 * The caller has already proved the session (`checkRevoked`), re-asked the
	 * current password when that was due, and held the new one to the form's
	 * rule. Ending the other sessions is the caller's next step, not this
	 * method's, so that the order — change, revoke, re-mint this one — is
	 * written in one place.
	 */
	changePassword(uid: string, password: string): Promise<void>;

	/**
	 * When the account's password was last set, epoch ms (#327), or
	 * `undefined` when the provider does not say. Never throws: the value
	 * only fills a line on the account page, and a read that failed shows a
	 * dash there rather than failing `/api/me`.
	 */
	passwordUpdatedAt(uid: string): Promise<number | undefined>;
}

/**
 * A subscription, as stored.
 *
 * It lives here — in the accounts store, next to the watchlist — rather than in
 * a store of its own, because what someone pays for is their private data and
 * "the accounts layer is the only thing that can read private data" is a
 * sentence this repository keeps true. `lib/server/billing/` drives Stripe; it
 * has no database of its own.
 *
 * There is no `plan` field. The plan is derived from `status` by `planOf` in
 * `domain/billing.ts`, so a lapsed subscription stops entitling the moment its
 * status changes and there is no second field that something has to remember to
 * clear.
 *
 * `customerId` is the join key: a webhook names a Stripe customer, not a uid, so
 * it is what `readByCustomer` looks an account up by.
 *
 * Two halves under two stamps (`SubscriptionRecord` in `domain/billing.ts`):
 * the subscription's fields, written from `customer.subscription.*` and our
 * own trial call under `updatedAt`, and `cardOnFile`, written from
 * `customer.updated` under `cardUpdatedAt`. The store writes each half
 * without touching the other (`putSubscription`, `putCard`), so two events
 * landing in the same second cannot overwrite each other's facts.
 */
export type StoredSubscription = SubscriptionRecord;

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
	/**
	 * Absent for an account that has never reached the checkout page, which is
	 * most of them. Absent means free — see `planOf`.
	 */
	subscription?: StoredSubscription;
	/** When a confirmation link was last sent, epoch ms; absent when none was recorded (#328). */
	verifySentAt?: number;
	/**
	 * When the launch trial was created for this account, epoch ms (#358, for
	 * #366). One trial an account: written in the same write as the trial's
	 * subscription, and never cleared.
	 */
	trialUsedAt?: number;
	/**
	 * When the account was created while the launch offer ran, epoch ms
	 * (#366). The trial that sign-up owes it: a Stripe failure at sign-up
	 * leaves this without `trialUsedAt`, and the next sign-in or `/api/me`
	 * retries while the offer still runs. An account created before the
	 * offer, or after it, never carries it — so a retry can never hand an
	 * older account a trial.
	 */
	trialOwedAt?: number;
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
		/** Set when the launch offer runs at sign-up (#366): `StoredAccount.trialOwedAt`. */
		trialOwedAt?: number;
	}): Promise<StoredAccount>;

	/** Records that the account was seen, at minute granularity. */
	touch(uid: string, at: number): Promise<void>;

	patch(
		uid: string,
		changes: { displayName?: string; prefs?: Omit<ApiPrefs, 'updatedAt'> },
		at: number
	): Promise<StoredAccount>;

	/** Replaces a list's symbols wholesale, and its name when one is given. */
	putList(
		uid: string,
		id: string,
		input: { name?: string; symbols: string[] },
		at: number
	): Promise<ApiList>;

	/**
	 * Adds a list after the others, with the id the caller set (#317).
	 *
	 * The cap is checked inside the write (`assertRoomForList`), against the
	 * count the write itself reads, so two tabs creating at once cannot both
	 * pass on a stale one. Throws `InvalidInput('lists_full')` past it.
	 */
	createList(
		uid: string,
		input: { id: string; name: string; symbols: string[] },
		at: number,
		max: number
	): Promise<ApiList>;

	/**
	 * Removes a list. `false` when the account has no such list; throws
	 * `InvalidInput('list_last')` rather than remove the account's last one,
	 * checked inside the write as `createList` checks the cap.
	 */
	deleteList(uid: string, id: string): Promise<boolean>;

	/**
	 * The account a Stripe customer belongs to, or `null`.
	 *
	 * The one lookup in this interface that is not keyed by uid, and it exists
	 * because a webhook has no uid to offer — Stripe knows a customer. `null` is
	 * an ordinary answer: a customer whose account has since been deleted is a
	 * real state, and the webhook handler treats it as nothing to do rather than
	 * as a failure worth retrying.
	 */
	readByCustomer(customerId: string): Promise<StoredAccount | null>;

	/**
	 * Writes the subscription's half of the record, wholesale — every field but
	 * `cardOnFile` and `cardUpdatedAt`, which it leaves as stored.
	 *
	 * Wholesale within its half because a webhook carries the subscription's
	 * complete state, and merging fields from two events delivered out of order
	 * would produce a record that never existed at Stripe. The caller decides
	 * whether the write should happen at all — see `withSubscription`.
	 *
	 * `trialUsedAt`, when given, is written on the account in the same write:
	 * the trial and the fact that it was used land together or not at all.
	 */
	putSubscription(
		uid: string,
		subscription: StoredSubscription,
		extra?: { trialUsedAt?: number }
	): Promise<void>;

	/**
	 * Writes the card's half — `cardOnFile` and `cardUpdatedAt` — and nothing
	 * else. The caller decides whether it should happen — see `withCard`.
	 */
	putCard(uid: string, card: { cardOnFile: boolean; cardUpdatedAt: number }): Promise<void>;

	/** Deletes the profile and everything under it. */
	deleteAll(uid: string): Promise<void>;

	/* ---- Notes (`design/notes.md`, section 9) ----------------------------
	 *
	 * One record per account per symbol, holding that name's notes (at most
	 * `NOTES_PER_SYMBOL`). Every change is one atomic read-modify-write of that
	 * record, made with `withNote` / `withoutNote` from `domain/notes.ts` so
	 * both drivers keep the same order, cap and emptiness rule. `symbol` is
	 * already checked against `SYMBOL` by the caller.
	 */

	/** One name's notes, newest first by `writtenAt`; `[]` for none. */
	readNotes(uid: string, symbol: string): Promise<ApiNote[]>;

	/** Every name with notes: its count and its newest note, the newest name first. */
	listNoteSymbols(uid: string): Promise<ApiNoteIndexRow[]>;

	/**
	 * Adds a note (`expect: 'new'`; past the cap throws `InvalidInput`) or
	 * replaces the one with its id (`'existing'`). Answers the note as stored,
	 * or `null` when an edit's note is not there — so an edit racing a delete
	 * never brings the note back.
	 */
	putNote(uid: string, symbol: string, note: ApiNote, expect: 'new' | 'existing'): Promise<ApiNote | null>;

	/** Removes a note; `false` when it was not there. A name's last note takes its record with it. */
	deleteNote(uid: string, symbol: string, id: string): Promise<boolean>;

	/** Removes a name's every note, and its record; `false` when it had none. */
	deleteNotes(uid: string, symbol: string): Promise<boolean>;

	/**
	 * Writes the address facts the identity provider owns (#328): the address
	 * and whether it is confirmed after a mail's link applied, or when a
	 * confirmation was sent. A copy, kept so `/api/me` needs no round trip to
	 * Identity Platform; it is written whenever the original changes. Does
	 * nothing for an account with no profile.
	 */
	setEmail(
		uid: string,
		changes: { email?: string; emailVerified?: boolean; verifySentAt?: number }
	): Promise<void>;
}
