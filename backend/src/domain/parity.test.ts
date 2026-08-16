/**
 * The drift guard.
 *
 * `api.ts` restates shapes the app also declares — the bar ranges, the drawer
 * tabs, the ticker pattern, the eight starting symbols — because the two halves
 * are separate builds and a shared import would tie them together. That trade
 * is only worth making if something notices when the copies diverge, and this
 * is that something: it reads the app's source and compares.
 *
 * A mismatch here is not a style complaint. A `chartRange` this service accepts
 * and the terminal cannot render is a preference that breaks a screen three
 * navigations away from the request that stored it.
 *
 * The suite skips itself when the app's sources are not on disk, so the backend
 * still tests clean when deployed or vendored on its own.
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { DRAWER_TABS, RANGES, VIEWS } from './settings.ts';
import { DEFAULT_WATCHLIST, SYMBOL } from './symbols.ts';

/** `backend/src/domain/` -> the repository root. */
const APP = (path: string) => fileURLToPath(new URL(`../../../src/${path}`, import.meta.url));

function source(path: string): string | undefined {
	try {
		return readFileSync(APP(path), 'utf8');
	} catch {
		return undefined;
	}
}

/** Pulls `['a', 'b']` out of `export const NAME = ['a', 'b'] as const;`. */
function arrayLiteral(text: string, name: string): string[] | undefined {
	const match = new RegExp(`${name}\\s*(?::[^=]+)?=\\s*\\[([^\\]]*)\\]`).exec(text);
	if (!match?.[1]) return undefined;
	return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
}

describe('parity with the app', () => {
	it('accepts exactly the bar ranges the chart offers', (t) => {
		const text = source('lib/data/api.ts');
		if (!text) return t.skip('app sources not present');

		assert.deepEqual(arrayLiteral(text, 'BAR_RANGES'), [...RANGES]);
	});

	it('accepts exactly the drawer tabs the terminal has', (t) => {
		const text = source('lib/state/terminal.svelte.ts');
		if (!text) return t.skip('app sources not present');

		assert.deepEqual(arrayLiteral(text, 'TABS'), [...DRAWER_TABS]);
	});

	it('starts a new account on the same eight names the rail defaults to', (t) => {
		const text = source('lib/state/watchlist.svelte.ts');
		if (!text) return t.skip('app sources not present');

		// Its own literal rather than `arrayLiteral`: the rail declares the list
		// as `symbols = $state<string[]>([...])`, and the `string[]` in the type
		// argument is a bracket pair the generic matcher would find first.
		const match = /symbols\s*=\s*\$state<string\[\]>\(\[([^\]]*)\]/.exec(text);
		assert.ok(match?.[1], 'the rail still declares its default list inline');
		const listed = [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);

		assert.deepEqual(listed, DEFAULT_WATCHLIST);
	});

	it('validates a ticker the same way the rail does', (t) => {
		const text = source('lib/state/watchlist.svelte.ts');
		if (!text) return t.skip('app sources not present');

		const match = /\/(\^\[A-Z\].*?\$)\//.exec(text);
		assert.ok(match?.[1], 'the rail still validates with a regex literal');
		// `[.\-]` and `[.-]` are the same class written two ways; the app's own
		// two copies already differ on it, so the comparison ignores escaping.
		const strip = (pattern: string) => pattern.replaceAll('\\', '');
		assert.equal(strip(match[1] as string), strip(SYMBOL.source));
	});

	it('offers a default view for every workspace route, and no others', (t) => {
		if (!existsSync(APP('routes/(app)'))) return t.skip('app sources not present');

		// The workspaces are directories rather than a constant, so this is the
		// one parity check that reads the filesystem: every folder under the
		// `(app)` group with a page in it is a view someone can be dropped into.
		const workspaces = readdirSync(APP('routes/(app)'), { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name)
			.sort();

		assert.deepEqual(workspaces, [...VIEWS].sort());
	});
});
