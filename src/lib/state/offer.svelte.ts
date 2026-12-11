import {
	CORNER_KEY,
	cornerCardDue,
	dismissalStamp,
	noteOpened,
	readCorner,
	REMINDER_KEY,
	type CornerMemory
} from '$lib/domain/offer';
import { plus } from './plus.svelte';
import { session } from './session.svelte';

/**
 * The launch offer's two pieces of browser state (#366): the corner card's
 * memory and the trial reminder's daily dismissal. The rules are
 * `domain/offer.ts`; this holds what they are fed and writes it to
 * `localStorage`, which is a per-browser convenience — every read and write
 * is guarded, and a browser that keeps nothing only sees the card again.
 *
 * **The corner card.** `opened(symbol, initial)` is told each stock the
 * terminal shows, by the layout's `afterNavigate`: the page's first route is
 * `initial` and is remembered without counting as "opened since load", so
 * the card can never appear as a page loads. A lock card on screen holds it
 * back (`lockShown`, from `PlusShowcase`). The first time it is due it is
 * recorded as `shown`, so it is once per browser; it stays for this page's
 * life until closed or a sign-up.
 *
 * **The reminder.** Dismissed for the rest of the reader's day.
 */

function storage(): Storage | undefined {
	try {
		return typeof localStorage === 'undefined' ? undefined : localStorage;
	} catch {
		return undefined;
	}
}

function read(key: string): string | null {
	try {
		return storage()?.getItem(key) ?? null;
	} catch {
		return null;
	}
}

function write(key: string, value: string): void {
	try {
		storage()?.setItem(key, value);
	} catch {
		// Private mode or a full quota: the card or the notice may come back.
	}
}

class OfferState {
	#memory = $state<CornerMemory>(readCorner(read(CORNER_KEY)));
	#sinceLoad = $state(0);
	#seen = new Set<string>();
	#locks = $state(0);

	/** The card was first shown in this page's life and not closed since. */
	shownHere = $state(false);

	/** Whether the corner card is drawn now. */
	corner = $derived(
		cornerCardDue({
			signedOut: session.settled && !session.signedIn,
			offer: plus.terms?.offer !== undefined,
			opened: this.#memory.opened.length,
			openedSinceLoad: this.#sinceLoad,
			done: this.#memory.done,
			lockOnScreen: this.#locks > 0,
			shownHere: this.shownHere
		})
	);

	/** A stock the terminal now shows; `initial` for the route the page loaded on. */
	opened(symbol: string, initial: boolean): void {
		if (this.#seen.has(symbol)) return;
		this.#seen.add(symbol);
		const next = noteOpened(this.#memory, symbol);
		if (next !== this.#memory) this.#save(next);
		if (!initial) this.#sinceLoad += 1;
	}

	/** The card has been drawn: never again in this browser after this page's life. */
	markShown(): void {
		if (this.shownHere) return;
		this.shownHere = true;
		if (this.#memory.done === undefined) this.#save({ ...this.#memory, done: 'shown' });
	}

	dismissCorner(): void {
		this.shownHere = false;
		this.#save({ ...this.#memory, done: 'dismissed' });
	}

	/** An account was made in this browser: the card is done. */
	signedUp(): void {
		this.shownHere = false;
		this.#save({ ...this.#memory, done: 'signed-up' });
	}

	/** A lock card mounted; the returned function is its unmount. */
	lockShown(): () => void {
		this.#locks += 1;
		return () => {
			this.#locks -= 1;
		};
	}

	#save(memory: CornerMemory): void {
		this.#memory = memory;
		write(CORNER_KEY, JSON.stringify(memory));
	}

	/** The reader's date the trial reminder was last dismissed on. */
	reminderDismissed = $state<string | null>(read(REMINDER_KEY));

	dismissReminder(): void {
		const stamp = dismissalStamp(Date.now());
		this.reminderDismissed = stamp;
		write(REMINDER_KEY, stamp);
	}
}

export const offer = new OfferState();
