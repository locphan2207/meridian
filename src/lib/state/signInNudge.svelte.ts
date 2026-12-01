import { session } from './session.svelte';

/**
 * The signed-out nudge: "Sign in to save to your watchlist." (design/notes.md,
 * "Decided in the same round").
 *
 * Signed out, an add goes to `localStorage` and nothing says it will not follow
 * the reader anywhere. The line is said once, after the first add of a visit —
 * a page load, which is the life of this module — and never to a signed-in
 * reader. Nothing is persisted: the next visit is a new first add.
 *
 * The three surfaces read this and own their own looks: the rail's card
 * (`railShown`), the search footer (`session` alone — it is said whenever the
 * reader is adding, there being no earlier add to wait for) and the screener's
 * tip, which belongs to the add that was first (`noteAdd`'s answer).
 */
class SignInNudge {
	/** An add has happened this visit, signed out. */
	#added = $state(false);
	/** The rail's card was dismissed with its ✕. */
	#dismissed = $state(false);

	/** Whether the nudge applies at all: signed out, once the session has settled. */
	applies = $derived(session.status === 'anonymous');

	railShown = $derived(this.applies && this.#added && !this.#dismissed);

	/**
	 * Called by an entry point after it added a name. Returns true when this was
	 * the visit's first add while signed out — the one that earns a tip.
	 */
	noteAdd(): boolean {
		if (!this.applies || this.#added) return false;
		this.#added = true;
		return true;
	}

	dismissRail(): void {
		this.#dismissed = true;
	}
}

export const signInNudge = new SignInNudge();
