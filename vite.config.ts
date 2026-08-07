import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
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
