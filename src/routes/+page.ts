import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/**
 * `/` is not a view — the terminal is.
 *
 * `resolve` rather than a literal because a GitHub Pages project site is served
 * from `/<repo>/`, and a redirect to a bare `/terminal` would walk out of the
 * app and into GitHub's own 404. On the single-origin build the base path is
 * empty and this resolves to exactly what it always was.
 */
export function load() {
	redirect(307, resolve('/terminal'));
}
