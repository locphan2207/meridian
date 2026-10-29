import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { unzipFirst } from './zip';

/**
 * The fixture is the twenty real GKG rows of `domain/fixtures/news`, zipped
 * with Python's `zipfile` and deflate — the container GDELT itself writes.
 */
const zip = readFileSync(new URL('./fixtures/news/20261028114500.gkg.csv.zip', import.meta.url));
const tsv = readFileSync(new URL('../domain/fixtures/news/gkg-2026-10-28.tsv', import.meta.url), 'utf8');

describe('unzipFirst', () => {
	it("inflates a deflated zip's one entry", () => {
		expect(unzipFirst(zip).toString('utf8')).toBe(tsv);
	});

	it('refuses what is not a zip, and an entry over the limit', () => {
		expect(() => unzipFirst(Buffer.from('not a zip'))).toThrow(/not a zip/);
		expect(() => unzipFirst(zip, 100)).toThrow(/over the 100 limit/);
	});
});
