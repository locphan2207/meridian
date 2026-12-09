/**
 * The browser's half of the account routes.
 *
 * One function per route, each a single `fetch` against this origin. Cookies
 * ride along because they are same-origin — there is no `credentials:
 * 'include'` here and there does not need to be, which is one of the quieter
 * benefits of the accounts living in this app rather than in a second service
 * on another port.
 *
 * ## Failures are values, not exceptions
 *
 * Every call returns either the shape it promises or an `ApiError`, and the
 * caller decides. A form renders `error` under the field named by `field`; a
 * background write logs and rolls back. Throwing would make the common case —
 * "the write failed, put the rail back" — a `try`/`catch` in every state
 * module.
 *
 * The one exception is `loadAccount`, where a 401 is not a failure at all. It
 * is the ordinary answer for a visitor who is not signed in, and it returns
 * `null` so nothing downstream treats "no account" as "something broke".
 */

import {
	API,
	isApiError,
	type ApiAccount,
	type ApiActionResult,
	type ApiAppliedMode,
	type ApiError,
	type ApiList,
	type ApiProfilePatch
} from './api';
import { ACCOUNT_EXPORT_URL, type ApiAccountExport, type ApiRedirect } from './api';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * A parsed response, or an `ApiError` describing why there isn't one.
 *
 * Network faults become an `ApiError` too, so a caller never has to tell a
 * refused request from a rejected one — the sentence differs, the handling
 * does not.
 */
export async function call<T>(url: string, init: RequestInit = {}): Promise<T | ApiError> {
	let response: Response;
	try {
		response = await fetch(url, init);
	} catch {
		return { error: 'Could not reach the server — check your connection', code: 'offline' };
	}

	if (response.status === 204) return undefined as T;

	let body: unknown;
	try {
		body = await response.json();
	} catch {
		return { error: 'The server sent an unreadable response', status: response.status };
	}

	if (!response.ok) {
		return isApiError(body) ? body : { error: 'Something went wrong', status: response.status };
	}

	return body as T;
}

const post = <T>(url: string, body: unknown): Promise<T | ApiError> =>
	call<T>(url, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });

export interface SignUpInput {
	fullName: string;
	email: string;
	password: string;
	remember: boolean;
	/** This browser's curated list, the new account's seed; empty for none. */
	watchlist: string[];
}

export const signUp = (input: SignUpInput) => post<ApiAccount>(API.signup(), input);

export const signIn = (input: { email: string; password: string; remember: boolean }) =>
	post<ApiAccount>(API.signin(), input);

export const signOut = (everywhere = false) => post<void>(API.signout(), { everywhere });

export const requestPasswordReset = (email: string) => post<void>(API.resetPassword(), { email });

export const confirmPasswordReset = (code: string, password: string) =>
	post<void>(API.confirmPasswordReset(), { code, password });

/** A confirm, change-email or undo code from a mail's link, applied (#324). */
export const applyActionCode = (mode: ApiAppliedMode, oobCode: string) =>
	post<ApiActionResult>(API.applyAction(), { mode, oobCode });

/**
 * The signed-in account, `null` for a visitor without one, or the `ApiError`
 * of a read that failed.
 *
 * Called once when the shell mounts. A 401 is the expected answer for most
 * visitors — the terminal is public — so it is not logged and not surfaced.
 * Anything else is a read that failed, and is told apart from "signed out" so
 * the account page can say "Your account did not load" rather than sending a
 * signed-in reader to the sign-in form.
 */
export async function loadAccount(): Promise<ApiAccount | ApiError | null> {
	const result = await call<ApiAccount>(API.me());
	if (isApiError(result)) return result.status === 401 ? null : result;
	return result;
}

/*
 * Typed as the wire's patch rather than a loose record, so a value the server's
 * validator will refuse is a compile error here. As `Record<string, unknown>`
 * it let the drawer send `drawerTab: 'ownership'` for as long as the two tab
 * lists disagreed, and nothing but a 400 nobody read noticed.
 */
export const patchAccount = (patch: ApiProfilePatch) =>
	call<ApiAccount>(API.me(), {
		method: 'PATCH',
		headers: JSON_HEADERS,
		body: JSON.stringify(patch)
	});

/** The whole list: its symbols, and its name, which a rename rides in. */
export const putList = (id: string, list: { name: string; symbols: string[] }) =>
	call<ApiList>(API.list(id), {
		method: 'PUT',
		headers: JSON_HEADERS,
		body: JSON.stringify(list)
	});

/** A new list (#317); the server sets its id. */
export const createList = (name: string) => post<ApiList>(API.lists(), { name });

export const deleteList = (id: string) => call<void>(API.list(id), { method: 'DELETE' });

export const deleteAccount = () => call<void>(API.me(), { method: 'DELETE' });

/**
 * Stripe's Customer Portal, as a URL to follow (#365) — on adding a card when
 * `flow` asks for it. It returns to `/account#billing`.
 */
export const billingPortal = (flow?: 'payment_method_update') =>
	post<ApiRedirect>(API.billingPortal(), flow ? { flow } : {});

/**
 * Changes the password, signed in (#327). `current` only when re-auth is due;
 * 204 with this browser's cookie renewed and every other session ended.
 */
export const changePassword = (input: { current?: string; next: string }) =>
	post<void>(API.password(), input);

/** Sends the change-email link to `email` (#328). Answers 204 for a free and a taken address alike. */
export const changeEmail = (email: string, current?: string) =>
	post<void>(API.changeEmail(), current ? { email, current } : { email });

/** Sends the confirmation link again (#328). Always 204; at most one mail a minute. */
export const sendVerification = () => post<void>(API.sendVerification(), {});

/** Download your data (#326): the export as JSON, for the page to save as a file. */
export const exportAccount = () => call<ApiAccountExport>(ACCOUNT_EXPORT_URL);
