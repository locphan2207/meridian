import { dev } from "$app/environment";
import { error } from "@sveltejs/kit";

/**
 * A fixture page for the shared note components (#315): each drawn in every
 * state, for screenshots and `check:ui`'s phone case. It exists only under
 * `vite dev` — a production build answers 404 — and nothing links to it.
 */
export function load() {
  if (!dev) error(404, "Not found");
}
