import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLUS_FEATURES } from './api';
import sizes from './plusShots.json';
import { SHOWCASES, SHOWCASE_CHIP } from './plusShowcase';

const entries = Object.entries(SHOWCASES);

describe('the Plus showcase copy', () => {
	it('covers every Plus feature that has a surface of its own', () => {
		const features = new Set(entries.map(([, s]) => s.feature));
		for (const f of PLUS_FEATURES.filter((f) => f !== 'lists')) expect(features.has(f)).toBe(true);
	});

	it('gives each surface a headline, a lede and two or three points with distinct icons', () => {
		for (const [key, s] of entries) {
			expect(s.headline.trim(), key).not.toBe('');
			expect(s.lede.trim(), key).not.toBe('');
			expect(s.points.length, key).toBeGreaterThanOrEqual(2);
			expect(s.points.length, key).toBeLessThanOrEqual(3);
			expect(new Set(s.points.map((p) => p.icon)).size, key).toBe(s.points.length);
		}
	});

	it('sells the feature rather than announcing the lock', () => {
		for (const [key, s] of entries) expect(s.headline, key).not.toMatch(/lock|upgrade|plus|subscribe/i);
	});

	it('is about the feature, never a name: no symbol, placeholder or example company', () => {
		for (const [key, s] of entries) {
			const words = [s.headline, s.lede, ...s.points.map((p) => p.text)];
			for (const w of words) {
				expect(w, key).not.toMatch(/\{|\}|\[|\]/);
				expect(w, key).not.toMatch(/EXMPL|Example Corp/);
				expect(w, key).not.toMatch(/\b(NVDA|AAPL|MSFT|TSLA)\b/);
			}
		}
	});

	it('names pictures that plus:shots wrote, both forms, with their sizes', () => {
		for (const [key, s] of entries) {
			expect(sizes[s.desktop]?.desktop, key).toHaveLength(2);
			expect(sizes[s.phone]?.phone, key).toHaveLength(2);
			expect(existsSync(`static/plus/${s.desktop}-desktop.webp`), key).toBe(true);
			expect(existsSync(`static/plus/${s.phone}-phone.webp`), key).toBe(true);
			expect(s.alt.desktop.trim(), key).not.toBe('');
			expect(s.alt.phone.trim(), key).not.toBe('');
		}
	});

	it('labels every picture as example data', () => {
		expect(SHOWCASE_CHIP).toMatch(/example data/i);
		expect(SHOWCASE_CHIP).toMatch(/preview/i);
	});
});
