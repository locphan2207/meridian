import { dev } from "$app/environment";
import { error } from "@sveltejs/kit";

/**
 * A fixture page for the Plus lock UI (#359): the PLUS chip and dot, the
 * locked tile, and the lock card in each of its three button states, at a
 * drawer's width and a whole view's. For screenshots beside the canvas and
 * `check:ui`'s phone and contrast cases. It exists only under `vite dev` — a
 * production build answers 404 — and nothing links to it.
 */
export function load() {
  if (!dev) error(404, "Not found");
}
