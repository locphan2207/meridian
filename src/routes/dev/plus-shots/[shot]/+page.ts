import { dev } from '$app/environment';
import { error } from '@sveltejs/kit';

/**
 * The capture page for the Plus screenshots (owner, 11 December 2026): one
 * feature drawn whole from `data/samples.ts`, for `scripts/plus-shots.mjs` to
 * photograph into `static/plus/`. It exists only under `vite dev` — a
 * production build answers 404 — and nothing links to it.
 */
const SHOTS = ['earnings', 'ownership', 'holders', 'notes', 'macro', 'politicians', 'member'] as const;
export type CaptureShot = (typeof SHOTS)[number];

export function load({ params }) {
	if (!dev) error(404, 'Not found');
	const shot = SHOTS.find((s) => s === params.shot);
	if (!shot) error(404, 'No such shot');
	return { shot };
}
