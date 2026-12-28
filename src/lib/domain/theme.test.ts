import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	THEME_COLOR,
	THEME_STORAGE_KEY,
	nextTheme,
	parseTheme,
	themeName,
	themeToggleLabel
} from './theme';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const TOKENS_CSS = read('../../styles/tokens.css');
const APP_HTML = read('../../app.html');

describe('theme helpers (#495)', () => {
	it('parses only "light" as light and defaults everything else to dark', () => {
		expect(parseTheme('light')).toBe('light');
		expect(parseTheme('dark')).toBe('dark');
		expect(parseTheme(null)).toBe('dark');
		expect(parseTheme(undefined)).toBe('dark');
		expect(parseTheme('')).toBe('dark');
		expect(parseTheme('sepia')).toBe('dark');
	});

	it('toggles between dark and light', () => {
		expect(nextTheme('dark')).toBe('light');
		expect(nextTheme('light')).toBe('dark');
	});

	it('names the opposite mode in the toggle label and the active mode in themeName', () => {
		expect(themeToggleLabel('dark')).toBe('Switch to light mode');
		expect(themeToggleLabel('light')).toBe('Switch to dark mode');
		expect(themeName('dark')).toBe('Obsidian Night');
		expect(themeName('light')).toBe('Daylight Broadsheet');
	});

	it('keeps THEME_COLOR aligned with --desk in tokens.css for both themes', () => {
		const darkDesk = TOKENS_CSS.match(/:root\s*\{[\s\S]*?--desk:\s*(#[0-9a-f]{6})/i)?.[1];
		const lightDesk = TOKENS_CSS.match(/\[data-theme='light'\]\s*\{[\s\S]*?--desk:\s*(#[0-9a-f]{6})/i)?.[1];
		expect(darkDesk?.toLowerCase()).toBe(THEME_COLOR.dark);
		expect(lightDesk?.toLowerCase()).toBe(THEME_COLOR.light);
	});

	it('bootstraps light mode pre-paint in src/app.html using the shared key and desk colour', () => {
		expect(APP_HTML).toContain(THEME_STORAGE_KEY);
		expect(APP_HTML).toContain(THEME_COLOR.light);
		expect(APP_HTML).toContain(`dataset.theme = 'light'`);
		expect(APP_HTML).toContain(`<meta name="theme-color" content="${THEME_COLOR.dark}" />`);
	});
});
