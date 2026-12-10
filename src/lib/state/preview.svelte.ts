import { isApiError, type ApiPlusPreview } from '$lib/data/api';
import { previewing, readPreview, writePreview } from '$lib/data/preview';
import { session } from './session.svelte';

/**
 * The owner's "View as" control (`PLUS_PREVIEW`; `domain/plusPreview.ts`).
 *
 * `view` is the state this browser is previewing, `null` for everyone the
 * switch does not name — which is every reader but the owner, whose browsers
 * never carry the cookie and so never make the read. `choose` writes a new
 * state and reloads the page, so every panel, chip and list is drawn from the
 * server's answer for it rather than from what was already in memory.
 *
 * Checkout and the portal in preview (`checkout`, `PORTAL_STAND_IN`) never
 * reach Stripe: the continue button switches the state to Plus and lands on
 * `/plus/welcome`, as the memory driver's settlement in place does; the
 * portal is a page that says it stands in for one.
 *
 * One `$effect.root`, job 1 (an outside system, the cookie): a sign-in marks
 * this browser (`/api/auth/signin`) after its response was answered without
 * the preview, and a sign-out unmarks it; either way the page reloads once,
 * since what was drawn belongs to the other state.
 */

/** Where the portal and "Keep Plus" go in preview. */
export const PORTAL_STAND_IN = '/plus/stand-in';

class PreviewState {
	view = $state<ApiPlusPreview | null>(null);
	/** A write failed; the control says so in the server's words. */
	error = $state<string | null>(null);
	busy = $state(false);

	active = $derived(this.view !== null);

	#asked = false;

	/** Reads the state once a page, only in a browser the server marked. */
	load(): void {
		if (this.#asked || !previewing()) return;
		this.#asked = true;
		void readPreview().then((answer) => {
			if (!isApiError(answer)) this.view = answer;
		});
	}

	/** Writes `next` and reloads into it. */
	async choose(next: ApiPlusPreview, then?: string): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.error = null;
		const answer = await writePreview(next);
		if (isApiError(answer)) {
			this.busy = false;
			this.error = answer.error;
			return;
		}
		if (then) window.location.assign(then);
		else window.location.reload();
	}

	/** The upgrade sheet's continue, in preview: Plus, then the welcome page. */
	async checkout(returnTo: string): Promise<void> {
		const base = this.view ?? { as: 'free' as const, offer: false };
		await this.choose({ ...base, as: 'plus' }, `/plus/welcome?return=${encodeURIComponent(returnTo)}`);
	}

	constructor() {
		if (typeof window === 'undefined') return;
		$effect.root(() => {
			$effect(() => {
				if (!session.settled) return;
				const marked = previewing();
				// Signed in on a marked browser, holding an account answered
				// without the preview (the sign-in's own response): reload into it.
				if (marked && session.signedIn && session.entitlements?.billable === false) reloadOnce();
				// Signed out of a preview: the page still holds the state's answers.
				if (!marked && this.view !== null) reloadOnce();
			});
		});
	}
}

/**
 * At most one reload in fifteen seconds, so a server that cannot confirm the
 * account (the store did not answer) leaves the page as it is rather than
 * reloading it forever.
 */
function reloadOnce(): void {
	const KEY = 'plus-preview-reload';
	try {
		const last = Number(sessionStorage.getItem(KEY) ?? 0);
		if (Date.now() - last < 15_000) return;
		sessionStorage.setItem(KEY, String(Date.now()));
	} catch {
		return;
	}
	window.location.reload();
}

export const preview = new PreviewState();
