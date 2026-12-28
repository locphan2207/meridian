/**
 * Theme mode: Obsidian Night (default) and Daylight Broadsheet (#495).
 *
 * Pure helpers kept free of Svelte and DOM globals so both the pre-paint
 * bootstrap in `src/app.html` and the reactive store in
 * `src/lib/state/theme.svelte.ts` agree on the storage key, allowed values
 * and `<meta name="theme-color">` hexes.
 */

export type ThemeMode = 'dark' | 'light';

/** Browser storage key holding the reader's explicit theme choice. */
export const THEME_STORAGE_KEY = 'meridian:theme';

/**
 * Browser chrome tint (`<meta name="theme-color">`) for each theme: copied
 * from `--desk` in `src/styles/tokens.css` and verified by `theme.test.ts`.
 */
export const THEME_COLOR: Record<ThemeMode, string> = {
	dark: '#05070a',
	light: '#e6dfd2'
};

/** Coerce a persisted storage value to a valid theme, defaulting to dark. */
export function parseTheme(raw: string | null | undefined): ThemeMode {
	return raw === 'light' ? 'light' : 'dark';
}

/** The opposite theme mode for the top bar's toggle control. */
export function nextTheme(mode: ThemeMode): ThemeMode {
	return mode === 'light' ? 'dark' : 'light';
}

/** Accessible label describing what pressing the theme toggle will do. */
export function themeToggleLabel(mode: ThemeMode): string {
	return mode === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
}

/** Editorial name of the active theme. */
export function themeName(mode: ThemeMode): string {
	return mode === 'light' ? 'Daylight Broadsheet' : 'Obsidian Night';
}
