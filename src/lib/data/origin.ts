/**
 * Which origin `/api/*` is on, and what that costs when it is not this one.
 *
 * Meridian's default deployment serves the pages and `src/routes/api/` from a
 * single origin, so every call site here can write `/api/overview` and be done.
 * `VITE_API_ORIGIN` is for the one deployment that cannot: GitHub Pages, which
 * serves files and runs nothing, so the API has to be a second origin — see
 * `deploy/pages/README.md`.
 *
 * It is baked into the bundle at build time, like `VITE_FINNHUB_KEY` and for
 * the same reason: `import.meta.env` is substituted by Vite, not read at
 * runtime. A deployment that changes its API origin is a rebuild.
 *
 * ## Why the paths in `api.ts` stay relative
 *
 * `API` is the wire contract's path table and it describes *routes*, not URLs.
 * Prefixing there would put a deployment detail into the one file both halves
 * of the app read. So the prefix is applied at the two places a request is
 * actually made — `meridian.ts`'s `get` and `account.ts`'s `call` — and
 * everything upstream of them keeps talking in paths.
 *
 * ## `credentials: 'include'`, only when it is needed
 *
 * A same-origin `fetch` sends cookies under the default policy, which is why
 * `account.ts` never had to ask for them. A cross-origin one does not, at all,
 * unless the request opts in *and* the server answers with
 * `Access-Control-Allow-Credentials` — so sign-in on a split deployment fails
 * silently without this: the cookie is set on the API origin and then never
 * sent back to it.
 *
 * It stays off in the single-origin case rather than being switched on
 * everywhere. `include` on a same-origin request is harmless but it is also a
 * claim the default already makes, and leaving the default alone keeps the
 * Cloud Run deployment's behaviour exactly what it was.
 */

/**
 * The configured origin with any trailing slash removed, or `''` for
 * same-origin — which is the normal case and the one everything else assumes.
 */
const configured: string = (import.meta.env.VITE_API_ORIGIN ?? '').trim().replace(/\/+$/, '');

/**
 * Whether the API is somewhere other than the page.
 *
 * Read by the two fetch helpers to decide about credentials. Nothing else
 * should need it — a call site that branches on this is a call site that knows
 * about deployment topology, which is what this module exists to absorb.
 */
export const crossOrigin: boolean = configured.length > 0;

/** An `API.*()` path, addressed at whichever origin serves it. */
export function apiUrl(path: string): string {
	return configured + path;
}

/**
 * A `fetch` init with the cookie policy this deployment needs.
 *
 * Passing the caller's init through rather than returning a fragment to spread,
 * so there is no way to write the two in the wrong order and have `credentials`
 * silently dropped.
 */
export function apiInit(init: RequestInit = {}): RequestInit {
	return crossOrigin ? { ...init, credentials: 'include' } : init;
}
