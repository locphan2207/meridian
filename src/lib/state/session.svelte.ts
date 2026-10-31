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
	PRIMARY_LIST,
	type ApiAccount,
	type ApiEntitlements,
	type ApiPrefs,
	type ApiUser,
	type ProFeature
} from '$lib/data/api';
import * as account from '$lib/data/account';
import { openingSymbol } from '$lib/domain/account';
import { selection } from './selection.svelte';
import { terminal } from './terminal.svelte';
import { watchlist } from './watchlist.svelte';

type Status = 'unknown' | 'anonymous' | 'signed-in';

/** Long enough to collapse a burst of chip clicks, short enough to feel saved. */
const PREFS_DEBOUNCE_MS = 750;

class SessionState {
	user = $state<ApiUser | null>(null);
	status = $state<Status>('unknown');

	/** True once `restore()` has settled, whichever way it went. */
	settled = $derived(this.status !== 'unknown');
	signedIn = $derived(this.status === 'signed-in');

	/** The signed-in account's plan, from the same table the server refuses from. */
	entitlements = $state<ApiEntitlements | null>(null);

	/**
	 * Whether asking for a gated feature is worth a request.
	 *
	 * False only when the account's own `features` list says no on a deployment
	 * that sells it — so a free account never asks for what it would be refused.
	 * Signed out there is no list to read, and the route decides: its `402` is
	 * an answer the caller draws as nothing. This is presentation, not the gate;
	 * `requireFeature` in `routes/api/` is.
	 */
	allows(feature: ProFeature): boolean {
		const e = this.entitlements;
		if (!e) return true;
		return !e.billable || e.features.includes(feature);
	}

	#prefsTimer: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Asks the server who this is. Called once, when the app shell mounts.
	 *
	 * Signed out, this is where the anonymous watchlist comes back from
	 * `localStorage` — which is what makes a visitor's curated rail survive a
	 * refresh without an account, and what there is to merge if they later make
	 * one.
	 *
	 * Skipped once an account is held. Signing in ends in a navigation that
	 * mounts the shell, so this runs straight after `adoptAfterAuth` — and the
	 * answer it fetched was the stored list, which replaced the merged rail
	 * before the merge's debounced `PUT` went out, so the server ended up with
	 * the stored list too and the anonymous one was gone. The sign-in response
	 * already carried the whole account; there is nothing to ask for. Checked
	 * again after the request, because a sign-in can land while it is in flight.
	 */
	async restore(): Promise<void> {
		if (this.signedIn) return;
		const loaded = await account.loadAccount();
		if (this.signedIn) return;

		if (!loaded) {
			this.user = null;
			this.status = 'anonymous';
			watchlist.restoreLocal();
			return;
		}

		selection.suggest(this.#adopt(loaded));
	}

	/**
	 * Applies a signed-in account to the app's state, and answers with the
	 * symbol it opens on — left to each caller, since only one of them may
	 * override what is already open.
	 */
	#adopt(loaded: ApiAccount): string | undefined {
		this.user = loaded.user;
		this.status = 'signed-in';
		this.entitlements = loaded.entitlements;

		this.#applyPrefs(loaded.prefs);

		const stored = loaded.lists.find((list) => list.id === PRIMARY_LIST)?.symbols ?? [];
		// The cap travels with the account: `mergeLocal` writes back what it
		// merged, so merging a Pro rail against the free limit would delete the
		// overflow rather than refuse it.
		watchlist.adopt(stored, loaded.entitlements.watchlistSize);

		return openingSymbol(loaded.prefs, stored);
	}

	/**
	 * Takes an account from a sign-in or sign-up response.
	 *
	 * Separate from `restore` because the merge only happens here: what is on
	 * the rail at the moment of signing in is what an anonymous visitor
	 * curated, and it should not be discarded by the account they just made.
	 *
	 * Signing in is itself the choice of where to land, so the account's
	 * symbol replaces whatever was open rather than deferring to it. It is read
	 * from the account's stored list, not the merged one: an anonymous rail
	 * nobody curated is the eight defaults, and merging puts those first.
	 *
	 * The anonymous rail is read back from `localStorage` first: arriving at the
	 * sign-in page by its URL never mounts the shell, so `restore` never ran and
	 * the rail in memory is the defaults rather than what the visitor curated.
	 *
	 * Only a curated rail is merged. A visitor who never touched it holds the
	 * eight defaults, and merging those would prepend them to the account's
	 * list and write that back — on every fresh device signed into.
	 */
	adoptAfterAuth(loaded: ApiAccount): void {
		watchlist.restoreLocal();
		const local = watchlist.curatedLocal();
		const opening = this.#adopt(loaded);
		if (local) watchlist.mergeLocal(local);
		if (opening) selection.select(opening);
	}

	#applyPrefs(prefs: ApiPrefs): void {
		terminal.range = prefs.chartRange;
		terminal.showGreeks = prefs.showGreeks;
		this.#watchPrefs();
	}

	#stopWatching: (() => void) | undefined;

	/**
	 * Writes the terminal's view choices back when they change — the range and
	 * the greeks, not the open tab: the drawer always opens on Overview, so a
	 * tab click is nothing to remember and must not cost a `PATCH`.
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
				// Read both so the effect depends on both.
				const snapshot = [terminal.range, terminal.showGreeks];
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
	 * A no-op signed out: an anonymous visitor's range chip is a session-long
	 * choice and there is nowhere to put it.
	 */
	syncPrefs(): void {
		if (!this.signedIn) return;

		clearTimeout(this.#prefsTimer);
		this.#prefsTimer = setTimeout(() => {
			void account.patchAccount({
				prefs: {
					chartRange: terminal.range,
					showGreeks: terminal.showGreeks
				}
			});
		}, PREFS_DEBOUNCE_MS);
	}

	async signOut(everywhere = false): Promise<void> {
		await account.signOut(everywhere);
		this.user = null;
		this.status = 'anonymous';
		this.entitlements = null;
		this.#stopWatching?.();
		this.#stopWatching = undefined;
		// The rail keeps what is on it rather than emptying, but only for this
		// page: it is not stored, and is not merged into the next account
		// signed into unless it is edited first. `watchlist.detach` says why.
		watchlist.detach();
	}

	/** After `DELETE /api/me`, where keeping the list would be the wrong answer. */
	forget(): void {
		this.user = null;
		this.status = 'anonymous';
		this.entitlements = null;
		watchlist.clearLocal();
	}
}

export const session = new SessionState();
