import adapter from '@sveltejs/adapter-static';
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

			// Meridian is a pure client-side SPA: everything is behind auth, the data is
			// simulated, and there is no SEO surface. `fallback` makes every route resolve
			// to the same shell so client-side routing owns navigation.
			adapter: adapter({ fallback: 'index.html' })
		})
	]
});
