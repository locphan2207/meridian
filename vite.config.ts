import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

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

			// Meridian needs a server now, and it is the data that decided so.
			// Every upstream the terminal reads — Cboe, Nasdaq, CNN — answers
			// without an API key but *without CORS headers too*, so a browser
			// cannot call any of them directly. `src/routes/api/` is that server:
			// it fetches upstream, normalises, and caches, which is also the only
			// place a shared cache can live. The app itself is still rendered
			// entirely on the client (`ssr = false`) — this adds an API, not SSR.
			adapter: adapter()
		})
	]
});
