import {
	THEME_COLOR,
	THEME_STORAGE_KEY,
	nextTheme,
	parseTheme,
	type ThemeMode
} from '$lib/domain/theme';
import { metrics } from './metrics.svelte';

/**
 * Reactive theme state for Obsidian Night (default) and Daylight Broadsheet
 * (`[data-theme='light']`, #495).
 *
 * The initial value is read synchronously from `document.documentElement` (which
 * `src/app.html`'s inline pre-paint script has already populated when
 * `localStorage` holds `'light'`) so the first render never disagrees with the
 * painted document and never flashes the wrong polarity.
 */

function readInitial(): ThemeMode {
	if (typeof document !== 'undefined') {
		if (document.documentElement.dataset.theme === 'light') return 'light';
	}
	if (typeof localStorage !== 'undefined') {
		try {
			return parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
		} catch {
			return 'dark';
		}
	}
	return 'dark';
}

function applyToDocument(mode: ThemeMode): void {
	if (typeof document === 'undefined') return;
	const root = document.documentElement;
	if (mode === 'light') root.dataset.theme = 'light';
	else delete root.dataset.theme;

	document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', mode);
	document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[mode]);
}

function persist(mode: ThemeMode): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(THEME_STORAGE_KEY, mode);
	} catch {
		/* storage disabled or quota full; in-memory state still switches */
	}
}

class ThemeState {
	#mode = $state<ThemeMode>(readInitial());

	constructor() {
		if (typeof window !== 'undefined') {
			window.addEventListener('storage', (event) => {
				if (event.key !== THEME_STORAGE_KEY) return;
				const next = parseTheme(event.newValue);
				this.#mode = next;
				applyToDocument(next);
			});
		}
	}

	get mode(): ThemeMode {
		return this.#mode;
	}

	get light(): boolean {
		return this.#mode === 'light';
	}

	set(mode: ThemeMode): void {
		this.#mode = mode;
		applyToDocument(mode);
		persist(mode);
	}

	toggle(): void {
		this.set(nextTheme(this.#mode));
		metrics.track('theme.toggle');
	}
}

export const theme = new ThemeState();
