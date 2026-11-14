/**
 * WCAG 2 contrast, for the browser check (`scripts/ui-check.mjs` `contrast()`).
 *
 * ## Why this is in the domain layer
 *
 * The check runs in the page, against computed styles, but the arithmetic it
 * does there — how a translucent colour lands on what is behind it, what a
 * group's `opacity` does to text and background alike, what a ratio is and
 * which threshold a size is owed — is the part that can be wrong quietly, and
 * a wrong formula would pass every screen. So it is here, with cases, and the
 * check imports this module from the dev server rather than restating it.
 *
 * ## What it measures
 *
 * A text node's colour is rarely a solid: the ink steps are one colour at an
 * alpha (`--ink-caption` is `rgb(var(--ink) / 0.6)`), and a row's selected
 * wash is the accent at 12% over the panel. So the text's colour as seen is
 * its colour composited over every ancestor's background, from the page down,
 * and the background as seen is the same stack without the text. An ancestor
 * with `opacity` under 1 is a group: everything inside it, its own background
 * included, is drawn and then mixed with what is behind it at that opacity —
 * which dims the text *and* pulls its background back toward the backdrop.
 *
 * Background images (the header's accent gradient) are not read: they are
 * washes of a few percent, and the page's solid surfaces decide the ratio.
 *
 * ## The thresholds
 *
 * AA: 4.5:1 for body text, 3:1 for large text — 24px and up, or 18.66px
 * (14pt) and up at a bold weight (700 or more). WCAG states these in points;
 * these are the CSS-pixel equivalents at 96 pixels to the inch.
 */

/** A colour in sRGB, each channel 0–255, alpha 0–1. */
export interface Rgba {
	r: number;
	g: number;
	b: number;
	a: number;
}

/** One ancestor, from the page down: its background and its group opacity. */
export interface Layer {
	background: Rgba;
	opacity: number;
}

/** `top` drawn over `bottom` with source-over; the result is opaque if `bottom` is. */
export function over(top: Rgba, bottom: Rgba): Rgba {
	const a = top.a + bottom.a * (1 - top.a);
	if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
	const ch = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
	return { r: ch(top.r, bottom.r), g: ch(top.g, bottom.g), b: ch(top.b, bottom.b), a };
}

/** `inner` faded to `opacity` over `backdrop`: what a group's `opacity` does. */
export function fade(inner: Rgba, backdrop: Rgba, opacity: number): Rgba {
	return over({ ...inner, a: inner.a * opacity }, backdrop);
}

/** Relative luminance, WCAG 2's definition (the sRGB transfer, then Rec. 709 weights). */
export function luminance({ r, g, b }: Rgba): number {
	const lin = (c: number) => {
		const s = c / 255;
		return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** The contrast ratio of two opaque colours, 1 to 21, either order. */
export function ratio(a: Rgba, b: Rgba): number {
	const la = luminance(a);
	const lb = luminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Large text in WCAG's sense: 24px, or 18.66px at weight 700 and up. */
export function isLarge(sizePx: number, weight: number): boolean {
	return sizePx >= 24 - 0.01 || (weight >= 700 && sizePx >= 18.66 - 0.01);
}

/** The AA minimum a run of text is owed. */
export function required(sizePx: number, weight: number): number {
	return isLarge(sizePx, weight) ? 3 : 4.5;
}

/**
 * The text and its background as seen, and their ratio.
 *
 * `base` is what is behind the page (the canvas: opaque). `layers` runs from
 * the outermost ancestor to the text's own element, and `text` is the
 * element's `color` — already multiplied by nothing; the element's own
 * opacity is the last layer's.
 */
export function seen(
	base: Rgba,
	layers: Layer[],
	text: Rgba
): { foreground: Rgba; background: Rgba; ratio: number } {
	const solid = { ...base, a: 1 };

	// Two passes over one stack: with the text drawn last, and without it.
	const draw = (i: number, backdrop: Rgba, withText: boolean): Rgba => {
		if (i === layers.length) return withText ? over(text, backdrop) : backdrop;
		const { background, opacity } = layers[i];
		const inner = draw(i + 1, over(background, backdrop), withText);
		return opacity >= 1 ? inner : fade(inner, backdrop, opacity);
	};

	const foreground = draw(0, solid, true);
	const background = draw(0, solid, false);
	return { foreground, background, ratio: ratio(foreground, background) };
}
