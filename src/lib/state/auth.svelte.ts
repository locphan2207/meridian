/**
 * The account form: its fields, and what submitting one does.
 *
 * This module used to open with "No real authentication: submitting just drops
 * you into the terminal." That is no longer true — the form posts to
 * `/api/auth/*`, the server drives Identity Platform, and the session comes
 * back as an `httpOnly` cookie this code cannot read and does not need to.
 *
 * What the form holds is still only what a form holds. The *session* lives in
 * `session.svelte.ts`; this module owns the inputs, the pending flag and the
 * failure a field renders.
 */

import { goto } from '$app/navigation';
import { page } from '$app/state';
import { isApiError } from '$lib/data/api';
import * as account from '$lib/data/account';
import { passwordMeetsRule } from '$lib/domain/account';
import { safeReturn } from '$lib/domain/accountPage';
import { session } from './session.svelte';
import { watchlist } from './watchlist.svelte';

class AuthState {
	fullName = $state('');
	email = $state('');
	password = $state('');
	passwordShown = $state(false);
	remember = $state(true);

	/** True while a submit is in flight. The button reads this. */
	pending = $state(false);
	/** The sentence to render, verbatim, from the server. */
	error = $state('');
	/** Which input the sentence is about — `email`, `password`, `fullName`. */
	errorField = $state('');
	/** Set after a password reset is requested, since nothing else changes. */
	notice = $state('');

	/**
	 * The 11px rule hint under the password field.
	 *
	 * This checked `length >= 10` while the sentence beside it promised "at
	 * least 10 characters, one of them not a letter" — so the hint turned green
	 * on `onlylettersinhere` and the server, which enforces the real rule,
	 * rejected it. The hint now checks what it says.
	 */
	get passwordHintMet(): boolean {
		return passwordMeetsRule(this.password);
	}

	reset(): void {
		this.fullName = '';
		this.email = '';
		this.password = '';
		this.passwordShown = false;
		this.clearError();
	}

	clearError(): void {
		this.error = '';
		this.errorField = '';
		this.notice = '';
	}

	/**
	 * Signs up or signs in, then lands where `?next=` says — the page that sent
	 * a signed-out reader here, such as `/account` — or else on the account's
	 * "Opens on" view (`ApiPrefs.defaultView`), the terminal unless changed.
	 *
	 * The response carries the whole account, so the shell is hydrated before
	 * the navigation rather than after it — no signed-out flash, and the rail
	 * arrives already holding the right symbols.
	 */
	async submit(mode: 'signin' | 'signup'): Promise<void> {
		if (this.pending) return;

		this.pending = true;
		this.clearError();

		try {
			const result =
				mode === 'signup'
					? await account.signUp({
							fullName: this.fullName,
							email: this.email,
							password: this.password,
							remember: this.remember,
							watchlist: watchlist.browserList()
						})
					: await account.signIn({
							email: this.email,
							password: this.password,
							remember: this.remember
						});

			if (isApiError(result)) {
				this.error = result.error;
				this.errorField = result.field ?? '';
				return;
			}

			session.adoptAfterAuth(result);
			// The password does not stay in memory a moment longer than the
			// request that needed it.
			this.password = '';
			const next = safeReturn(page.url.searchParams.get('next'));
			await goto(next ?? `/${result.prefs.defaultView}`);
		} finally {
			this.pending = false;
		}
	}

	/**
	 * Asks for a reset mail.
	 *
	 * The notice is deliberately the same whether or not the address has an
	 * account, because the endpoint answers the same way — see the route.
	 */
	async requestReset(): Promise<void> {
		if (this.pending) return;

		this.clearError();

		if (!this.email.trim()) {
			this.error = 'Enter your email address first';
			this.errorField = 'email';
			return;
		}

		this.pending = true;
		try {
			await account.requestPasswordReset(this.email);
			this.notice = 'If that address has an account, a reset link is on its way.';
		} finally {
			this.pending = false;
		}
	}

	/**
	 * Sets the new password from a reset link's code, then sends the reader to
	 * sign in with it. The notice carries over, since the sign-in page reads the
	 * same state.
	 */
	async confirmReset(code: string): Promise<void> {
		if (this.pending) return;

		this.pending = true;
		this.clearError();
		try {
			const result = await account.confirmPasswordReset(code, this.password);
			if (isApiError(result)) {
				this.error = result.error;
				this.errorField = result.field ?? '';
				return;
			}

			this.password = '';
			this.notice = 'Password changed. Sign in with it.';
			await goto('/signin');
		} finally {
			this.pending = false;
		}
	}
}

export const auth = new AuthState();
