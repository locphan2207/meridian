import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { over, ratio, type Rgba } from './contrast';
import {
	AURA_MID_STOP_DARK,
	AURA_MID_STOP_LIGHT,
	DEFAULT_AURA_ALPHA,
	FALLBACK_PALETTES,
	LOBE_B_ALPHA_SCALE,
	MAX_AURA_ALPHA,
	REST_POS_A,
	REST_POS_B,
	auraLobes,
	auraMidStopScale,
	clampAuraAlpha,
	clampPointer,
	createAuraState,
	dampFactor,
	isAuraColorSettled,
	lerp,
	lerpRgb,
	moodForRead,
	moodForStep,
	parseRgbChannels,
	staticAuraState,
	stepAuraState,
	targetLobePositions,
	type AuraMood
} from './signalAura';

describe('signalAura — mood mapping', () => {
	it('maps positive steps to bull when settled', () => {
		expect(moodForStep(1)).toBe('bull');
		expect(moodForStep(2)).toBe('bull');
		expect(moodForStep(3)).toBe('bull');
		expect(moodForRead({ step: 2 }, false)).toBe('bull');
	});

	it('maps negative steps to bear when settled', () => {
		expect(moodForStep(-1)).toBe('bear');
		expect(moodForStep(-2)).toBe('bear');
		expect(moodForStep(-3)).toBe('bear');
		expect(moodForRead({ step: -3 }, false)).toBe('bear');
	});

	it('maps zero, undefined, and non-finite steps to neutral', () => {
		expect(moodForStep(0)).toBe('neutral');
		expect(moodForStep(undefined)).toBe('neutral');
		expect(moodForStep(Number.NaN)).toBe('neutral');
		expect(moodForStep(Number.POSITIVE_INFINITY)).toBe('neutral');
		expect(moodForRead({ step: 0 })).toBe('neutral');
		expect(moodForRead({ step: undefined })).toBe('neutral');
		expect(moodForRead(undefined)).toBe('neutral');
	});

	it('forces pending reads to neutral regardless of step', () => {
		expect(moodForStep(3, true)).toBe('neutral');
		expect(moodForStep(-3, true)).toBe('neutral');
		expect(moodForRead({ step: 3 }, true)).toBe('neutral');
		expect(moodForRead({ step: -2 }, true)).toBe('neutral');
	});
});

describe('signalAura — RGB parsing & interpolation', () => {
	it('parses hex, rgb(), rgba(), and space/comma channel strings', () => {
		expect(parseRgbChannels('#38bdf8')).toEqual({ r: 56, g: 189, b: 248 });
		expect(parseRgbChannels('#0f8')).toEqual({ r: 0, g: 255, b: 136 });
		expect(parseRgbChannels('rgb(57 206 142)')).toEqual({ r: 57, g: 206, b: 142 });
		expect(parseRgbChannels('rgba(245, 94, 108, 0.5)')).toEqual({ r: 245, g: 94, b: 108 });
		expect(parseRgbChannels('15 86 110')).toEqual({ r: 15, g: 86, b: 110 });
		expect(parseRgbChannels('not-a-color')).toBeUndefined();
		expect(parseRgbChannels('')).toBeUndefined();
	});

	it('interpolates scalars and RGB triplets with clamped t', () => {
		expect(lerp(10, 30, 0)).toBe(10);
		expect(lerp(10, 30, 0.5)).toBe(20);
		expect(lerp(10, 30, 1)).toBe(30);
		expect(lerp(10, 30, -2)).toBe(10);
		expect(lerp(10, 30, 4)).toBe(30);

		const a = { r: 0, g: 100, b: 200 };
		const b = { r: 200, g: 200, b: 0 };
		expect(lerpRgb(a, b, 0)).toEqual(a);
		expect(lerpRgb(a, b, 0.5)).toEqual({ r: 100, g: 150, b: 100 });
		expect(lerpRgb(a, b, 1)).toEqual(b);
		expect(lerpRgb(a, b, 2)).toEqual(b);
	});

	it('computes bounded exponential damping factors', () => {
		expect(dampFactor(3, 0)).toBe(0);
		expect(dampFactor(3, -1)).toBe(0);
		expect(dampFactor(0, 0.016)).toBe(0);
		const step16 = dampFactor(3.2, 1 / 60);
		expect(step16).toBeGreaterThan(0);
		expect(step16).toBeLessThan(1);
		// Huge dt after background tab pause is capped at MAX_DT_SECONDS.
		expect(dampFactor(3.2, 5)).toBeCloseTo(dampFactor(3.2, 0.1), 8);
	});
});

describe('signalAura — pointer clamping, drift, and steady-state convergence', () => {
	it('clamps out-of-range and non-finite pointer coordinates into [0, 1]', () => {
		expect(clampPointer(-0.5, 1.8)).toEqual({ x: 0, y: 1 });
		expect(clampPointer(0.25, 0.75)).toEqual({ x: 0.25, y: 0.75 });
		expect(clampPointer(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({ x: 0.5, y: 0.5 });
	});

	it('drifts lobe A toward active pointer while counter-balancing lobe B', () => {
		const rest = targetLobePositions(0, { x: 0.5, y: 0.5 }, false);
		const topRight = targetLobePositions(0, { x: 1, y: 0 }, true);
		expect(topRight.a.x).toBeGreaterThan(rest.a.x);
		expect(topRight.a.y).toBeLessThan(rest.a.y);
		expect(topRight.b.x).toBeLessThan(rest.b.x);
		expect(topRight.b.y).toBeGreaterThan(rest.b.y);
	});

	it('converges lobe colours smoothly to target mood palette', () => {
		const bull = FALLBACK_PALETTES.dark.bull;
		const bear = FALLBACK_PALETTES.dark.bear;
		let state = createAuraState(bull);
		expect(isAuraColorSettled(state, bear)).toBe(false);

		// Simulate 2 seconds at 60fps.
		for (let i = 0; i < 120; i += 1) {
			state = stepAuraState(state, bear, 1 / 60);
		}
		expect(isAuraColorSettled(state, bear, 0.5)).toBe(true);
		expect(state.phase).toBeGreaterThan(0);
	});

	it('returns to resting centres after pointer leaves', () => {
		const neutral = FALLBACK_PALETTES.dark.neutral;
		let state = createAuraState(neutral);
		state = { ...state, pointer: { x: 0.95, y: 0.95 }, pointerActive: true };
		for (let i = 0; i < 90; i += 1) {
			state = stepAuraState(state, neutral, 1 / 60);
		}
		const pulledX = state.posA.x;
		expect(pulledX).toBeGreaterThan(REST_POS_A.x + 0.15);

		state = { ...state, pointerActive: false };
		for (let i = 0; i < 120; i += 1) {
			state = stepAuraState(state, neutral, 1 / 60);
		}
		expect(state.posA.x).toBeLessThan(pulledX - 0.1);
	});

	it('builds an exact single-frame static state for reduced motion', () => {
		const palette = FALLBACK_PALETTES.light.bull;
		const s = staticAuraState(palette);
		expect(s.a).toEqual(palette.a);
		expect(s.b).toEqual(palette.b);
		expect(s.posA).toEqual(REST_POS_A);
		expect(s.posB).toEqual(REST_POS_B);
		expect(s.phase).toBe(0);
		expect(s.pointerActive).toBe(false);
	});

	it('clamps alpha and produces two bounded lobes', () => {
		expect(clampAuraAlpha(undefined)).toBe(DEFAULT_AURA_ALPHA);
		expect(clampAuraAlpha(-0.2)).toBe(0);
		expect(clampAuraAlpha(0.9)).toBe(MAX_AURA_ALPHA);

		const lobes = auraLobes(createAuraState(FALLBACK_PALETTES.dark.neutral), 0.14);
		expect(lobes).toHaveLength(2);
		expect(lobes[0].alpha).toBeCloseTo(0.14, 6);
		expect(lobes[1].alpha).toBeCloseTo(0.14 * LOBE_B_ALPHA_SCALE, 6);
	});

	it('holds a fuller radial mid-stop in light mode than dark mode while staying bounded', () => {
		expect(auraMidStopScale('dark')).toBe(AURA_MID_STOP_DARK);
		expect(auraMidStopScale('light')).toBe(AURA_MID_STOP_LIGHT);
		expect(auraMidStopScale('light')).toBeGreaterThan(auraMidStopScale('dark'));
		expect(auraMidStopScale('light')).toBeLessThan(1);
	});
});

describe('signalAura — WCAG AA peak-blended contrast budget', () => {
	const tokensCss = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');
	const lightBlock = tokensCss.slice(tokensCss.indexOf("[data-theme='light']"));
	const tokenHex = (block: string, name: string): string => {
		const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i'));
		if (!m) throw new Error(`${name} not found in tokens.css`);
		return m[1];
	};

	const hex = (h: string): Rgba => ({
		r: parseInt(h.slice(1, 3), 16),
		g: parseInt(h.slice(3, 5), 16),
		b: parseInt(h.slice(5, 7), 16),
		a: 1
	});

	const MOODS: AuraMood[] = ['bull', 'neutral', 'bear'];

	it('keeps FALLBACK_PALETTES.light aligned with the light aura tokens in tokens.css', () => {
		const pairs: [AuraMood, string, string][] = [
			['bull', '--aura-bull-a', '--aura-bull-b'],
			['neutral', '--aura-neutral-a', '--aura-neutral-b'],
			['bear', '--aura-bear-a', '--aura-bear-b']
		];
		for (const [mood, tokA, tokB] of pairs) {
			expect(FALLBACK_PALETTES.light[mood].a).toEqual(parseRgbChannels(tokenHex(lightBlock, tokA)));
			expect(FALLBACK_PALETTES.light[mood].b).toEqual(parseRgbChannels(tokenHex(lightBlock, tokB)));
		}
	});

	it('keeps every dark-theme text token >= 4.5:1 even under worst-case two-lobe peak overlap', () => {
		const alpha = 0.14;
		const surfaces = [hex('#080b10'), hex('#0b0f16'), hex('#121822')];
		const texts: Rgba[] = [
			{ r: 238, g: 242, b: 248, a: 1 }, // --ink-body
			{ r: 238, g: 242, b: 248, a: 0.7 }, // --ink-secondary
			{ r: 238, g: 242, b: 248, a: 0.62 }, // --ink-label
			hex('#a3bdf9'), // --verdict-bull-text
			hex('#f9a781'), // --verdict-bear-text
			hex('#7dd3fc') // --accent-text
		];

		for (const mood of MOODS) {
			const pal = FALLBACK_PALETTES.dark[mood];
			for (const surface of surfaces) {
				const bgA = over({ ...pal.a, a: alpha }, surface);
				const bgBoth = over({ ...pal.b, a: alpha * LOBE_B_ALPHA_SCALE }, bgA);
				for (const fg of texts) {
					const effectiveFg = over(fg, bgBoth);
					expect(ratio(effectiveFg, bgBoth)).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});

	it('keeps every light-theme text token >= 4.5:1 even under worst-case two-lobe peak overlap', () => {
		const alpha = parseFloat(lightBlock.match(/--aura-alpha:\s*([\d.]+)/)?.[1] ?? '');
		expect(alpha).toBeCloseTo(0.18, 4);
		const surfaces = [hex('#f3f6fa'), hex('#ffffff'), hex('#f7f9fc')];
		const texts: Rgba[] = [
			{ r: 15, g: 23, b: 42, a: 1 }, // --ink-body
			{ r: 15, g: 23, b: 42, a: 0.8 }, // --ink-secondary
			{ r: 15, g: 23, b: 42, a: 0.72 }, // --ink-label
			hex('#1d439c'), // --verdict-bull-text
			hex('#8c3006'), // --verdict-bear-text
			hex('#084d66'), // --accent-text
			hex('#065f46'), // --up-text
			hex('#991b1b') // --down-text
		];

		for (const mood of MOODS) {
			const pal = FALLBACK_PALETTES.light[mood];
			for (const surface of surfaces) {
				const bgA = over({ ...pal.a, a: alpha }, surface);
				const bgBoth = over({ ...pal.b, a: alpha * LOBE_B_ALPHA_SCALE }, bgA);
				for (const fg of texts) {
					const effectiveFg = over(fg, bgBoth);
					expect(ratio(effectiveFg, bgBoth)).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});
});
