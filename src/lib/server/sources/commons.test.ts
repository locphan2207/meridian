import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from '../cache';
import { resetGates, UpstreamError } from '../http';
import { logoImage } from './commons';

/*
 * `/api/logo` and the portrait route answer 404 when the file Wikidata names
 * is not on Commons. That is `logoImage` returning `null` for Commons' own
 * 404 (measured 20 November 2026: `Special:FilePath` for a missing file ends
 * on a 404), never the upstream status passed through; a refusal is thrown,
 * and the route answers it as a 502.
 */

const fetch = vi.fn();

beforeEach(() => {
	resetGates();
	clearCache();
	fetch.mockReset();
	vi.stubGlobal('fetch', fetch);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const answer = (status: number, body: string, type = 'text/html; charset=UTF-8') =>
	fetch.mockResolvedValue(new Response(body, { status, headers: { 'content-type': type } }));

describe('logoImage', () => {
	it('is null for a file Commons does not have', async () => {
		answer(404, '<html>No file by this name exists</html>');
		await expect(logoImage('No_such_file.png')).resolves.toBeNull();
	});

	it('throws a refusal in its own status, never null', async () => {
		answer(429, 'Too many requests');
		const err = await logoImage('Intel_logo.svg').then(
			() => null,
			(e: unknown) => e
		);
		expect(err).toBeInstanceOf(UpstreamError);
		expect((err as UpstreamError).status).toBe(429);
	});
});
