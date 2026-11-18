import { embeddedFaces } from './fonts';

/**
 * A card to a PNG: the one path every share card takes (#268).
 *
 * A card is one `<svg>` with a `0 0 1600 900` viewBox, drawn by a Svelte
 * component in the app's tokens — its fills and strokes are classes and
 * `var(--…)`s, its text is SVG text in the app's faces. The panel shows that
 * very element, scaled, as the preview; this copies it out:
 *
 * 1. **Clone it with its styles resolved.** An SVG drawn as an image is a
 *    document of its own: no stylesheet reaches it and no custom property is
 *    defined in it. So every element's computed paint and type — the token's
 *    value as the page resolved it, `oklch()` and `color-mix()` included — is
 *    written onto the clone as an inline style, and the class goes. The theme
 *    is read at the moment of copying, never written down here.
 * 2. **Embed what it would load.** The faces (`fonts.ts`) as `@font-face`
 *    rules with `data:` URIs, and every `<image>` (a logo) as a `data:` URI
 *    fetched from its own address; an image that will not load is left out,
 *    as the card's own plate is when its logo breaks.
 * 3. **Draw it at 1600 × 900** into a `<canvas>` and take the PNG.
 *
 * SVG text rather than HTML in a `<foreignObject>`, because Safari taints a
 * canvas that has drawn a `foreignObject`, and a tainted canvas has no PNG to
 * give. No dependency and no server: the browser that shows the card is the
 * one that draws it.
 */

export const CARD_WIDTH = 1600;
export const CARD_HEIGHT = 900;

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/** What a card's elements may be painted and set with — everything else is geometry, already in attributes. */
const PROPS = [
	'color',
	'fill',
	'fill-opacity',
	'fill-rule',
	'stroke',
	'stroke-width',
	'stroke-dasharray',
	'stroke-opacity',
	'stroke-linejoin',
	'stroke-linecap',
	'opacity',
	'stop-color',
	'stop-opacity',
	'font-family',
	'font-size',
	'font-weight',
	'font-style',
	'font-variant-numeric',
	'letter-spacing',
	'text-anchor',
	'dominant-baseline',
	'visibility'
];

/** The live element's computed paint and type, onto its clone, recursively. */
function resolve(live: Element, copy: Element) {
	const cs = getComputedStyle(live);
	copy.setAttribute('style', PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'));
	copy.removeAttribute('class');
	const a = live.children;
	const b = copy.children;
	for (let i = 0; i < a.length; i++) resolve(a[i], b[i]);
}

async function asDataUri(url: string): Promise<string> {
	const res = await fetch(url);
	if (!res.ok) throw new Error(String(res.status));
	const blob = await res.blob();
	return new Promise((ok, fail) => {
		const reader = new FileReader();
		reader.onload = () => ok(String(reader.result));
		reader.onerror = () => fail(reader.error);
		reader.readAsDataURL(blob);
	});
}

async function embedImages(svg: SVGSVGElement) {
	await Promise.all(
		[...svg.querySelectorAll('image')].map(async (img) => {
			const href = img.getAttribute('href') ?? img.getAttributeNS(XLINK_NS, 'href');
			if (!href || href.startsWith('data:')) return;
			try {
				img.setAttribute('href', await asDataUri(new URL(href, location.href).href));
			} catch {
				// The plate goes with it: a card draws no frame around a missing logo.
				img.closest('[data-image-frame]')?.remove();
				img.remove();
			}
		})
	);
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * The card as a 1600 × 900 PNG. Rejects if the faces cannot be fetched or
 * the browser will not draw the image — never with a picture in the wrong
 * face.
 */
export async function cardPng(card: SVGSVGElement): Promise<Blob> {
	const copy = card.cloneNode(true) as SVGSVGElement;
	resolve(card, copy);
	copy.setAttribute('xmlns', SVG_NS);
	copy.setAttribute('width', String(CARD_WIDTH));
	copy.setAttribute('height', String(CARD_HEIGHT));
	copy.removeAttribute('role');

	const [faces] = await Promise.all([embeddedFaces(), embedImages(copy)]);
	const style = document.createElementNS(SVG_NS, 'style');
	style.textContent = faces;
	copy.insertBefore(style, copy.firstChild);

	const xml = new XMLSerializer().serializeToString(copy);
	const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
	try {
		const img = new Image();
		img.src = url;
		await img.decode();
		const canvas = document.createElement('canvas');
		canvas.width = CARD_WIDTH;
		canvas.height = CARD_HEIGHT;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('No canvas to draw the card in');
		ctx.drawImage(img, 0, 0, CARD_WIDTH, CARD_HEIGHT);
		// WebKit can paint an SVG image before its embedded faces are ready on
		// the first draw; the second, a frame later, is in them.
		await frame();
		ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
		ctx.drawImage(img, 0, 0, CARD_WIDTH, CARD_HEIGHT);
		return await new Promise<Blob>((ok, fail) =>
			canvas.toBlob((blob) => (blob ? ok(blob) : fail(new Error('The card did not encode'))), 'image/png')
		);
	} finally {
		URL.revokeObjectURL(url);
	}
}
