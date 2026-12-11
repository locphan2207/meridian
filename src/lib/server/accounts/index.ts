/**
 * The account operations, and the one place a failure becomes a response.
 *
 * Routes under `src/routes/api/auth/` and `src/routes/api/me/` are four lines
 * each: read the body, call one of these, hand back JSON. Everything
 * interesting is here, which is what makes it testable without a request — the
 * suite in `accounts.test.ts` calls these functions directly against the
 * in-memory drivers.
 *
 * ## What a failed sign-in is allowed to say
 *
 * "Email or password is incorrect", for both, always — and the same shape and
 * roughly the same latency either way. Distinguishing them turns the form into
 * a membership oracle, and whether a given person has an account on a trading
 * product is not public information. The identity port refuses to carry the
 * difference at all, so no caller here can leak it by accident.
 *
 * Sign-up cannot keep that promise and does not pretend to: an address that is
 * taken has to be reported as taken, or the sign-in afterwards fails
 * mysteriously. The mitigation there is the throttle.
 */

import { randomUUID } from 'node:crypto';
import { json } from '@sveltejs/kit';
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import type {
	ApiAccount,
	ApiActionResult,
	ApiError,
	ApiList,
	ApiLockedList,
	ApiNote,
	ApiNoteIndexAnswer,
	ApiProfilePatch,
	ApiSymbolNotes,
	ApiUser,
	PlusFeature
} from '$lib/data/api';
import { actionCode, actionFailure, appliedMode } from '$lib/domain/accountAction';
import {
	applyPrefsPatch,
	assertPassword,
	reauthDue,
	sessionWasRemembered,
	initialsOf,
	InvalidInput,
	FREE_LISTS,
	LIST_ID,
	normaliseListName,
	normaliseEmail,
	normaliseName,
	requireName,
	normaliseSymbols,
	seedList,
	SYMBOL
} from '$lib/domain/account';
import { easternDate } from '$lib/domain/extendedBasis';
import { parseNoteCreate, parseNotePatch } from '$lib/domain/notes';
import { lookupDue, repairsTo } from '$lib/domain/verifiedSync';
import { denialFor, openLists } from '$lib/domain/billing';
import { noteIndexLocked } from '$lib/domain/lockedAnswers';
import { entitlementsFor, forgetPlan, subscriptionFor } from '$lib/server/billing/entitlements';
import { syncCustomerEmail } from '$lib/server/billing/customer';
import { launchOffer } from '$lib/server/billing/offer';
import { launchTrial } from '$lib/server/billing/trial';
import { BillingError } from '$lib/server/billing/ports';
import { screenerUniverse } from '$lib/server/tape';
import type { ApiAccountExport, ApiExportedNotes } from '$lib/data/api';
import { exportFileName, fileDate, SERVER_FILE_ZONE } from '$lib/domain/accountExport';
import { accountsConfig } from './config';
import { accounts } from './drivers';
import { AccountError } from './ports';
import type { Session, StoredAccount } from './ports';
import { clearSessionCookie, setSessionCookie } from './session';
import {
	forget,
	RESET_PER_EMAIL,
	SIGNIN_PER_EMAIL,
	SIGNIN_PER_IP,
	SIGNUP_PER_IP,
	throttle,
	Throttled,
	VERIFY_PER_ACCOUNT,
	EMAIL_CHANGE_PER_ACCOUNT
} from './throttle';

/** What a route hands the operations: the cookie jar and who is calling. */
export interface Caller {
	cookies: Cookies;
	ip: string;
}

/**
 * The caller, from a request event.
 *
 * `getClientAddress()` throws rather than guessing when the adapter cannot work
 * one out, and a throttle key is not worth failing a sign-in over — so an
 * unknown address becomes one shared bucket. That is strictly safer than the
 * alternative of no bucket, and it is why `ADDRESS_HEADER` is set on the Cloud
 * Run service: without it every visitor shares this one.
 */
export function callerOf(event: RequestEvent): Caller {
	let ip = 'unknown';
	try {
		ip = event.getClientAddress();
	} catch {
		// Left as 'unknown'.
	}
	return { cookies: event.cookies, ip };
}

/* ---- Responses ---------------------------------------------------------- */

/**
 * Account data is never cacheable — not by a CDN, not by the browser's
 * back/forward cache. The market routes spend their time choosing a TTL; this
 * one exists to make sure there is not one.
 */
export function privateJson<T>(data: T, status = 200): Response {
	return json(data, {
		status,
		headers: { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff' }
	});
}

/**
 * Every failure the account layer can produce, as one body shape.
 *
 * `ApiError` is what the app's `isApiError` guard already reads, extended with
 * `field` so a form knows which input to mark and `code` so a client can branch
 * without matching prose. An unexpected throw becomes a bare 500: a stack frame
 * or a Firestore path tells an attacker about the system and the reader nothing.
 */
export function accountFailure(e: unknown): Response {
	if (e instanceof InvalidInput) {
		return privateJson<ApiError>({ error: e.message, status: 422, code: e.code, field: e.field }, 422);
	}

	// A Plus refusal — a note write, a third list, a locked list — in the
	// repo's `{ error, source, status }` with the code beside it.
	if (e instanceof BillingError && e.status === 402) {
		return privateJson<ApiError>({ error: e.message, source: 'plus', status: 402, code: e.code }, 402);
	}

	if (e instanceof AccountError) {
		return privateJson<ApiError>(
			{ error: e.message, status: e.status, code: e.code, field: e.field },
			e.status
		);
	}

	if (e instanceof Throttled) {
		return json(
			{ error: e.message, status: 429, code: 'rate_limited' } satisfies ApiError,
			{
				status: 429,
				headers: {
					'Cache-Control': 'no-store, private',
					'Retry-After': String(e.retryAfterSeconds)
				}
			}
		);
	}

	console.error('[meridian] account error', e);
	return privateJson<ApiError>({ error: 'Something went wrong — try again', status: 500 }, 500);
}

/**
 * Reads a JSON body, refusing anything else.
 *
 * Requiring `application/json` on every mutation means a cross-origin attempt
 * needs a preflight, which is the second lock behind `SameSite=Lax` and
 * SvelteKit's own origin check. A cross-site `<form>` cannot send this header.
 */
export async function readBody<T>(request: Request): Promise<T> {
	const type = request.headers.get('content-type') ?? '';
	if (!/^application\/json\b/i.test(type)) {
		throw new AccountError(415, 'Send a JSON body', 'unsupported_media_type');
	}

	try {
		const parsed: unknown = await request.json();
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			throw new AccountError(400, 'Request body must be a JSON object', 'malformed_json');
		}
		return parsed as T;
	} catch (e) {
		if (e instanceof AccountError) throw e;
		throw new AccountError(400, 'Request body is not valid JSON', 'malformed_json');
	}
}

/* ---- Shaping ------------------------------------------------------------ */

/**
 * What the account page says about this session and this password, beside
 * the stored account: the cookie's expiry, and Identity Platform's
 * `passwordUpdatedAt` (#327). Either may be absent, and is then left off.
 */
export interface SessionFacts {
	sessionEndsAt?: number;
	passwordUpdatedAt?: number;
}

function toUser(stored: StoredAccount, authAt: number, facts: SessionFacts = {}): ApiUser {
	const user: ApiUser = {
		uid: stored.uid,
		email: stored.email,
		emailVerified: stored.emailVerified,
		initials: initialsOf(stored.displayName, stored.email),
		createdAt: stored.createdAt,
		authAt
	};
	if (stored.displayName) user.displayName = stored.displayName;
	if (stored.verifySentAt !== undefined) user.verifySentAt = stored.verifySentAt;
	if (facts.sessionEndsAt !== undefined) user.sessionEndsAt = facts.sessionEndsAt;
	if (facts.passwordUpdatedAt !== undefined) user.passwordUpdatedAt = facts.passwordUpdatedAt;
	return user;
}

/**
 * The account as its owner sees it, entitlements included.
 *
 * `entitlementsFor` is imported from the billing layer rather than computed here
 * so that what `/api/me` reports and what the route layer enforces are the same
 * table. A second copy would be a paywall that disagrees with itself.
 *
 * `authAt` is the session's, not the account's: the verified cookie's sign-in
 * time, or now for the sign-in or sign-up that is answering.
 */
export function toAccount(
	stored: StoredAccount,
	authAt: number,
	facts: SessionFacts = {},
	preview?: Session['preview']
): ApiAccount {
	// `preview`: a `PLUS_PREVIEW` account's chosen state, answered in place of
	// the stored subscription and never written (`billing/preview.ts`).
	const entitlements = entitlementsFor(stored.subscription, preview);
	const open = openLists(stored.lists, entitlements.lists);
	const account: ApiAccount = {
		user: toUser(stored, authAt, facts),
		prefs: stored.prefs,
		// Lists past the plan's cap are kept, not deleted (owner, 7 December
		// 2026): their names and counts are listed so the switcher can draw the
		// lock, and their symbols are withheld — the server is the gate.
		lists: stored.lists.map((list) => (open.has(list.id) ? list : lockedList(list))),
		entitlements
	};

	const subscription = subscriptionFor(stored.subscription, preview);
	if (subscription) account.subscription = subscription;

	return account;
}

/** A list kept behind the lock: its name, count and date, never its symbols. */
function lockedList(list: ApiList): ApiLockedList {
	return { id: list.id, name: list.name, count: list.symbols.length, updatedAt: list.updatedAt, locked: true };
}

/** Refuses a Plus feature this account's plan does not carry; nothing at all while billing is off. */
function requirePlus(stored: StoredAccount, feature: PlusFeature, preview?: Session['preview']): void {
	if (!entitlementsFor(stored.subscription, preview).features.includes(feature)) {
		throw new BillingError(402, denialFor(feature), 'payment_required');
	}
}

/* ---- Sign-up and sign-in ------------------------------------------------ */

/**
 * The eight names a new account starts on when it brings no list of its own.
 *
 * A sign-up that sends this browser's list starts from it (`seedList`); one
 * that sends none, or only entries that are not tickers, starts here. The
 * design asks for the eight largest names on the *live* tape rather than
 * eight typed into a constant — the same gesture the rail's empty state
 * already offers, so a new account opens onto the market as it is.
 *
 * It reads through the same cache every market route uses, so this is usually
 * free. A failure seeds nothing: a sign-up must not fail because Nasdaq was
 * slow, and an empty rail has an empty state that offers exactly this.
 */
async function seedSymbols(): Promise<string[]> {
	try {
		const rows = await screenerUniverse(8);
		return rows.map((row) => row.symbol);
	} catch {
		return [];
	}
}

/**
 * A new account's first list: the browser's, when it brings one with a
 * ticker in it, else the tape's eight. Never an error — a sign-up is not
 * refused over its seed, and nothing about it depends on the address.
 */
async function seedOf(browser: unknown): Promise<string[]> {
	const seed = seedList(browser);
	return seed.length ? seed : seedSymbols();
}

/** Mints this browser's session, and answers with when it ends, epoch ms. */
async function establish(
	caller: Caller,
	credentials: Awaited<ReturnType<ReturnType<typeof accounts>['identity']['signIn']>>,
	remember: boolean
): Promise<number> {
	if (!credentials) throw new AccountError(401, 'Email or password is incorrect', 'bad_credentials');

	const { identity } = accounts();
	const { sessionMs, shortSessionMs } = accountsConfig();
	const lifetime = remember ? sessionMs : shortSessionMs;

	const minted = Date.now();
	const cookie = await identity.createSession(credentials, lifetime);

	setSessionCookie(caller.cookies, {
		value: cookie,
		...(remember ? { maxAgeMs: lifetime } : {})
	});
	// The refresh token Identity Platform returned is not stored anywhere and
	// goes out of scope here. Keeping one would mean keeping the ability to mint
	// credentials for someone else's account.
	return minted + lifetime;
}

export async function signUp(
	body: {
		fullName?: unknown;
		email?: unknown;
		password?: unknown;
		remember?: unknown;
		watchlist?: unknown;
	},
	caller: Caller
): Promise<ApiAccount> {
	throttle(`signup:${caller.ip}`, SIGNUP_PER_IP);

	const displayName = normaliseName(body.fullName);
	const email = normaliseEmail(body.email);
	const password = assertPassword(body.password);

	const { identity, store } = accounts();
	const credentials = await identity.createUser({ email, password, displayName });
	const authAt = Date.now();

	const createdAt = Date.now();
	const created = await store.create({
		uid: credentials.user.uid,
		email,
		displayName,
		emailVerified: credentials.user.emailVerified,
		createdAt,
		seed: await seedOf(body.watchlist),
		// Decided here, on the server, by the same switch `/api/plus` reads: a
		// form loaded before the offer's last day and sent after it makes a
		// Free account (#366).
		...(launchOffer(createdAt) ? { trialOwedAt: createdAt } : {})
	});
	forgetPlan(created.uid);
	// The launch trial, after the account exists. Never throws: a Stripe
	// failure leaves the account Free, logged, and the next sign-in retries.
	const stored = await launchTrial(created, createdAt);

	const [sessionEndsAt, passwordUpdatedAt] = await Promise.all([
		establish(caller, credentials, body.remember === true),
		identity.passwordUpdatedAt(credentials.user.uid)
	]);
	return toAccount(stored, authAt, { sessionEndsAt, passwordUpdatedAt });
}

export async function signIn(
	body: { email?: unknown; password?: unknown; remember?: unknown },
	caller: Caller
): Promise<ApiAccount> {
	// Counted before validation, so sending junk in between does not reset the
	// attacker's budget.
	throttle(`signin-ip:${caller.ip}`, SIGNIN_PER_IP);

	const typed = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
	if (typed) throttle(`signin-email:${typed}`, SIGNIN_PER_EMAIL);

	const wrong = new AccountError(401, 'Email or password is incorrect', 'bad_credentials');
	if (!typed || typeof body.password !== 'string' || !body.password) throw wrong;

	const { identity, store } = accounts();
	const credentials = await identity.signIn(typed, body.password);
	if (!credentials) throw wrong;

	// A correct password clears the counters — four typos then a success should
	// not leave someone one attempt from a lockout tomorrow.
	forget(`signin-ip:${caller.ip}`);
	forget(`signin-email:${typed}`);

	const at = Date.now();
	// A profile can be missing here only if a sign-up failed between creating
	// the credential and writing the document. Creating it now is the repair,
	// and it is cheaper than an account that can authenticate and has no data.
	const found =
		(await store.read(credentials.user.uid)) ??
		(await store.create({
			uid: credentials.user.uid,
			email: credentials.user.email,
			...(credentials.user.displayName ? { displayName: credentials.user.displayName } : {}),
			emailVerified: credentials.user.emailVerified,
			createdAt: at,
			seed: await seedSymbols()
		}));
	// The retry for a launch trial a sign-up could not start (#366); nothing
	// unless the account is owed one and the offer still runs.
	const stored = await launchTrial(await confirmed(found, false, at), at);

	const [sessionEndsAt, passwordUpdatedAt] = await Promise.all([
		establish(caller, credentials, body.remember === true),
		identity.passwordUpdatedAt(credentials.user.uid)
	]);
	void store.touch(credentials.user.uid, at);

	return toAccount(stored, at, { sessionEndsAt, passwordUpdatedAt });
}

/**
 * Ends the session.
 *
 * `everywhere` revokes every session the account has, which is the "someone
 * else may know my password" case. The cookie is cleared either way, and
 * cleared whether or not anything was verified — a browser holding a value the
 * server will not accept is the worst of both states.
 */
export async function signOut(
	caller: Caller,
	session: Session | null,
	everywhere: boolean
): Promise<void> {
	clearSessionCookie(caller.cookies);
	if (everywhere && session) await accounts().identity.revokeSessions(session.uid);
}

/**
 * Sends a reset mail, and says nothing about whether it did.
 *
 * The response is the same for an address with an account and one without,
 * because this endpoint is otherwise a membership oracle that needs no password
 * at all to query.
 */
export async function requestPasswordReset(
	body: { email?: unknown },
	caller: Caller
): Promise<void> {
	const typed = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
	throttle(`reset-ip:${caller.ip}`, SIGNUP_PER_IP);
	if (!typed) return;
	throttle(`reset-email:${typed}`, RESET_PER_EMAIL);

	await accounts().identity.sendPasswordReset(typed);
}

/**
 * Sets the new password from a reset link, held to the form's rule.
 *
 * This is why the reset mail links here rather than to Identity Platform's
 * hosted page: that page applies only the project's policy, which can require
 * ten characters but cannot say "one of them not a letter".
 */
export async function confirmPasswordReset(
	body: { code?: unknown; password?: unknown },
	caller: Caller
): Promise<void> {
	throttle(`reset-confirm-ip:${caller.ip}`, SIGNUP_PER_IP);

	const password = assertPassword(body.password);
	const code = typeof body.code === 'string' ? body.code.trim() : '';
	if (!code || code.length > 512) {
		throw new AccountError(
			400,
			'This reset link has expired or was already used — ask for a new one',
			'reset_link_invalid'
		);
	}

	await accounts().identity.confirmPasswordReset(code, password);
}

/**
 * Applies a confirm, change-email or undo code from a mail's link (#324).
 *
 * Signed out by design — the link is opened from a mail, often on another
 * device — so there is no session to `checkRevoked`; the code is the
 * credential, one use, and the throttle bounds guessing at it. A mode that is
 * not one of the three is a 404 (a reset has its own route), and every failure
 * of the code itself is one 400 in the page's words, whatever the cause.
 */
export async function applyActionCode(
	body: { mode?: unknown; oobCode?: unknown },
	caller: Caller
): Promise<ApiActionResult> {
	throttle(`action-ip:${caller.ip}`, SIGNUP_PER_IP);

	const mode = appliedMode(body.mode);
	if (!mode) throw new AccountError(404, 'That is not a link Meridian sends', 'action_unknown');

	const code = actionCode(body.oobCode);
	if (!code) throw new AccountError(400, actionFailure(mode), 'action_link_invalid');

	const { email, uid, emailVerified } = await accounts().identity.applyActionCode(mode, code);
	if (uid) await syncEmail(uid, { email, emailVerified });
	return email ? { mode, email } : { mode };
}

/**
 * Writes an applied code's outcome into the store's copy (#328).
 *
 * `/api/me` reads the address and "confirmed" from the store, not from
 * Identity Platform — a round trip on every read of the account to learn two
 * facts that change a few times in its life. The copy is therefore written
 * wherever the original changes, and a mail's link is the only place either
 * changes. By uid, because the link is opened signed out.
 *
 * The code is already spent when this runs, so a failed write is logged, not
 * thrown: the change happened, and the page must say so. A Stripe customer,
 * when the account has one, takes the new address too (`syncCustomerEmail`).
 */
async function syncEmail(
	uid: string,
	{ email, emailVerified }: { email?: string; emailVerified?: boolean }
): Promise<void> {
	let before: StoredAccount | null = null;
	try {
		before = email ? await accounts().store.read(uid) : null;
		await accounts().store.setEmail(uid, {
			...(email ? { email } : {}),
			...(emailVerified !== undefined ? { emailVerified } : {})
		});
	} catch (e) {
		console.error('[meridian] applied an email code but could not update the stored address', e);
	}
	// The receipt address follows the account (#358): Checkout opens on the
	// Stripe customer and shows its email, locked. Logged, never thrown.
	await syncCustomerEmail(before?.subscription?.customerId, before?.email, email);
}

/* ---- The account itself ------------------------------------------------- */

/** The stored account for a verified session, or a 401. */
async function require_(session: Session | null): Promise<StoredAccount> {
	if (!session) throw new AccountError(401, 'Sign in to continue', 'unauthenticated');

	const stored = await accounts().store.read(session.uid);
	if (!stored) {
		// A credential with no data behind it. The session is not a credential
		// for anything, so it should not survive the request.
		throw new AccountError(401, 'Sign in again', 'unauthenticated');
	}
	return stored;
}

/**
 * The stored account with its "confirmed" copy checked against Identity
 * Platform, when the store says `false` (`domain/verifiedSync.ts`).
 *
 * The copy goes stale when a confirmation link is opened on Google's hosted
 * action page rather than ours: Identity Platform confirms the address and
 * nothing writes the store. One admin lookup by uid repairs it, `false` to
 * `true` only. `throttled` (the read paths) asks at most once a minute per
 * account; sign-in asks every time, behind its own throttle. A confirmed
 * account never pays for this. A lookup or write that fails is logged —
 * no address, no token — and the request goes on with what it has.
 */
const verifiedLookups = new Map<string, number>();

async function confirmed(stored: StoredAccount, throttled: boolean, now = Date.now()): Promise<StoredAccount> {
	if (!lookupDue(stored.emailVerified, verifiedLookups.get(stored.uid), now, throttled)) return stored;
	// Recorded before the call, so the requests a page load makes at once ask once.
	verifiedLookups.set(stored.uid, now);
	if (verifiedLookups.size > 10_000) {
		for (const [uid, at] of verifiedLookups) if (now - at >= 60_000) verifiedLookups.delete(uid);
	}

	let provider: { email: string; emailVerified: boolean } | undefined;
	try {
		provider = await accounts().identity.lookupEmail(stored.uid);
	} catch (e) {
		console.warn(
			'[meridian] could not ask the identity provider whether an address is confirmed; the stored copy stands —',
			e instanceof Error ? e.message : e
		);
		return stored;
	}
	if (!repairsTo(stored, provider)) return stored;

	verifiedLookups.delete(stored.uid);
	try {
		await accounts().store.setEmail(stored.uid, { emailVerified: true });
	} catch (e) {
		// Answered as confirmed all the same: it is, and the next read repairs the copy.
		console.error(
			'[meridian] an address is confirmed but the stored copy could not be updated —',
			e instanceof Error ? e.message : e
		);
	}
	return { ...stored, emailVerified: true };
}

/** Test seam: forgets when each account was last looked up. */
export function resetVerifiedLookups(): void {
	verifiedLookups.clear();
}

/**
 * Whether a `PLUS_PREVIEW` account's address is confirmed, for
 * `billing/preview.ts`: the stored account, repaired as `/api/me` repairs it,
 * or `null` when there is none. The preview layer reads nothing else.
 */
export async function previewAccount(uid: string): Promise<{ email: string; emailVerified: boolean } | null> {
	const stored = await accounts().store.read(uid);
	if (!stored) return null;
	const { email, emailVerified } = await confirmed(stored, true);
	return { email, emailVerified };
}

/** The session's facts for the account page; the password's read never fails it. */
async function factsOf(session: Session): Promise<SessionFacts> {
	const passwordUpdatedAt = await accounts().identity.passwordUpdatedAt(session.uid);
	return {
		...(session.expiresAt !== undefined ? { sessionEndsAt: session.expiresAt } : {}),
		...(passwordUpdatedAt !== undefined ? { passwordUpdatedAt } : {})
	};
}

export async function readAccount(session: Session | null): Promise<ApiAccount> {
	const [found, facts] = await Promise.all([
		require_(session),
		session ? factsOf(session) : Promise.resolve({})
	]);
	// The launch trial's retry (#366): a no-op unless sign-up owed one that
	// Stripe did not start and the offer still runs.
	const stored = await launchTrial(await confirmed(found, true));
	// Fire-and-forget: `lastSeenAt` drives one line on a profile screen and is
	// not worth a round trip in front of the response.
	void accounts().store.touch(stored.uid, Date.now());
	return toAccount(stored, session!.authAt, facts, session!.preview);
}

export async function patchAccount(
	session: Session | null,
	body: ApiProfilePatch
): Promise<ApiAccount> {
	const stored = await require_(session);

	if (!('displayName' in body) && !('prefs' in body)) {
		throw new AccountError(400, 'Send a displayName or prefs to change', 'nothing_to_change');
	}

	const changes: { displayName?: string; prefs?: Omit<typeof stored.prefs, 'updatedAt'> } = {};
	if ('displayName' in body) changes.displayName = requireName(body.displayName);
	if (body.prefs) {
		const { updatedAt, ...current } = stored.prefs;
		void updatedAt;
		changes.prefs = applyPrefsPatch(current, body.prefs);
	}

	const [updated, facts] = await Promise.all([
		accounts().store.patch(stored.uid, changes, Date.now()),
		factsOf(session!)
	]);
	return toAccount(updated, session!.authAt, facts, session!.preview);
}

/**
 * Replaces a list's symbols wholesale, and renames it when `name` is sent.
 *
 * `PUT` rather than a per-symbol patch: the payload is tiny, order is part of
 * the value, and a whole-array write is idempotent — which is what makes the
 * client's debounce and its retries safe by construction. A rename rides the
 * same write (#317), so a list's name and its symbols cannot be saved apart.
 */
export async function putList(
	session: Session | null,
	id: string,
	body: { symbols?: unknown; name?: unknown }
): Promise<ApiList> {
	const stored = await require_(session);

	// Only a list the account has. Writing to any other id would create a list
	// past the cap, with an id the client chose.
	if (!stored.lists.some((list) => list.id === id)) {
		throw new AccountError(404, 'No such list', 'list_not_found');
	}

	// A list kept past the plan's cap is locked: deletable, never writable,
	// until Plus opens it again (`openLists`, the same rule `/api/me` drew).
	const entitlements = entitlementsFor(stored.subscription, session!.preview);
	if (!openLists(stored.lists, entitlements.lists).has(id)) {
		throw new BillingError(402, denialFor('lists'), 'payment_required');
	}

	// The size cap is read from the same table `/api/me` reported it from, so
	// the number the client was told and the number enforced are one number.
	const symbols = normaliseSymbols(
		body.symbols,
		'symbols',
		entitlements.watchlistSize
	);
	const name = body.name === undefined ? undefined : normaliseListName(body.name);

	return accounts().store.putList(
		stored.uid,
		id,
		{ symbols, ...(name ? { name } : {}) },
		Date.now()
	);
}

/**
 * A list's id, set here and never by the client: twelve hex characters, so it
 * is `LIST_ID`-shaped and cannot collide with `watchlist`.
 */
function newListId(): string {
	const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
	if (!LIST_ID.test(id)) throw new Error('list id out of shape');
	return id;
}

/**
 * `POST /api/me/lists` — a new list, after the others (#317).
 *
 * A Free account already holding `FREE_LISTS` is a 402 — the third list is
 * Plus. Otherwise the store refuses past the plan's `lists` (ten, or two for
 * a race on Free) as a 422 naming `lists`, checked in the same write that
 * would add it.
 */
export async function createList(
	session: Session | null,
	body: { name?: unknown; symbols?: unknown }
): Promise<ApiList> {
	const stored = await require_(session);
	const entitlements = entitlementsFor(stored.subscription, session!.preview);
	if (!entitlements.features.includes('lists') && stored.lists.length >= FREE_LISTS) {
		throw new BillingError(402, denialFor('lists'), 'payment_required');
	}
	const name = normaliseListName(body.name);
	const symbols =
		body.symbols === undefined ? [] : normaliseSymbols(body.symbols, 'symbols', entitlements.watchlistSize);

	return accounts().store.createList(
		stored.uid,
		{ id: newListId(), name, symbols },
		Date.now(),
		entitlements.lists
	);
}

/**
 * `DELETE /api/me/lists/{id}`. The account's last list is a 422 naming `id`;
 * one it does not have is a 404. `prefs.activeList` is left as it was: an id
 * the account no longer has reads as its first list. A list locked after Plus
 * ended may be deleted (lead, 8 December 2026: for privacy), which opens the
 * next one.
 */
export async function deleteList(session: Session | null, id: string): Promise<void> {
	const stored = await require_(session);
	const removed = await accounts().store.deleteList(stored.uid, id);
	if (!removed) throw new AccountError(404, 'No such list', 'list_not_found');
}

/**
 * Deletes everything.
 *
 * One Firestore subtree and one Identity Platform record, in that order: if the
 * credential went first and the subtree failed, the data would be left with
 * nothing that could ever sign in to remove it. The cookie goes too — a browser
 * holding a session for an account that no longer exists has no good next step.
 */
export async function deleteAccount(caller: Caller, session: Session | null): Promise<void> {
	const stored = await require_(session);
	const { identity, store } = accounts();

	await store.deleteAll(stored.uid);
	await identity.deleteUser(stored.uid);
	clearSessionCookie(caller.cookies);
}

/* ---- Changing the password (#327) --------------------------------------- */

/**
 * Sets a new password for a signed-in account, keeps this browser signed in,
 * and signs out every other session (Decision 8).
 *
 * The route's `POST` has already paid `checkRevoked` in the hooks, so a
 * session signed out everywhere cannot reach here. Then, in order:
 *
 * 1. **Re-auth, when due** (Decision 7, `reauthDue`). The current password is
 *    checked by signing in with it, counted against the same two throttle
 *    buckets a sign-in spends — this is a password guess like any other —
 *    and a missing or wrong one is the sign-in failure's own 401.
 * 2. **The rule**, the form's, to the character; a 422 naming `next`.
 * 3. **`changePassword`**, Identity Platform's `accounts:update`.
 * 4. **Every session revoked, then this one minted again** from a sign-in
 *    with the new password, so its sign-in time is after the revocation and
 *    it passes the next `checkRevoked`. It keeps this browser's "Keep me
 *    signed in" choice, read from the old session's lifetime.
 *
 * Nothing here says anything about any account but the caller's own.
 */
export async function changePassword(
	body: { current?: unknown; next?: unknown },
	caller: Caller,
	session: Session | null
): Promise<void> {
	if (!session) throw new AccountError(401, 'Sign in to continue', 'unauthenticated');
	const { identity } = accounts();

	if (reauthDue(session.authAt, Date.now())) {
		const email = session.email.trim().toLowerCase();
		throttle(`signin-ip:${caller.ip}`, SIGNIN_PER_IP);
		if (email) throttle(`signin-email:${email}`, SIGNIN_PER_EMAIL);

		const wrong = new AccountError(401, 'Email or password is incorrect', 'bad_credentials', 'current');
		if (!email || typeof body.current !== 'string' || !body.current) throw wrong;
		const proved = await identity.signIn(email, body.current);
		if (!proved || proved.user.uid !== session.uid) throw wrong;

		forget(`signin-ip:${caller.ip}`);
		forget(`signin-email:${email}`);
	}

	const next = assertPassword(body.next, 'next');

	await identity.changePassword(session.uid, next);
	await identity.revokeSessions(session.uid);

	// The only way back to a session after a revocation is a sign-in after
	// it; the password was set a moment ago, so this one cannot be wrong
	// unless the provider itself failed.
	const fresh = await identity.signIn(session.email.trim().toLowerCase(), next);
	if (!fresh) {
		clearSessionCookie(caller.cookies);
		throw new AccountError(
			503,
			'Your password was changed, but this session could not be renewed. Sign in with the new password.',
			'session_failed'
		);
	}
	const { shortSessionMs } = accountsConfig();
	await establish(caller, fresh, sessionWasRemembered(session.authAt, session.expiresAt, shortSessionMs));
}

/* ---- Notes -------------------------------------------------------------- *
 *
 * One reader's notes on a name (`design/notes.md`, section 9), under
 * `/api/me/notes`. Signed out is a 401 before anything else is looked at, so
 * no answer here says anything about an address. A symbol that is not
 * `SYMBOL`-shaped and a note id that is not there are both 404s; validation is
 * `domain/notes.ts`'s, a 422 naming the field. The server sets `id`,
 * `writtenAt` and `editedAt`; nothing else a note records ever changes.
 *
 * **Plus** (`notes`). Not entitled, the whole feature is locked (owner, 10
 * December 2026): one name's read is a 402 before the store is read, as
 * `POST` and `PATCH` are (checked before validation, so the 402 is what is
 * said), and the index answers each name's count alone — no note, no date —
 * so the account page can list what is kept and delete it. `DELETE` of a
 * kept note, or of a name's notes, is allowed whatever the plan (lead, 8
 * December 2026: for privacy). Nothing is deleted when Plus ends.
 */

/** The symbol in a notes route, upper-cased, or a 404 — "no such thing", as for any route. */
function noteSymbol(raw: string): string {
	const symbol = raw.toUpperCase();
	if (!SYMBOL.test(symbol)) throw new AccountError(404, 'No such symbol', 'symbol_not_found');
	return symbol;
}

const noNote = () => new AccountError(404, 'No such note', 'note_not_found');

/** `GET /api/me/notes` — every name with notes, the newest name first. */
export async function readNoteIndex(session: Session | null): Promise<ApiNoteIndexAnswer> {
	const stored = await require_(session);
	const whole = { rows: await accounts().store.listNoteSymbols(stored.uid) };
	return entitlementsFor(stored.subscription, session!.preview).features.includes('notes') ? whole : noteIndexLocked(whole);
}

/** `GET /api/me/notes/{SYMBOL}` — newest first; a name with none is an empty list, not a 404. */
export async function readSymbolNotes(session: Session | null, rawSymbol: string): Promise<ApiSymbolNotes> {
	const stored = await require_(session);
	const symbol = noteSymbol(rawSymbol);
	requirePlus(stored, 'notes', session!.preview);
	return { symbol, notes: await accounts().store.readNotes(stored.uid, symbol) };
}

/** `POST /api/me/notes/{SYMBOL}`. The 101st note on a name is a 422, checked inside the store's write. */
export async function createNote(session: Session | null, rawSymbol: string, body: unknown): Promise<ApiNote> {
	const stored = await require_(session);
	const symbol = noteSymbol(rawSymbol);
	requirePlus(stored, 'notes', session!.preview);
	const now = new Date();
	const input = parseNoteCreate(body, easternDate(now));

	const note: ApiNote = { id: randomUUID(), writtenAt: now.getTime(), ...input };
	return (await accounts().store.putNote(stored.uid, symbol, note, 'new'))!;
}

/** `PATCH /api/me/notes/{SYMBOL}/{id}` — the text only, and `editedAt`; the note keeps its place. */
export async function editNote(
	session: Session | null,
	rawSymbol: string,
	id: string,
	body: unknown
): Promise<ApiNote> {
	const stored = await require_(session);
	const symbol = noteSymbol(rawSymbol);
	requirePlus(stored, 'notes', session!.preview);
	const { text } = parseNotePatch(body);

	const { store } = accounts();
	const current = (await store.readNotes(stored.uid, symbol)).find((n) => n.id === id);
	if (!current) throw noNote();

	const edited = await store.putNote(stored.uid, symbol, { ...current, text, editedAt: Date.now() }, 'existing');
	if (!edited) throw noNote();
	return edited;
}

/** `DELETE /api/me/notes/{SYMBOL}/{id}`. A name's last note takes the name out of the index. */
export async function deleteNote(session: Session | null, rawSymbol: string, id: string): Promise<void> {
	const stored = await require_(session);
	const symbol = noteSymbol(rawSymbol);
	if (!(await accounts().store.deleteNote(stored.uid, symbol, id))) throw noNote();
}

/**
 * `DELETE /api/me/notes/{SYMBOL}` — every note on the name, whatever the plan:
 * how the account page removes a name's kept notes without showing them. A
 * name with none is a 404.
 */
export async function deleteSymbolNotes(session: Session | null, rawSymbol: string): Promise<void> {
	const stored = await require_(session);
	const symbol = noteSymbol(rawSymbol);
	if (!(await accounts().store.deleteNotes(stored.uid, symbol))) throw new AccountError(404, 'No notes on this name', 'note_not_found');
}

/* ---- Confirm and change the email (#328) -------------------------------- */

/**
 * The current password, when the session's sign-in is too old to act on alone.
 *
 * Decision 7: a change to the password or the email asks again after
 * `REAUTH_AFTER_MS`. A wrong password is the sign-in form's 401 in its words,
 * counted against the same throttle keys, so this form is not a second,
 * unthrottled place to guess at a password. Answers the ID token the check
 * produced, for the one call that follows, or `undefined` when none was due.
 */
async function reauthenticate(
	stored: StoredAccount,
	session: Session,
	current: unknown,
	caller: Caller
): Promise<string | undefined> {
	if (!reauthDue(session.authAt, Date.now())) return undefined;

	throttle(`signin-ip:${caller.ip}`, SIGNIN_PER_IP);
	throttle(`signin-email:${stored.email}`, SIGNIN_PER_EMAIL);

	const wrong = new AccountError(401, 'Email or password is incorrect', 'bad_credentials', 'current');
	if (typeof current !== 'string' || !current) throw wrong;

	const credentials = await accounts().identity.signIn(stored.email, current);
	// The uid check is the point: the password must be *this* account's.
	if (!credentials || credentials.user.uid !== stored.uid) throw wrong;

	forget(`signin-email:${stored.email}`);
	return credentials.idToken;
}

/**
 * `POST /api/me/email` `{ current?, email }`: sends the change link to the
 * new address. Resolves — the route's 204 — whether that address is free or
 * already has an account, so the form cannot be asked who has one. A
 * malformed address is a 422; a wrong current password, when one was due, the
 * sign-in form's 401. The address does not change until the link is followed,
 * and then the store's copy follows it (`applyActionCode`).
 */
export async function requestEmailChange(
	session: Session | null,
	body: { current?: unknown; email?: unknown },
	caller: Caller
): Promise<void> {
	const stored = await require_(session);
	const email = normaliseEmail(body.email);
	const idToken = await reauthenticate(stored, session!, body.current, caller);

	// Per account, not per address: a cap on how often this form sends mail
	// to strangers, which says nothing about the address it was given.
	throttle(`email-change:${stored.uid}`, EMAIL_CHANGE_PER_ACCOUNT);
	if (email === stored.email) return;

	await accounts().identity.requestEmailChange(stored.uid, email, idToken);
}

/**
 * `POST /api/me/email/verify`: sends the confirmation link again.
 *
 * At most once a minute per account, and always resolves: a call inside the
 * minute sends nothing and answers like one that sent, so the button cannot
 * be used to fill someone's inbox and has nothing to say about it either. An
 * address already confirmed sends nothing. The send is recorded so the
 * banner can say when (`ApiUser.verifySentAt`); a failed record is logged,
 * because the mail is already on its way.
 */
export async function sendVerification(session: Session | null): Promise<void> {
	const stored = await confirmed(await require_(session), true);
	if (stored.emailVerified) return;

	try {
		throttle(`verify:${stored.uid}`, VERIFY_PER_ACCOUNT);
	} catch (e) {
		if (e instanceof Throttled) return;
		throw e;
	}

	await accounts().identity.sendVerification(stored.uid);
	try {
		await accounts().store.setEmail(stored.uid, { verifySentAt: Date.now() });
	} catch (e) {
		console.error('[meridian] sent a confirmation but could not record when', e);
	}
}

/* ---- Download your data (#326) ------------------------------------------ */

/**
 * Every note the account holds, by name: each name with any, its notes newest
 * first, read from the notes store (#314) in the index's order.
 *
 * One index read and one document read a name (`listNoteSymbols`, then
 * `readNotes`); #321 shows the same notes on the page. The export and the done
 * line count whatever this answers, and nothing else in the export changes.
 */
async function exportedNotes(uid: string): Promise<ApiExportedNotes[]> {
	const { store } = accounts();
	const rows = await store.listNoteSymbols(uid);
	return Promise.all(rows.map(async ({ symbol }) => ({ symbol, notes: await store.readNotes(uid, symbol) })));
}

/**
 * Everything the account holds, in the wire's own shapes (design §7): the
 * profile, the preferences, every list and every note.
 *
 * A read, so no `checkRevoked`: CLAUDE.md spends that round trip on writes
 * under `/api/me`, and `GET /api/me` already answers the same profile, prefs
 * and lists to the same cookie. The residual the Accounts section states — a
 * stolen cookie can read profile data until it expires — is unchanged by this
 * route; it reads nothing `/api/me` does not, plus the notes.
 *
 * `fileName` is New York's date, for the `Content-Disposition` of a direct
 * `GET`; the browser names its own copy by the reader's date
 * (`domain/accountExport.ts`).
 *
 * **It reads the store, never `/api/me`'s view.** On Free after Plus ended,
 * `toAccount` withholds the symbols of lists 3–10 and the notes routes their
 * text; the download holds every list's symbols and every note's text, always
 * (owner, 7 December 2026). `accounts.test.ts` pins it.
 */
export async function exportAccount(
	session: Session | null
): Promise<{ data: ApiAccountExport; fileName: string }> {
	const stored = await require_(session);
	const { user, prefs } = toAccount(stored, session!.authAt);
	const exportedAt = Date.now();
	const data: ApiAccountExport = {
		exportedAt,
		user,
		prefs,
		lists: stored.lists,
		notes: await exportedNotes(stored.uid)
	};
	return { data, fileName: exportFileName(fileDate(exportedAt, SERVER_FILE_ZONE)) };
}
