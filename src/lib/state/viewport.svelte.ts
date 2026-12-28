import { MediaQuery } from 'svelte/reactivity';

/**
 * The design's breakpoints, as reactive booleans.
 *
 * `MediaQuery` from svelte/reactivity wraps matchMedia in a rune, so reading
 * `.current` inside a $derived re-runs on resize with no listener bookkeeping.
 * Layout that CSS can handle stays in CSS — this is only for the cases where a
 * component genuinely has to render *different markup*, like collapsing the
 * right rail away.
 */
const verticalNav = new MediaQuery('(min-width: 1024px)');
const inspectorDocked = new MediaQuery('(min-width: 1280px)');
const rightRailCollapse = new MediaQuery('(max-width: 1279px)');
const railOverlay = new MediaQuery('(max-width: 1279px)');
const singleColumn = new MediaQuery('(max-width: 767px)');

class ViewportState {
	/** From 1024 up: the 64px vertical navigation rail sits on the workspace's left edge (#484). */
	get navRail() {
		return verticalNav.current;
	}

	/** From 1280 up: the right inspector / rail docks beside the main pane (#484). */
	get inspectorDock() {
		return inspectorDocked.current;
	}

	/** Below 1280: the right rail goes, and the market around the name moves under the watchlist (#204, #484). */
	get railCollapsed() {
		return rightRailCollapse.current;
	}

	/** Below 1280: the watchlist becomes an overlay from the top bar. */
	get watchlistOverlay() {
		return railOverlay.current;
	}

	/** Below 768: single column with a bottom tab bar for the five views. */
	get compact() {
		return singleColumn.current;
	}

	/** Overlay open/closed, only meaningful when `watchlistOverlay` is true. */
	watchlistOpen = $state(false);

	toggleWatchlist(): void {
		this.watchlistOpen = !this.watchlistOpen;
	}
}

export const viewport = new ViewportState();
