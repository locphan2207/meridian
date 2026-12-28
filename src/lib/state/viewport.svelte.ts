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
const verticalNav = new MediaQuery('(min-width: 768px)');
const inspectorDocked = new MediaQuery('(min-width: 1024px)');
const rightRailCollapse = new MediaQuery('(max-width: 1023px)');
const railOverlay = new MediaQuery('(max-width: 1279px)');
const singleColumn = new MediaQuery('(max-width: 767px)');

const WATCHLIST_COLLAPSED_KEY = 'meridian:watchlist-collapsed';
const INSPECTOR_COLLAPSED_KEY = 'meridian:inspector-collapsed';

function readFlag(key: string): boolean {
	if (typeof localStorage === 'undefined') return false;
	try {
		return localStorage.getItem(key) === '1';
	} catch {
		return false;
	}
}

function writeFlag(key: string, value: boolean): void {
	if (typeof localStorage === 'undefined') return;
	try {
		if (value) localStorage.setItem(key, '1');
		else localStorage.removeItem(key);
	} catch {
		/* private browsing or storage disabled */
	}
}

class ViewportState {
	/** From 768 up: the vertical navigation rail sits on the workspace's left edge (#484, #523). */
	get navRail() {
		return verticalNav.current;
	}

	/** From 1024 up: the right inspector docks beside the main pane (#484, #523). */
	get inspectorDock() {
		return inspectorDocked.current;
	}

	/** Below 1024: the right inspector goes, and the market around the name moves under the watchlist (#204, #484, #523). */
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

	/** Desktop (`>= 1280px`) watchlist rail collapsed by the reader, persisted in `localStorage` (#491). */
	watchlistCollapsed = $state(readFlag(WATCHLIST_COLLAPSED_KEY));

	/** Medium & desktop (`>= 1024px`) right SignalInspector collapsed by the reader, persisted in `localStorage` (#491, #523). */
	inspectorCollapsed = $state(readFlag(INSPECTOR_COLLAPSED_KEY));

	toggleWatchlist(): void {
		this.watchlistOpen = !this.watchlistOpen;
	}

	toggleWatchlistCollapsed(): void {
		this.watchlistCollapsed = !this.watchlistCollapsed;
		writeFlag(WATCHLIST_COLLAPSED_KEY, this.watchlistCollapsed);
	}

	toggleInspectorCollapsed(): void {
		this.inspectorCollapsed = !this.inspectorCollapsed;
		writeFlag(INSPECTOR_COLLAPSED_KEY, this.inspectorCollapsed);
	}
}

export const viewport = new ViewportState();
