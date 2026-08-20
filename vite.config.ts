import nodeAdapter from '@sveltejs/adapter-node';
import staticAdapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import type { Adapter } from '@sveltejs/kit';

// GitHub Codespaces serves the dev server through a forwarded port, so the
// browser reaches it at `https://<name>-5173.app.github.dev` on port 443 rather
// than at localhost:5173. Two of Vite's defaults are wrong under that:
//
//   allowedHosts   Vite rejects a Host header it does not recognise, which is
//                  its DNS-rebinding defence and worth keeping. The forwarded
//                  hostname has to be named for the page to load at all.
//   hmr.clientPort The HMR socket is advertised on `server.port`, but nothing
//                  is listening on 5173 from the browser's side of the tunnel.
//                  443 is where the forward actually terminates.
//
// Both are scoped to `CODESPACES`, which Codespaces sets in every terminal in
// the container, so a local `npm run dev` keeps Vite's defaults exactly as they
// were. See `.devcontainer/README.md`.
const codespace = !!process.env.CODESPACES;

/**
 * Two build targets, and the second one is only half a deployment.
 *
 * The default is `adapter-node`: one origin serving both the pages and
 * `src/routes/api/`, which is what `deploy/` puts on Cloud Run and what
 * everything else in this repository assumes.
 *
 * `BUILD_TARGET=pages` produces the *client half alone* — a static SPA for
 * GitHub Pages, which runs no server code at all. That is not a smaller version
 * of the same deployment. Every figure in this app comes through
 * `src/routes/api/`, because no upstream it reads sends CORS headers, so a
 * Pages build with nothing behind it is a terminal where all seven panels
 * report a failure. The API has to be running somewhere else, and
 * `VITE_API_ORIGIN` is where — see `deploy/pages/README.md`.
 */
const pages = process.env.BUILD_TARGET === 'pages';

/**
 * Where the client will send `/api/*`, baked into the bundle.
 *
 * Required for a Pages build and refused when empty, rather than defaulted to
 * the current origin. An empty value is *valid* — it is what the single-origin
 * Node build uses — and on Pages it would mean fetching `/api/overview` from
 * `github.io`, which answers with GitHub's 404 page. The app would load, look
 * right for a moment, and then fail every panel with a parse error. This
 * repository rejects rather than defaults; a build that cannot work is the
 * cheapest place to say so.
 */
function requireApiOrigin(): void {
	const raw = process.env.VITE_API_ORIGIN?.trim();

	if (!raw) {
		throw new Error(
			'BUILD_TARGET=pages needs VITE_API_ORIGIN — the origin of a running Meridian API, ' +
				'e.g. https://meridian-web-abc123-uc.a.run.app. GitHub Pages serves files and ' +
				'nothing else, so the API must already be deployed somewhere. ' +
				'See deploy/pages/README.md'
		);
	}

	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new Error(`VITE_API_ORIGIN must be an absolute URL — got ${raw}`);
	}

	// An origin, not a base URL: the paths in `data/api.ts` are absolute and are
	// concatenated onto this, so a trailing path segment would produce
	// `https://host/api/api/overview` and 404 every route at once.
	if (url.pathname !== '/' || url.search || url.hash) {
		throw new Error(
			`VITE_API_ORIGIN must be a bare origin with no path — got ${raw}, meaning ${url.origin}`
		);
	}

	// The session cookie is `__Host-`, `Secure` and — cross-site — `SameSite=None`.
	// A browser refuses all three over plain http, so sign-in would appear to
	// succeed and then not stick. Localhost is a secure context and is allowed,
	// which is what makes a Pages build testable against `npm run dev`.
	if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
		throw new Error(
			`VITE_API_ORIGIN must be https (or localhost) — got ${raw}. The session cookie is ` +
				'Secure and SameSite=None, and a browser will not store it over plain http.'
		);
	}
}

if (pages) requireApiOrigin();

/**
 * The sub-path the site is served from, `''` for a domain root.
 *
 * A GitHub project site lives at `https://<user>.github.io/<repo>/`, so every
 * link and asset URL has to carry `/<repo>` in front of it. SvelteKit bakes
 * this in at build time — it cannot be discovered at runtime — which is why the
 * workflow computes it from the repository name and passes it here. A user site
 * (`<user>.github.io`) or a custom domain is served from the root and wants the
 * empty default.
 */
function basePath(): '' | `/${string}` {
	const raw = (process.env.BASE_PATH ?? '').trim().replace(/\/+$/, '');
	if (!raw) return '';
	if (!raw.startsWith('/')) {
		throw new Error(`BASE_PATH must start with a slash and not end with one — got ${raw}`);
	}
	return raw as `/${string}`;
}

/**
 * `adapter-static`, plus the one file GitHub Pages needs and it does not write.
 *
 * The adapter emits `404.html` as the SPA fallback because that is the only
 * filename GitHub Pages serves for a path it cannot find — which is how
 * `/terminal/AAPL` reaches the client router at all. But a request for the site
 * *root* is a path Pages can find, or rather one it looks for `index.html` at,
 * and nothing prerenders here (`ssr = false`, `prerender = false`), so the
 * adapter writes none. Without this copy the entry URL everybody actually
 * shares is the one URL that 404s.
 *
 * Deep links still answer with a 404 status while rendering the right page.
 * That is Pages' behaviour, not something a build can fix, and it is the reason
 * the single-origin Node deployment remains the better one.
 */
function pagesAdapter(): Adapter {
	const out = 'build';
	const inner = staticAdapter({
		pages: out,
		assets: out,
		fallback: '404.html',
		precompress: false
	});

	return {
		...inner,
		name: 'meridian-github-pages',
		async adapt(builder) {
			await inner.adapt(builder);
			builder.copy(`${out}/404.html`, `${out}/index.html`);
			builder.log.minor('Copied 404.html to index.html for the site root');
		}
	};
}

export default defineConfig({
	server: codespace
		? { host: true, allowedHosts: ['.app.github.dev'], hmr: { clientPort: 443 } }
		: {},

	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			paths: { base: basePath() },

			// Meridian needs a server now, and it is the data that decided so.
			// Every upstream the terminal reads — Cboe, Nasdaq, CNN — answers
			// without an API key but *without CORS headers too*, so a browser
			// cannot call any of them directly. `src/routes/api/` is that server:
			// it fetches upstream, normalises, and caches, which is also the only
			// place a shared cache can live. The app itself is still rendered
			// entirely on the client (`ssr = false`) — this adds an API, not SSR.
			//
			// The Pages target drops that server rather than replacing it, which
			// is why it demands an origin that still has one.
			adapter: pages ? pagesAdapter() : nodeAdapter()
		})
	]
});
