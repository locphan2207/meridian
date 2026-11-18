import geistMono from '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url';
import newsreader from '@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2?url';
import onest from '@fontsource-variable/onest/files/onest-latin-wght-normal.woff2?url';

/**
 * The faces a card is set in, for embedding in the image.
 *
 * A card is drawn into a `<canvas>` as an SVG image, and an SVG image can
 * load nothing — not the page's stylesheets, not its fonts — so each face
 * goes into the SVG as a `data:` URI inside its own `@font-face`. The family
 * names are the ones `@fontsource-variable` declares and `--font-display`,
 * `--font-ui` and `--font-num` name first, so the family a text element
 * computes to on screen is the one the image finds.
 *
 * The Latin subsets the page itself loads, and only those: about 113 KB of
 * WOFF2, 150 KB as base64, read once per page and kept. A character outside
 * them (a name in another script) falls back to the reader's system face in
 * the image, as it would on screen before the page loaded the other subset.
 * Newsreader's italic is not embedded because the page does not load it
 * either: the stance's italic is the browser's slant on screen and in the
 * image alike.
 */
const FACES: { family: string; url: string }[] = [
	{ family: 'Newsreader Variable', url: newsreader },
	{ family: 'Onest Variable', url: onest },
	{ family: 'Geist Mono Variable', url: geistMono }
];

let css: Promise<string> | undefined;

async function dataUri(url: string): Promise<string> {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`A card's face did not load (${res.status})`);
	const blob = await res.blob();
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

/** The `@font-face` rules a card's SVG carries, built once. A failure is not kept, so the next copy asks again. */
export function embeddedFaces(): Promise<string> {
	css ??= Promise.all(
		FACES.map(
			async (f) =>
				`@font-face{font-family:'${f.family}';font-style:normal;font-weight:100 900;` +
				`src:url(${await dataUri(f.url)}) format('woff2')}`
		)
	)
		.then((rules) => rules.join(''))
		.catch((e) => {
			css = undefined;
			throw e;
		});
	return css;
}
