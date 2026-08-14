import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Tests run against `src/lib/domain/` and nothing else, which is why this is a
 * separate config rather than a `test` block in `vite.config.ts`.
 *
 * The domain layer is plain TypeScript over plain arguments — no runes, no
 * components, no fetch — so it needs neither the SvelteKit plugin nor a DOM.
 * Loading the plugin here would pull in the whole app's build graph to test
 * functions that take numbers and return strings.
 *
 * The one thing the domain modules do need is the `$lib` alias, because they
 * import their *types* from `$lib/data/api`. Those are erased at runtime, but
 * the specifier still has to resolve.
 */
export default defineConfig({
	resolve: {
		alias: {
			$lib: fileURLToPath(new URL('./src/lib', import.meta.url))
		}
	},
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
