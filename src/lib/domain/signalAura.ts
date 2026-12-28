import type { Read } from './theRead';

/**
 * Signal-Mood ambient aura — pure mood mapping, RGB cross-blending, and
 * pointer-responsive lobe drift (#502).
 *
 * Kept strictly in `src/lib/domain/` with zero Svelte or DOM imports so every
 * transition, clamping boundary, and WCAG contrast budget is unit-tested
 * independently of the canvas element (`src/lib/ui/SignalAura.svelte`).
 */

export type AuraMood = 'bull' | 'neutral' | 'bear';

/** sRGB colour channels in `[0, 255]`. */
export interface Rgb {
	r: number;
	g: number;
	b: number;
}

/** Pair of radial glow lobe colours for a single mood. */
export interface AuraPalette {
	a: Rgb;
	b: Rgb;
}

export type AuraPaletteMap = Record<AuraMood, AuraPalette>;

/** Normalised coordinates inside the host surface, `[0, 1] × [0, 1]`. */
export interface Vec2 {
	x: number;
	y: number;
}

/** Mutable-free frame snapshot advanced once per animation frame. */
export interface AuraState {
	a: Rgb;
	b: Rgb;
	posA: Vec2;
	posB: Vec2;
	pointer: Vec2;
	pointerActive: boolean;
	/** Slow ambient phase in radians. */
	phase: number;
}

/** Render-ready radial lobe descriptor consumed by the 2D canvas painter. */
export interface AuraLobe {
	/** Normalised centre X `[0, 1]`. */
	x: number;
	/** Normalised centre Y `[0, 1]`. */
	y: number;
	/** Radius as a multiple of `max(width, height)`. */
	radius: number;
	color: Rgb;
	/** Peak centre alpha `[0, 1]`. */
	alpha: number;
}

/** Maximum single-step delta (seconds) so tab resumes never jump. */
export const MAX_DT_SECONDS = 0.1;

/** Exponential damping rates (per second). */
export const COLOR_DAMP_RATE = 3.2;
export const POSITION_DAMP_RATE = 2.8;

/** Ambient drift speed (radians per second — ~18s calm breathing cycle). */
export const DRIFT_RAD_PER_SEC = 0.35;

/** Resting lobe centres keep the two glows gently offset across the hero. */
export const REST_POS_A: Readonly<Vec2> = { x: 0.24, y: 0.28 };
export const REST_POS_B: Readonly<Vec2> = { x: 0.78, y: 0.72 };

/** How strongly lobe A tracks the pointer, and how gently lobe B counter-balances. */
export const POINTER_PULL_A = 0.36;
export const POINTER_COUNTER_B = 0.14;

/** Relative lobe radii (multiples of `max(width, height)`). */
export const LOBE_RADIUS_A = 0.82;
export const LOBE_RADIUS_B = 0.76;

/** Secondary lobe alpha scale relative to the primary `--aura-alpha`. */
export const LOBE_B_ALPHA_SCALE = 0.85;

/** Radial gradient mid-stop (45% radius) alpha scale by theme polarity (#517). */
export const AURA_MID_STOP_DARK = 0.48;
export const AURA_MID_STOP_LIGHT = 0.56;

/** Return the radial mid-stop alpha multiplier for the active theme polarity. */
export function auraMidStopScale(mode: 'dark' | 'light'): number {
	return mode === 'light' ? AURA_MID_STOP_LIGHT : AURA_MID_STOP_DARK;
}

/** Default safe fallback alpha when CSS tokens are unavailable. */
export const DEFAULT_AURA_ALPHA = 0.12;

/** Hard upper bound on peak alpha to protect contrast even on malformed tokens. */
export const MAX_AURA_ALPHA = 0.22;

/**
 * Map a Signal Read stance step (and pending state) to an ambient aura mood.
 *
 * - Bullish / constructive (`step > 0`, settled) -> `'bull'`
 * - Bearish / cautious (`step < 0`, settled) -> `'bear'`
 * - Neutral / evenly split / absent / pending (`step === 0`, `undefined`, or `pending`) -> `'neutral'`
 */
export function moodForStep(step: number | undefined, pending = false): AuraMood {
	if (pending || step === undefined || !Number.isFinite(step) || step === 0) return 'neutral';
	return step > 0 ? 'bull' : 'bear';
}

/** Convenience wrapper accepting a `Read` record (or `undefined`). */
export function moodForRead(read: Pick<Read, 'step'> | undefined, pending = false): AuraMood {
	return moodForStep(read?.step, pending);
}

/** Clamp a numeric value into `[min, max]`, guarding `NaN` to `min`. */
export function clamp(value: number, min: number, max: number): number {
	if (!Number.isFinite(value)) return min;
	if (value < min) return min;
	if (value > max) return max;
	return value;
}

/** Clamp a normalised pointer coordinate into `[0, 1]`, defaulting non-finite values to `0.5`. */
export function clampUnit(value: number): number {
	if (!Number.isFinite(value)) return 0.5;
	if (value < 0) return 0;
	if (value > 1) return 1;
	return value;
}

/** Clamp a normalised pointer position into `[0, 1] × [0, 1]`. */
export function clampPointer(x: number, y: number): Vec2 {
	return { x: clampUnit(x), y: clampUnit(y) };
}

/** Clamp a parsed `--aura-alpha` token into `[0, MAX_AURA_ALPHA]`. */
export function clampAuraAlpha(raw: number | undefined): number {
	if (raw === undefined || !Number.isFinite(raw)) return DEFAULT_AURA_ALPHA;
	return clamp(raw, 0, MAX_AURA_ALPHA);
}

/** Linear interpolation with `t` clamped to `[0, 1]`. */
export function lerp(from: number, to: number, t: number): number {
	const k = clamp(t, 0, 1);
	return from + (to - from) * k;
}

/** Channel-wise RGB linear interpolation with `t` clamped to `[0, 1]`. */
export function lerpRgb(from: Rgb, to: Rgb, t: number): Rgb {
	const k = clamp(t, 0, 1);
	return {
		r: lerp(from.r, to.r, k),
		g: lerp(from.g, to.g, k),
		b: lerp(from.b, to.b, k)
	};
}

/** Frame-rate-independent exponential smoothing factor in `[0, 1]`. */
export function dampFactor(rate: number, dtSeconds: number): number {
	if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(dtSeconds) || dtSeconds <= 0) {
		return 0;
	}
	const dt = Math.min(dtSeconds, MAX_DT_SECONDS);
	return 1 - Math.exp(-rate * dt);
}

/**
 * Parse `#rrggbb`, `#rgb`, `rgb(r g b)`, `rgb(r, g, b)`, or bare channel triples
 * (`"56 189 248"`) into an `Rgb` record. Returns `undefined` when unparseable.
 */
export function parseRgbChannels(raw: string | null | undefined): Rgb | undefined {
	if (!raw) return undefined;
	const s = raw.trim();
	if (!s) return undefined;

	if (s.startsWith('#')) {
		const hex = s.slice(1);
		if (/^[0-9a-f]{3}$/i.test(hex)) {
			return {
				r: parseInt(hex[0] + hex[0], 16),
				g: parseInt(hex[1] + hex[1], 16),
				b: parseInt(hex[2] + hex[2], 16)
			};
		}
		if (/^[0-9a-f]{6}$/i.test(hex)) {
			return {
				r: parseInt(hex.slice(0, 2), 16),
				g: parseInt(hex.slice(2, 4), 16),
				b: parseInt(hex.slice(4, 6), 16)
			};
		}
		return undefined;
	}

	const match = s.match(
		/^(?:rgba?\(\s*)?(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)(?:\s*(?:\/|,)\s*[\d.]+%?)?\s*\)?$/i
	);
	if (!match) return undefined;
	return {
		r: clamp(Number(match[1]), 0, 255),
		g: clamp(Number(match[2]), 0, 255),
		b: clamp(Number(match[3]), 0, 255)
	};
}

/** Compute target lobe positions for the given ambient phase and pointer state. */
export function targetLobePositions(
	phase: number,
	pointer: Vec2,
	pointerActive: boolean
): { a: Vec2; b: Vec2 } {
	const p = Number.isFinite(phase) ? phase : 0;
	const restA: Vec2 = {
		x: REST_POS_A.x + Math.sin(p) * 0.055,
		y: REST_POS_A.y + Math.cos(p * 0.73) * 0.045
	};
	const restB: Vec2 = {
		x: REST_POS_B.x + Math.cos(p * 0.61) * 0.055,
		y: REST_POS_B.y + Math.sin(p * 0.89) * 0.045
	};

	if (!pointerActive) {
		return {
			a: clampPointer(restA.x, restA.y),
			b: clampPointer(restB.x, restB.y)
		};
	}

	const ptr = clampPointer(pointer.x, pointer.y);
	const targetA: Vec2 = {
		x: lerp(restA.x, ptr.x, POINTER_PULL_A),
		y: lerp(restA.y, ptr.y, POINTER_PULL_A)
	};
	// Counter-shift lobe B subtly around its resting anchor so both glows remain
	// spatially balanced and do not collapse onto a single high-alpha hotspot.
	const targetB: Vec2 = {
		x: restB.x + (0.5 - ptr.x) * POINTER_COUNTER_B,
		y: restB.y + (0.5 - ptr.y) * POINTER_COUNTER_B
	};

	return {
		a: clampPointer(targetA.x, targetA.y),
		b: clampPointer(targetB.x, targetB.y)
	};
}

/** Build an initial animated state starting at the given palette and resting centres. */
export function createAuraState(palette: AuraPalette): AuraState {
	return {
		a: { ...palette.a },
		b: { ...palette.b },
		posA: { ...REST_POS_A },
		posB: { ...REST_POS_B },
		pointer: { x: 0.5, y: 0.5 },
		pointerActive: false,
		phase: 0
	};
}

/**
 * Build a calm, single-frame static state for `prefers-reduced-motion: reduce`.
 * No drift, no pointer tracking, exact target mood colours.
 */
export function staticAuraState(palette: AuraPalette): AuraState {
	return createAuraState(palette);
}

/** Advance the aura state smoothly toward `target` over `dtSeconds`. */
export function stepAuraState(
	state: AuraState,
	target: AuraPalette,
	dtSeconds: number
): AuraState {
	const dt = clamp(dtSeconds, 0, MAX_DT_SECONDS);
	const phase = state.phase + dt * DRIFT_RAD_PER_SEC;
	const kColor = dampFactor(COLOR_DAMP_RATE, dt);
	const kPos = dampFactor(POSITION_DAMP_RATE, dt);
	const targets = targetLobePositions(phase, state.pointer, state.pointerActive);

	return {
		a: lerpRgb(state.a, target.a, kColor),
		b: lerpRgb(state.b, target.b, kColor),
		posA: {
			x: lerp(state.posA.x, targets.a.x, kPos),
			y: lerp(state.posA.y, targets.a.y, kPos)
		},
		posB: {
			x: lerp(state.posB.x, targets.b.x, kPos),
			y: lerp(state.posB.y, targets.b.y, kPos)
		},
		pointer: state.pointer,
		pointerActive: state.pointerActive,
		phase
	};
}

/** True when both lobe colours have converged within `epsilon` (channel units) of `target`. */
export function isAuraColorSettled(
	state: AuraState,
	target: AuraPalette,
	epsilon = 0.5
): boolean {
	return (
		Math.abs(state.a.r - target.a.r) <= epsilon &&
		Math.abs(state.a.g - target.a.g) <= epsilon &&
		Math.abs(state.a.b - target.a.b) <= epsilon &&
		Math.abs(state.b.r - target.b.r) <= epsilon &&
		Math.abs(state.b.g - target.b.g) <= epsilon &&
		Math.abs(state.b.b - target.b.b) <= epsilon
	);
}

/** Convert an `AuraState` and peak `--aura-alpha` into two render-ready radial lobes. */
export function auraLobes(state: AuraState, peakAlpha: number): [AuraLobe, AuraLobe] {
	const alpha = clampAuraAlpha(peakAlpha);
	return [
		{
			x: clampUnit(state.posA.x),
			y: clampUnit(state.posA.y),
			radius: LOBE_RADIUS_A,
			color: state.a,
			alpha
		},
		{
			x: clampUnit(state.posB.x),
			y: clampUnit(state.posB.y),
			radius: LOBE_RADIUS_B,
			color: state.b,
			alpha: alpha * LOBE_B_ALPHA_SCALE
		}
	];
}

/**
 * Fallback palettes mirroring `src/styles/tokens.css` for dark and light themes,
 * used only when `getComputedStyle` cannot resolve a token (e.g. headless SSR/tests).
 */
export const FALLBACK_PALETTES: Record<'dark' | 'light', AuraPaletteMap> = {
	dark: {
		bull: { a: { r: 57, g: 206, b: 142 }, b: { r: 56, g: 189, b: 248 } },
		neutral: { a: { r: 56, g: 189, b: 248 }, b: { r: 100, g: 116, b: 139 } },
		bear: { a: { r: 245, g: 94, b: 108 }, b: { r: 217, g: 155, b: 82 } }
	},
	light: {
		bull: { a: { r: 16, g: 185, b: 129 }, b: { r: 14, g: 165, b: 233 } },
		neutral: { a: { r: 14, g: 165, b: 233 }, b: { r: 100, g: 116, b: 139 } },
		bear: { a: { r: 239, g: 68, b: 68 }, b: { r: 245, g: 158, b: 11 } }
	}
};
