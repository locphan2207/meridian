import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from '../cache';
import { resetGates, UpstreamError } from '../http';
import { crowd } from './stocktwits';

/*
 * `/api/crowd` answers 404 for a name Stocktwits does not carry. That 404 is
 * `crowd` returning `null` on Stocktwits' own "Symbol not found", never an
 * upstream status passed through: a refusal is thrown, and the route answers
 * it as a 502.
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

const answer = (status: number, body: string, type = 'application/json; charset=utf-8') =>
	fetch.mockResolvedValue(new Response(body, { status, headers: { 'content-type': type } }));

describe('crowd', () => {
	it("is null for Stocktwits' own Symbol not found", async () => {
		answer(404, '{"errors":[{"message":"Symbol not found"}],"response":{"status":404}}');
		await expect(crowd('NOSUCHTKR')).resolves.toBeNull();
	});

	it('throws a refusal in its own status, never null', async () => {
		answer(403, '<html><title>Just a moment...</title></html>', 'text/html');
		const err = await crowd('AAPL').then(
			() => null,
			(e: unknown) => e
		);
		expect(err).toBeInstanceOf(UpstreamError);
		expect((err as UpstreamError).status).toBe(403);
	});
});
