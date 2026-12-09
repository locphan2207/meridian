/**
 * Who is signed in, and the preferences that follow them.
 *
 * The shell reads `session.user` to decide what the avatar shows and whether
 * the account screen is offered. Everything else in `state/` keeps working
 * exactly as it did signed out — the terminal is public, and personalisation is
 * the only thing an account changes.
 *
 * ## Three states, not two
 *
 * `unknown` is the state before `restore()` has answered, and it is separate
 * from `anonymous` on purpose. The same distinction the data layer draws
 * between "loading" and "none": showing a signed-out avatar for the half second
 * before `/api/me` returns would flash the wrong identity at someone who is in
 * fact signed in.
 *
 * ## Preferences write through, they do not block
 *
 * Changing the range chip mutates `terminal.range` immediately and schedules a
 * `PATCH`. Nothing waits on the network, nothing rolls back — a preference that
 * failed to save is worth one quiet retry on the next change and nothing more.
 * The rail's symbols are different, and `watchlist.svelte.ts` explains why.
 */

import {
	isApiError,
	type ApiAccount,
	type ApiEntitlements,
	type ApiError,
	type ApiPrefs,
	type ApiSubscription,
	type ApiUser,
	type ViewId
} from '$lib/data/api';
import * as account from '$lib/data/account';
import { chartMeansFromLocal, DEFAULT_PREFS, openingSymbol } from '$lib/domain/account';
import { defaultsPatch } from '$lib/domain/accountPage';
import { selection } from './selection.svelte';
import { terminal } from './terminal.svelte';
import { watchlist } from './watchlist.svelte';

type Status = 'unknown' | 'anonymous' | 'signed-in';

/** Long enough to collapse a burst of chip clicks, short enough to feel saved. */
const PREFS_DEBOUNCE_MS = 750;

/**
 * Where a signed-out reader's chart mean toggles are kept (#205). Only those
 * two: the range has always been a session-long choice signed out, and
 * changing that is not this key's job.
 */
const LOCAL_MEANS_KEY = 'meridian.chartMeans';

class SessionState {
	user = $state<ApiUser | null>(null);
	status = $state<Status>('unknown');
	/**
	 * What the signed-in account may reach, as `/api/me` last answered it;
	 * `null` signed out. Read by `state/plus` for the chrome's PLUS chips
	 * (#359) — never by a panel, which draws from its own response.
	 */
	entitlements = $state<ApiEntitlements | null>(null);

	/**
	 * The account's subscription as `/api/me` last answered it; `null` signed
	 * out or never subscribed. Read by Account › Plan & billing (#365) only.
	 */
	subscription = $state<ApiSubscription | null>(null);

	/**
	 * The `/api/me` read failed — not a 401, which is "signed out", but a fault.
	 * The shell carries on signed out as it always has; the account page says
	 * "Your account did not load" and offers `retry` instead of a sign-in form.
	 */
	readFailed = $state(false);

	/** Where a sign-in lands (`ApiPrefs.defaultView`), shown as "Opens on". */
	defaultView = $state<ViewId>(DEFAULT_PREFS.defaultView);

	/**
	 * One sentence for the shell to show once, after something ended the
	 * session on purpose — "Your account is deleted. …" — dismissed by the
	 * reader or by the next sign-in.
	 */
	notice = $state<string | null>(null);

	/** True once `restore()` has settled, whichever way it went. */
	settled = $derived(this.status !== 'unknown');
	signedIn = $derived(this.status === 'signed-in');

	#prefsTimer: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Asks the server who this is. Called once, when the app shell mounts.
	 *
	 * Signed out, this is where the browser's watchlist comes back from
	 * `localStorage` — which is what makes a visitor's curated rail survive a
	 * refresh without an account, and what seeds one if they later make one.
	 *
	 * Skipped once an account is held. Signing in ends in a navigation that
	 * mounts the shell, so this runs straight after `adoptAfterAuth`, and the
	 * sign-in response already carried the whole account; there is nothing to
	 * ask for. Checked again after the request, because a sign-in can land
	 * while it is in flight.
	 */
	async restore(): Promise<void> {
		if (this.signedIn) return;
		const loaded = await account.loadAccount();
		if (this.signedIn) return;

		this.readFailed = isApiError(loaded);
		if (!loaded || isApiError(loaded)) {
			this.user = null;
			this.entitlements = null;
			this.subscription = null;
			this.status = 'anonymous';
			watchlist.restoreLocal();
			this.#restoreLocalMeans();
			this.#watchPrefs();
			return;
		}

		selection.suggest(this.#adopt(loaded));
	}

	/** After a failed read: ask again, with the page's skeletons meanwhile. */
	async retry(): Promise<void> {
		if (this.signedIn) return;
		this.status = 'unknown';
		await this.restore();
	}

	/**
	 * Applies a signed-in account to the app's state, and answers with the
	 * symbol it opens on — left to each caller, since only one of them may
	 * override what is already open.
	 */
	#adopt(loaded: ApiAccount): string | undefined {
		this.user = loaded.user;
		this.entitlements = loaded.entitlements;
		this.subscription = loaded.subscription ?? null;
		this.status = 'signed-in';
		this.readFailed = false;
		this.notice = null;

		// A watcher started signed out is primed already, so applying the
		// account's prefs under it would PATCH them straight back. Start over.
		this.#stopWatching?.();
		this.#stopWatching = undefined;
		// The lists first, so the watcher `#applyPrefs` starts is primed on the
		// account's active list rather than on the browser's.
		watchlist.adopt(loaded.lists, loaded.prefs.activeList, loaded.entitlements.lists);
		this.#applyPrefs(loaded.prefs);

		return openingSymbol(loaded.prefs, watchlist.symbols);
	}

	/**
	 * Takes an account from a sign-in or sign-up response.
	 *
	 * The rail shows the account's list, as stored. Nothing from this browser
	 * is merged into it (owner, 30 November 2026): a sign-up already carried
	 * the browser's list as its seed, and a sign-in to an existing account
	 * leaves the browser's list in `localStorage` for after sign-out.
	 *
	 * Signing in is itself the choice of where to land, so the account's
	 * symbol replaces whatever was open rather than deferring to it.
	 */
	adoptAfterAuth(loaded: ApiAccount): void {
		const opening = this.#adopt(loaded);
		if (opening) selection.select(opening);
	}

	/**
	 * Takes a fresh `/api/me` read that changed what the account may reach —
	 * the welcome page's, once Stripe's webhook has turned Plus on (#364) — so
	 * the chips, the rail's lists and every lock follow it without a reload.
	 * What is open stays open.
	 */
	adoptRefreshed(loaded: ApiAccount): void {
		this.#adopt(loaded);
	}

	#applyPrefs(prefs: ApiPrefs): void {
		this.defaultView = prefs.defaultView;
		terminal.range = prefs.chartRange;
		terminal.showMean20 = prefs.showMean20;
		terminal.showMean200 = prefs.showMean200;
		this.#watchPrefs();
	}

	/** The mean toggles a signed-out visit left in this browser, or the defaults. */
	#restoreLocalMeans(): void {
		let raw: string | null = null;
		try {
			raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCAL_MEANS_KEY);
		} catch {
			// Storage refused (a locked-down private window): the defaults.
		}
		const means = chartMeansFromLocal(raw);
		terminal.showMean20 = means.showMean20;
		terminal.showMean200 = means.showMean200;
	}

	#writeLocalMeans(): void {
		try {
			if (typeof localStorage === 'undefined') return;
			localStorage.setItem(
				LOCAL_MEANS_KEY,
				JSON.stringify({ showMean20: terminal.showMean20, showMean200: terminal.showMean200 })
			);
		} catch {
			// A full or refused store loses a view choice, nothing more.
		}
	}

	#stopWatching: (() => void) | undefined;

	/**
	 * Writes the terminal's view choices back when they change — the range, the
	 * chart's two mean toggles and the rail's active list, not the open tab: the drawer
	 * always opens on Overview, so a tab click is nothing to remember and must
	 * not cost a `PATCH`. Signed out it runs too, and `syncPrefs` keeps the
	 * mean toggles in `localStorage`.
	 *
	 * An `$effect` rather than a call inside each setter, because the toolbar
	 * assigns `terminal.range` directly and there is no method to hook. This is
	 * the case effects are for — synchronising something outside Svelte — and it
	 * is why `$effect.root` exists: this module has no component to own it.
	 *
	 * The first run is swallowed. An effect fires once on creation, and that run
	 * would `PATCH` the preferences straight back to the server immediately after
	 * reading them from it.
	 */
	#watchPrefs(): void {
		if (this.#stopWatching) return;

		let primed = false;
		this.#stopWatching = $effect.root(() => {
			$effect(() => {
				// Read each so the effect depends on each.
				const snapshot = [
					this.defaultView,
					terminal.range,
					terminal.showMean20,
					terminal.showMean200,
					watchlist.active.id
				];
				void snapshot;

				if (!primed) {
					primed = true;
					return;
				}
				this.syncPrefs();
			});
		});
	}

	/**
	 * Schedules a preferences write.
	 *
	 * Signed out, only the mean toggles are kept, in this browser's
	 * `localStorage` and at once — there is no request to collapse. An
	 * anonymous visitor's range chip stays a session-long choice, as it was.
	 */
	syncPrefs(): void {
		if (!this.signedIn) {
			if (this.status === 'anonymous') this.#writeLocalMeans();
			return;
		}

		clearTimeout(this.#prefsTimer);
		this.#prefsTimer = setTimeout(() => {
			void account.patchAccount({
				prefs: {
					defaultView: this.defaultView,
					chartRange: terminal.range,
					showMean20: terminal.showMean20,
					showMean200: terminal.showMean200,
					activeList: watchlist.active.id
				}
			});
		}, PREFS_DEBOUNCE_MS);
	}

	/**
	 * "Reset to Meridian's defaults": the four the account page shows. Written
	 * by the watcher, like any other change to them.
	 */
	resetPrefs(): void {
		const d = defaultsPatch();
		this.defaultView = d.defaultView;
		terminal.range = d.chartRange;
		terminal.showMean20 = d.showMean20;
		terminal.showMean200 = d.showMean200;
	}

	/**
	 * Renames the account. Unlike a preference this waits for the answer, and a
	 * failure is handed back for the row to say so with what was typed kept.
	 */
	async rename(displayName: string): Promise<ApiError | undefined> {
		const result = await account.patchAccount({ displayName });
		if (isApiError(result)) return result;
		this.user = result.user;
		return undefined;
	}

	/**
	 * Changes the password (#327) and, once it is changed, reads the account
	 * again for the user alone — the new `passwordUpdatedAt`, and this
	 * session's new sign-in and end — leaving the rail, lists and preferences
	 * as they are. A failure is handed back for the row to say, with what was
	 * typed kept. A re-read that fails leaves the old user: the change itself
	 * succeeded, and the row says so.
	 */
	async changePassword(input: { current?: string; next: string }): Promise<ApiError | undefined> {
		const result = await account.changePassword(input);
		if (isApiError(result)) return result;
		const loaded = await account.loadAccount();
		if (loaded && !isApiError(loaded)) this.user = loaded.user;
		return undefined;
	}

	/**
	 * Erases the account (`DELETE /api/me`). On success the session is
	 * forgotten and the shell says so once; on failure nothing changes here.
	 */
	async deleteAccount(): Promise<ApiError | undefined> {
		const result = await account.deleteAccount();
		if (isApiError(result)) return result;
		this.forget();
		this.notice = 'Your account is deleted. Everything in Meridian is still open to you without one.';
		return undefined;
	}

	/**
	 * Ends this session, or every session the account has.
	 *
	 * The server clears this browser's cookie before it revokes, so this
	 * browser is signed out whatever the answer; a failed revoke is handed back
	 * because the other devices may still be signed in, which the reader must
	 * be told rather than shown a sign-in form as if it had worked.
	 */
	async signOut(everywhere = false): Promise<ApiError | undefined> {
		const result = await account.signOut(everywhere);
		this.user = null;
		this.entitlements = null;
		this.subscription = null;
		this.status = 'anonymous';
		this.#stopWatching?.();
		this.#stopWatching = undefined;
		// Signed out from here on: the toggles go to this browser again.
		this.#watchPrefs();
		// The rail goes back to this browser's own list, which the account
		// never touched. `watchlist.detach` says why.
		watchlist.detach();
		return isApiError(result) ? result : undefined;
	}

	/**
	 * Sends the change-email link (#328). The address on screen stays until
	 * the link is followed; the answer is the same for a free and a taken one.
	 */
	async changeEmail(email: string, current?: string): Promise<ApiError | undefined> {
		const result = await account.changeEmail(email, current);
		return isApiError(result) ? result : undefined;
	}

	/**
	 * Sends the confirmation link again (#328), then re-reads the account so
	 * the banner's date is the one the server recorded, never this browser's
	 * guess — a resend inside the minute sends nothing and records nothing.
	 */
	async sendVerification(): Promise<ApiError | undefined> {
		const result = await account.sendVerification();
		if (isApiError(result)) return result;
		const loaded = await account.loadAccount();
		if (loaded && !isApiError(loaded)) this.user = loaded.user;
		return undefined;
	}

	/**
	 * After `DELETE /api/me`: the deleted account's list leaves the screen,
	 * and the browser's own list, which the account never touched, returns.
	 */
	forget(): void {
		this.user = null;
		this.entitlements = null;
		this.subscription = null;
		this.status = 'anonymous';
		watchlist.detach();
	}
}

export const session = new SessionState();
