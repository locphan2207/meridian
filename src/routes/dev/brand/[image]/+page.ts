import { dev } from '$app/environment';
import { error } from '@sveltejs/kit';

/**
 * The capture page for the brand images (#424): the link card (`og`) and the
 * home-screen tile (`icon`), drawn from the app's own fonts and tokens for
 * `scripts/brand-images.mjs` to photograph into `static/`. It exists only
 * under `vite dev` — a production build answers 404 — and nothing links to it.
 */
const IMAGES = ['og', 'icon'] as const;

export function load({ params }) {
	if (!dev) error(404, 'Not found');
	const image = IMAGES.find((i) => i === params.image);
	if (!image) error(404, 'No such image');
	return { image };
}
