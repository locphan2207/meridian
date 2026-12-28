<script lang="ts">
	import { untrack } from 'svelte';
	import {
		FALLBACK_PALETTES,
		auraLobes,
		auraMidStopScale,
		clampAuraAlpha,
		clampPointer,
		createAuraState,
		parseRgbChannels,
		staticAuraState,
		stepAuraState,
		type AuraMood,
		type AuraPaletteMap,
		type AuraState,
		type Rgb
	} from '$lib/domain/signalAura';
	import { theme } from '$lib/state/theme.svelte';

	/*
	 * Reactive Signal-Mood ambient aura canvas (#502).
	 *
	 * Draws two soft radial glow lobes on a lightweight 2D `<canvas>` behind a
	 * hero surface (`SignalInspector` `.summary`, `TheRead`, `BrandPanel`, and
	 * `/plus`). Colours and peak alpha are read from `--aura-*` CSS tokens so
	 * switching between Obsidian Night and Daylight Broadsheet updates the wash
	 * immediately with zero hard-coded component hexes.
	 *
	 * Performance & motion hygiene:
	 * - Pauses `requestAnimationFrame` automatically when scrolled out of view
	 *   (`IntersectionObserver`) or when `document.hidden` (`visibilitychange`).
	 * - Under `prefers-reduced-motion: reduce`, renders a single calm static
	 *   frame on mount, mood change, theme change, and resize with zero RAF loop.
	 * - Tears down every observer, listener, and frame callback on unmount.
	 */

	interface Props {
		mood?: AuraMood;
	}

	let { mood = 'neutral' }: Props = $props();

	let clipEl = $state<HTMLDivElement>();
	let canvas = $state<HTMLCanvasElement>();

	/** Reusable 1×1 canvas for evaluating any CSS colour (including `oklch()`). */
	let samplerCtx: CanvasRenderingContext2D | null = null;

	function resolveCssRgb(raw: string, fallback: Rgb): Rgb {
		const css = raw.trim();
		if (!css) return fallback;
		const parsed = parseRgbChannels(css);
		if (parsed) return parsed;
		if (typeof document === 'undefined') return fallback;
		if (!samplerCtx) {
			const c = document.createElement('canvas');
			c.width = 1;
			c.height = 1;
			samplerCtx = c.getContext('2d', { willReadFrequently: true });
		}
		if (!samplerCtx) return fallback;
		samplerCtx.clearRect(0, 0, 1, 1);
		samplerCtx.fillStyle = 'rgb(0 0 0 / 0)';
		samplerCtx.fillStyle = css;
		samplerCtx.fillRect(0, 0, 1, 1);
		const [r, g, b, a] = samplerCtx.getImageData(0, 0, 1, 1).data;
		return a > 0 ? { r, g, b } : fallback;
	}

	function readTokens(el: HTMLElement): {
		mode: 'dark' | 'light';
		palettes: AuraPaletteMap;
		alpha: number;
	} {
		const mode: 'dark' | 'light' =
			typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
				? 'light'
				: 'dark';
		const fb = mode === 'light' ? FALLBACK_PALETTES.light : FALLBACK_PALETTES.dark;
		const style = getComputedStyle(el);
		const get = (name: string) => style.getPropertyValue(name);
		const parsedAlpha = parseFloat(get('--aura-alpha'));
		return {
			mode,
			alpha: clampAuraAlpha(Number.isFinite(parsedAlpha) ? parsedAlpha : undefined),
			palettes: {
				bull: {
					a: resolveCssRgb(get('--aura-bull-a'), fb.bull.a),
					b: resolveCssRgb(get('--aura-bull-b'), fb.bull.b)
				},
				neutral: {
					a: resolveCssRgb(get('--aura-neutral-a'), fb.neutral.a),
					b: resolveCssRgb(get('--aura-neutral-b'), fb.neutral.b)
				},
				bear: {
					a: resolveCssRgb(get('--aura-bear-a'), fb.bear.a),
					b: resolveCssRgb(get('--aura-bear-b'), fb.bear.b)
				}
			}
		};
	}

	/** Backing resolution ceiling: radial glows are low-frequency and upscale smoothly. */
	const MAX_CANVAS_SIDE = 640;

	/*
	 * Non-reactive runtime handles owned exclusively by the canvas lifecycle
	 * effect below (and updated by the lightweight mood/theme sync effects
	 * without tearing down observers).
	 */
	let controller:
		| {
				setMood(next: AuraMood): void;
				refreshTheme(): void;
		  }
		| undefined;

	// Lifecycle effect: canvas sizing, observers, pointer tracking, and RAF loop.
	$effect(() => {
		const el = clipEl;
		const cv = canvas;
		if (!el || !cv) return;
		const ctx = cv.getContext('2d');
		if (!ctx) return;

		let currentMood: AuraMood = untrack(() => mood);
		let { mode, palettes, alpha: peakAlpha } = readTokens(el);
		let state: AuraState = createAuraState(palettes[currentMood]);

		const motionQuery =
			typeof window !== 'undefined' && typeof window.matchMedia === 'function'
				? window.matchMedia('(prefers-reduced-motion: reduce)')
				: null;
		let reducedMotion = motionQuery?.matches ?? false;
		let inView = true;
		let docHidden = typeof document !== 'undefined' ? document.hidden : false;
		let width = 0;
		let height = 0;
		let rafId = 0;
		let lastTs = 0;
		let disposed = false;

		function draw() {
			if (!ctx || width <= 0 || height <= 0) return;
			const cw = cv!.width;
			const ch = cv!.height;
			if (cw <= 0 || ch <= 0) return;
			ctx.clearRect(0, 0, cw, ch);

			const lobes = auraLobes(state, peakAlpha);
			const baseRadius = Math.max(cw, ch);
			const midStop = auraMidStopScale(mode);

			for (const lobe of lobes) {
				const cx = lobe.x * cw;
				const cy = lobe.y * ch;
				const radius = Math.max(1, lobe.radius * baseRadius);
				const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
				const r = Math.round(lobe.color.r);
				const g = Math.round(lobe.color.g);
				const b = Math.round(lobe.color.b);
				grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${lobe.alpha.toFixed(4)})`);
				grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(lobe.alpha * midStop).toFixed(4)})`);
				grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
				ctx.fillStyle = grad;
				ctx.fillRect(0, 0, cw, ch);
			}
		}

		function stopLoop() {
			if (rafId) {
				cancelAnimationFrame(rafId);
				rafId = 0;
			}
			lastTs = 0;
		}

		function tick(ts: number) {
			rafId = 0;
			if (disposed || reducedMotion || !inView || docHidden || width <= 0 || height <= 0) {
				lastTs = 0;
				return;
			}
			const dt = lastTs > 0 ? (ts - lastTs) / 1000 : 1 / 60;
			lastTs = ts;
			state = stepAuraState(state, palettes[currentMood], dt);
			draw();
			rafId = requestAnimationFrame(tick);
		}

		function syncLoop() {
			if (disposed) return;
			if (reducedMotion) {
				stopLoop();
				state = staticAuraState(palettes[currentMood]);
				draw();
				return;
			}
			if (inView && !docHidden && width > 0 && height > 0) {
				if (!rafId) {
					lastTs = 0;
					rafId = requestAnimationFrame(tick);
				}
			} else {
				stopLoop();
			}
		}

		function resize(nextW: number, nextH: number) {
			width = Math.max(0, nextW);
			height = Math.max(0, nextH);
			if (width <= 0 || height <= 0) {
				stopLoop();
				return;
			}
			const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
			const maxSide = Math.max(width * dpr, height * dpr, 1);
			const scale = maxSide > MAX_CANVAS_SIDE ? (dpr * MAX_CANVAS_SIDE) / maxSide : dpr;
			const backingW = Math.max(1, Math.round(width * scale));
			const backingH = Math.max(1, Math.round(height * scale));
			if (cv!.width !== backingW || cv!.height !== backingH) {
				cv!.width = backingW;
				cv!.height = backingH;
			}
			if (reducedMotion) {
				state = staticAuraState(palettes[currentMood]);
				draw();
			} else {
				draw();
				syncLoop();
			}
		}

		function refreshTheme() {
			const next = readTokens(el!);
			mode = next.mode;
			palettes = next.palettes;
			peakAlpha = next.alpha;
			if (reducedMotion) {
				state = staticAuraState(palettes[currentMood]);
				draw();
			} else {
				// Snap colour on theme polarity flip so dark/light switches never flash stale hues.
				state = {
					...state,
					a: { ...palettes[currentMood].a },
					b: { ...palettes[currentMood].b }
				};
				draw();
				syncLoop();
			}
		}

		function setMood(next: AuraMood) {
			if (next === currentMood) return;
			currentMood = next;
			if (reducedMotion) {
				state = staticAuraState(palettes[currentMood]);
				draw();
			} else {
				syncLoop();
			}
		}

		controller = { setMood, refreshTheme };

		// Initial measurement & synchronous first paint so pixels exist immediately.
		const rect = el.getBoundingClientRect();
		resize(rect.width, rect.height);

		// Observe container resize.
		const resizeObserver =
			typeof ResizeObserver !== 'undefined'
				? new ResizeObserver((entries) => {
						const entry = entries[0];
						if (!entry) return;
						const box = entry.contentRect;
						resize(box.width, box.height);
					})
				: null;
		resizeObserver?.observe(el);

		// Pause RAF when scrolled off-screen.
		const intersectionObserver =
			typeof IntersectionObserver !== 'undefined'
				? new IntersectionObserver(
						(entries) => {
							const entry = entries[entries.length - 1];
							if (!entry) return;
							inView = entry.isIntersecting;
							syncLoop();
						},
						{ threshold: 0 }
					)
				: null;
		intersectionObserver?.observe(el);

		// Pause RAF when the tab is hidden.
		const onVisibility = () => {
			docHidden = document.hidden;
			syncLoop();
		};
		document.addEventListener('visibilitychange', onVisibility);

		// React to OS/browser reduced-motion changes live.
		const onMotionChange = (e: MediaQueryListEvent) => {
			reducedMotion = e.matches;
			syncLoop();
		};
		motionQuery?.addEventListener('change', onMotionChange);

		// Also observe direct `data-theme` attribute changes on `<html>`.
		const themeObserver =
			typeof MutationObserver !== 'undefined'
				? new MutationObserver(() => refreshTheme())
				: null;
		themeObserver?.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-theme']
		});

		// Gentle pointer drift on the host hero container without intercepting events.
		const host = el.parentElement;
		const onPointerMove = (e: PointerEvent) => {
			if (reducedMotion || e.pointerType === 'touch') return;
			const box = el.getBoundingClientRect();
			if (box.width <= 0 || box.height <= 0) return;
			const pt = clampPointer((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
			state = { ...state, pointer: pt, pointerActive: true };
		};
		const onPointerLeave = () => {
			if (!state.pointerActive) return;
			state = { ...state, pointerActive: false };
		};
		host?.addEventListener('pointermove', onPointerMove, { passive: true });
		host?.addEventListener('pointerleave', onPointerLeave, { passive: true });

		return () => {
			disposed = true;
			controller = undefined;
			stopLoop();
			resizeObserver?.disconnect();
			intersectionObserver?.disconnect();
			themeObserver?.disconnect();
			document.removeEventListener('visibilitychange', onVisibility);
			motionQuery?.removeEventListener('change', onMotionChange);
			host?.removeEventListener('pointermove', onPointerMove);
			host?.removeEventListener('pointerleave', onPointerLeave);
		};
	});

	// Sync mood changes into the running controller without recreating observers.
	$effect(() => {
		controller?.setMood(mood);
	});

	// Sync reactive theme store switches (`Obsidian Night` <-> `Daylight Broadsheet`).
	$effect(() => {
		void theme.mode;
		controller?.refreshTheme();
	});
</script>

<div class="signal-aura-clip" bind:this={clipEl} aria-hidden="true">
	<canvas class="signal-aura" data-mood={mood} bind:this={canvas} aria-hidden="true"></canvas>
</div>

<style>
	.signal-aura-clip {
		position: absolute;
		inset: 0;
		z-index: 0;
		overflow: hidden;
		border-radius: inherit;
		pointer-events: none;
	}

	.signal-aura {
		display: block;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
</style>
