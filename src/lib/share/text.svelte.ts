/**
 * Measuring a card's text before it is set.
 *
 * SVG text does not wrap and has no flex box, so a card places its own words:
 * the sentence's lines (`wrapRuns`), a pill around a figure, a row of keys
 * ending at the right edge. It measures them here, on a canvas, in the same
 * faces the page loaded — and only once they have loaded, which is what
 * `faces.ready` is for: a card's layout reads it, so it is laid out again
 * when the faces land rather than keeping widths measured in a fallback.
 */

class Faces {
	ready = $state(false);
}

export const faces = new Faces();

let started = false;

/** Ask for the three faces a card is set in. Idempotent; settles `faces.ready` either way. */
export function loadFaces(): void {
	if (started || typeof document === 'undefined') return;
	started = true;
	const want = ['400 23px "Newsreader Variable"', '500 13px "Onest Variable"', '400 13px "Geist Mono Variable"'];
	Promise.all(want.map((f) => document.fonts.load(f)))
		.catch(() => undefined)
		.finally(() => (faces.ready = true));
}

let ctx: CanvasRenderingContext2D | null | undefined;

export interface TextFont {
	/** A CSS font family list: the token's value, read from the page. */
	family: string;
	size: number;
	weight?: number;
	italic?: boolean;
	/** In ems, as the card sets it. */
	tracking?: number;
}

/** A string's advance in a font, in px, letter-spacing included. 0 where there is no canvas (tests, SSR). */
export function textWidth(text: string, font: TextFont): number {
	if (!text) return 0;
	ctx ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
	if (!ctx) return 0;
	ctx.font = `${font.italic ? 'italic ' : ''}${font.weight ?? 400} ${font.size}px ${font.family}`;
	const tracking = (font.tracking ?? 0) * font.size * [...text].length;
	return ctx.measureText(text).width + tracking;
}

/** A custom property's value on the document — a family token, for `textWidth`. */
export function token(name: string): string {
	if (typeof document === 'undefined') return '';
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
