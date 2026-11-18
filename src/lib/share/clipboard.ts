/**
 * The two writes a share panel makes: an image, and a link.
 *
 * The image is `ClipboardItem` with `image/png`, the one image type every
 * engine with the async clipboard accepts — Chrome and Edge, Safari 13.1 on,
 * Firefox 127 on. Its value is handed over as a *promise* of the PNG, built
 * after the click: Safari requires the clipboard write to start inside the
 * click itself, and drawing the card takes longer than a click lasts.
 *
 * Nothing falls back. A browser without image writes, or one that refuses
 * this one, gets the button's own words for it (owner, 18 November 2026) —
 * never a download, which would be a third action.
 */

/** Whether this browser can put a PNG on the clipboard at all. */
export function canCopyImages(): boolean {
	if (typeof ClipboardItem === 'undefined' || typeof navigator === 'undefined' || !navigator.clipboard?.write) {
		return false;
	}
	const supports = (ClipboardItem as unknown as { supports?: (type: string) => boolean }).supports;
	return typeof supports === 'function' ? supports.call(ClipboardItem, 'image/png') : true;
}

export type CopyOutcome = 'copied' | 'refused' | 'failed';

/**
 * Write the PNG `png` will resolve to. `refused` is the browser's no (no
 * support, no permission, no user gesture); `failed` is ours — the card could
 * not be drawn — so the two can say different things.
 */
export async function copyImage(png: Promise<Blob>): Promise<CopyOutcome> {
	if (!canCopyImages()) return 'refused';
	let drawn = true;
	const blob = png.catch((e) => {
		drawn = false;
		throw e;
	});
	try {
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
		return 'copied';
	} catch {
		return drawn ? 'refused' : 'failed';
	}
}

/** Write a link as text. */
export async function copyText(text: string): Promise<CopyOutcome> {
	try {
		await navigator.clipboard.writeText(text);
		return 'copied';
	} catch {
		return 'refused';
	}
}
