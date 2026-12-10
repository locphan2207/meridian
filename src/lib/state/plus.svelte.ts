import { isApiError, type ApiPlusTerms, type PlusFeature } from '$lib/data/api';
import { plusTerms, startCheckout } from '$lib/data/plus';
import type { BillingInterval } from '$lib/domain/billing';
import { lockAction, marked, plusFeatures } from '$lib/domain/plusLock';
import { PENDING_RETURN_KEY, pendingFor, type Continuation, type PendingReturn, type SheetIntent } from '$lib/domain/upgrade';
import { Resource } from './resource.svelte';
import { preview } from './preview.svelte';
import { session } from './session.svelte';

/**
 * Meridian Plus as the chrome sees it (#359; `design/plus.md` §1, "Two
 * readers, two jobs").
 *
 * Two things, both for the parts of the screen that have no response of
 * their own to draw from — the PLUS chips beside the nav items and drawer
 * tabs, the phone bar's dots, and the lock card's button:
 *
 * - **`terms`**, `GET /api/plus`, loaded once a session (five minutes'
 *   TTL, the route's own `max-age`) through the shared `Resource`. The
 *   app shell kicks it off; nothing else does.
 * - **`features`**, what the chrome treats as open — the account's own list
 *   signed in, `[]` or everything signed out by `billable`. The rule is
 *   `plusFeatures` in `domain/plusLock.ts`, and it is the only one.
 *
 * Everything here but the load is `$derived`. A panel never reads
 * `features`: it draws from its own answer (`preview`, a `402`, or the
 * whole), so a chip and a panel cannot be made to disagree by this module.
 *
 * **The upgrade sheet** (#364). `openSheet(intent)` opens it over whatever
 * is on screen; `lib/plus/UpgradeSheet.svelte`, mounted once in the app
 * layout, draws it from `sheet`. `checkout` asks our server for Stripe's
 * Checkout URL and sends the browser there — the one write the sheet makes,
 * and never a grant: only the signed webhook turns a payment into Plus, and
 * `/plus/welcome` waits for it. Before leaving, the page and the drawer's tab
 * are kept in `sessionStorage` (`PendingReturn`), so the return reopens the
 * tab the lock was on even where the tab has no route of its own.
 *
 * Billing off, `openSheet` does nothing: no lock calls it then, and a call
 * that slipped through must not draw a price in a build that sells nothing.
 */

const TERMS = 'terms';

export type { SheetIntent } from '$lib/domain/upgrade';

/** The sheet as drawn: what was pressed, the chosen period, and how far the hand-off got. */
export interface SheetState {
	intent: SheetIntent;
	interval: BillingInterval;
	/** `choose` — the sheet; `opening` — A, asking for the URL and leaving; `failed` — the route's sentence. */
	phase: 'choose' | 'opening' | 'failed';
	/** Stripe's URL, once the server answered: the "Open checkout" link if nothing happens. */
	url?: string;
	error?: string;
}

function storage(): Storage | undefined {
	try {
		return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
	} catch {
		return undefined;
	}
}

class PlusState {
	#terms = new Resource<ApiPlusTerms>((_, signal) => plusTerms(signal), { ttl: 5 * 60_000 });

	/** `GET /api/plus`, once it has answered. */
	terms = $derived(this.#terms.get(TERMS));

	features = $derived(
		plusFeatures({
			settled: session.settled,
			signedIn: session.signedIn,
			accountFeatures: session.entitlements?.features,
			terms: this.terms
		})
	);

	/** Why the terms read failed, with nothing in hand: the plans page says so, with Retry (#363). */
	termsFailure = $derived(this.terms ? undefined : this.#terms.failure(TERMS)?.message);

	/** The lock card's button for this reader: `unlock`, `trial` or `join`. */
	action = $derived(lockAction(session.signedIn, this.terms));

	/** Idempotent and TTL-gated: safe from an `$effect` on every render. */
	load(): void {
		this.#terms.load(TERMS);
	}

	/** Try the terms again, past the TTL — the plans page's Retry (#363). */
	retryTerms(): void {
		this.#terms.load(TERMS, true);
	}

	/** Whether the chrome marks this feature PLUS — false for an entitled reader. */
	locked(feature: PlusFeature | undefined): boolean {
		return marked(this.features, feature);
	}

	/** The open upgrade sheet; `null` when none is. */
	sheet = $state<SheetState | null>(null);

	/** The one-line notice after a closed checkout (E), shown by the layout. */
	toast = $state<string | null>(null);

	/**
	 * The upgrade sheet, over the page. Nothing while this build sells nothing.
	 * It opens on `interval` — Monthly unless the caller says otherwise, as the
	 * plans page does with the period its toggle shows (#363).
	 */
	openSheet(intent: SheetIntent, interval: BillingInterval = 'month'): void {
		if (!this.terms?.billable) return;
		this.sheet = { intent, interval, phase: 'choose' };
	}

	closeSheet(): void {
		this.sheet = null;
	}

	/** Remembers where the sheet was opened, for the return from Stripe or sign-up. */
	keepReturn(path: string, tab?: string): void {
		const pending: PendingReturn = { path, tab, at: Date.now() };
		try {
			storage()?.setItem(PENDING_RETURN_KEY, JSON.stringify(pending));
		} catch {
			// Private mode or a full quota: the path alone still comes back.
		}
	}

	/** The kept return for `path`, if fresh; read once and cleared. */
	takeReturn(path: string): PendingReturn | undefined {
		const store = storage();
		let raw: string | null = null;
		try {
			raw = store?.getItem(PENDING_RETURN_KEY) ?? null;
		} catch {
			return undefined;
		}
		const pending = pendingFor(raw, path, Date.now());
		if (pending) {
			try {
				store?.removeItem(PENDING_RETURN_KEY);
			} catch {
				// Left to go stale on its own.
			}
		}
		return pending;
	}

	/** The kept return for `path` without clearing it — the welcome page's label. */
	peekReturn(path: string): PendingReturn | undefined {
		try {
			return pendingFor(storage()?.getItem(PENDING_RETURN_KEY) ?? null, path, Date.now());
		} catch {
			return undefined;
		}
	}

	/**
	 * Hand-off A: asks our server for the Checkout URL and follows it. A `409`
	 * (the account already has Plus) and every other refusal stay on the sheet
	 * in the route's own words.
	 */
	async checkout(interval: BillingInterval, returnTo: string): Promise<void> {
		const intent = this.sheet?.intent ?? 'plans';
		if (this.sheet?.phase === 'opening') return;
		this.sheet = { intent, interval, phase: 'opening' };

		// The owner's preview (`PLUS_PREVIEW`) never reaches Stripe: the state
		// turns to Plus and the welcome page follows, as the memory driver's
		// settlement in place does.
		if (preview.active) {
			await preview.checkout(returnTo);
			if (preview.error && this.sheet) this.sheet = { intent, interval, phase: 'failed', error: preview.error };
			return;
		}

		const result = await startCheckout(interval, returnTo);
		if (!this.sheet || this.sheet.phase !== 'opening') return;
		if (isApiError(result)) {
			this.sheet = { intent, interval, phase: 'failed', error: result.error };
			return;
		}
		this.sheet = { ...this.sheet, url: result.url };
		window.location.assign(result.url);
	}

	/** After sign-up or sign-in from the sheet: checkout opens with the period chosen before. */
	resume(c: Continuation): void {
		this.sheet = { intent: 'plans', interval: c.interval, phase: 'choose' };
		void this.checkout(c.interval, c.returnTo);
	}
}

export const plus = new PlusState();
