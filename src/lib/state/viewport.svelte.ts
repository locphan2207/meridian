import { MediaQuery } from 'svelte/reactivity';

/**
 * The design's breakpoints, as reactive booleans.
 *
 * `MediaQuery` from svelte/reactivity wraps matchMedia in a rune, so reading
 * `.current` inside a $derived re-runs on resize with no listener bookkeeping.
 * Layout that CSS can handle stays in CSS — this is only for the cases where a
 * component genuinely has to render *different markup*, like collapsing the
 * right rail away, whose panels the drawer already carries as tabs.
 */
const rightRailCollapse = new MediaQuery('(max-width: 1599px)');
const railOverlay = new MediaQuery('(max-width: 1279px)');
const singleColumn = new MediaQuery('(max-width: 767px)');

class ViewportState {
	/** Below 1600: the rail goes; its panels are the Sentiment and News tabs. */
	get railCollapsed() {
		return rightRailCollapse.current;
	}

	/** Below 1280: the watchlist becomes an overlay from the top bar. */
	get watchlistOverlay() {
		return railOverlay.current;
	}

	/** Below 768: single column with a bottom tab bar for the four views. */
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
