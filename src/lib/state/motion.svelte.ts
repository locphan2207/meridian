import { prefersReducedMotion } from 'svelte/motion';

/**
 * The numbers a Svelte transition needs, in one place.
 *
 * Durations are tokens, and every CSS animation in the product reads them from
 * `tokens.css`. A JS-driven transition cannot: `fly` takes a number, and no
 * amount of `var(--dur-view)` will reach it. So the three call sites that use
 * one — the view change, the search overlay and the drawer's tabs — were each
 * about to hard-code their own 220, which is how two of them end up at 200 and
 * 240 a year from now and nobody notices the product no longer moves at one
 * speed.
 *
 * These mirror `--dur-view` and are the only copies of it in JS. If that token
 * changes, this file is the one other line to change.
 *
 * ## Why reduced motion is read here rather than in a media query
 *
 * `@media (prefers-reduced-motion: reduce)` cannot reach a transition the
 * compiler drives, so the preference has to be a value. Under it these return a
 * zero duration and no displacement rather than a shortened one: the design
 * drops the rise entirely, and a 60ms version of a movement someone asked not
 * to see is still the movement.
 *
 * `viewport.svelte.ts` is the pattern — a design-system fact the layout has to
 * read as a value rather than express in CSS, exposed as reactive getters.
 */
class MotionState {
	/** True when the reader has asked the interface to hold still. */
	get reduced(): boolean {
		return prefersReducedMotion.current;
	}

	/**
	 * A view change: fade, and rise 6px. Used for the workspace on a route
	 * change and for the drawer's body on a tab change — the same gesture at two
	 * scales, because in both cases the reader chose to look at something else.
	 */
	get view(): { y: number; duration: number; opacity: number } {
		return this.reduced
			? { y: 0, duration: 0, opacity: 1 }
			: { y: 6, duration: 220, opacity: 0 };
	}

	/**
	 * A panel arriving over the app: the search overlay. Rises further than a
	 * view change because it travels further — it is coming from nowhere rather
	 * than replacing something in place — and leaves faster than it arrives,
	 * since a dismissal the reader has already committed to should not be
	 * something they wait out.
	 */
	get overlayIn(): { y: number; duration: number } {
		return this.reduced ? { y: 0, duration: 0 } : { y: 10, duration: 220 };
	}

	get overlayOut(): { y: number; duration: number } {
		return this.reduced ? { y: 0, duration: 0 } : { y: 6, duration: 120 };
	}

	/** The scrim under a panel — opacity only, matched to the panel it dims. */
	get scrimIn(): { duration: number } {
		return { duration: this.reduced ? 0 : 220 };
	}

	get scrimOut(): { duration: number } {
		return { duration: this.reduced ? 0 : 120 };
	}
}

export const motion = new MotionState();
