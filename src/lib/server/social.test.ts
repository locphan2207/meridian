import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MentionRow, ToneRow } from '$lib/domain/social';

/**
 * Collection and the two read paths, against the in-memory history.
 *
 * The upstreams are mocked, which is the only way to make assertions about a
 * *sequence* of hours — the real feeds answer for now and cannot be asked to
 * be a different hour. `scripts/api-check.mjs` is where the real endpoints get
 * exercised; this is where the composition does.
 *
 * The behaviours worth pinning are all about honesty rather than plumbing:
 * that a failing tone source costs direction and not the whole snapshot, that
 * an unmentioned name comes back absent rather than zeroed, and that a stale
 * store falls back to live instead of serving yesterday as today.
 */

const at = (hour: number) => Date.UTC(2026, 7, 16, hour);

let mentionRows: MentionRow[] = [];
let toneRows: ToneRow[] = [];
let mentionsFails = false;
let tonesFail = false;

vi.mock('./sources/apewisdom', () => ({
	mentions: async () => {
		if (mentionsFails) throw new Error('apewisdom down');
		return mentionRows;
	}
}));

vi.mock('./sources/tradestie', () => ({
	tones: async () => {
		if (tonesFail) throw new Error('tradestie down');
		return toneRows;
	}
}));

const { collect, forSymbol, ingest, market } = await import('./social');
const { setSocialHistory } = await import('./history/drivers');
const { memoryHistory } = await import('./history/store-memory');

beforeEach(() => {
	mentionRows = [
		{ symbol: 'SPY', mentions: 59, upvotes: 1200 },
		{ symbol: 'NVDA', mentions: 45, upvotes: 101 },
		{ symbol: 'AAPL', mentions: 2, upvotes: 37 }
	];
	toneRows = [{ symbol: 'NVDA', score: 0.5, comments: 21 }];
	mentionsFails = false;
	tonesFail = false;
	setSocialHistory(memoryHistory());
});

afterEach(() => {
	setSocialHistory(undefined);
});

describe('collect', () => {
	it('merges tone onto mentions', async () => {
		const snapshot = await collect(at(14));

		expect(snapshot.rows[1]).toMatchObject({ symbol: 'NVDA', mentions: 45, score: 0.5 });
	});

	it('buckets to the hour', async () => {
		expect((await collect(at(14) + 42 * 60_000)).at).toBe(at(14));
	});

	it('survives the tone source failing, losing only direction', async () => {
		// Settled, not chained: no tone is a thinner reading, not a dead one.
		tonesFail = true;
		const snapshot = await collect(at(14));

		expect(snapshot.rows).toHaveLength(3);
		expect(snapshot.rows.every((r) => r.score === undefined)).toBe(true);
	});

	it('fails when the mention source fails, because there is nothing to report', async () => {
		mentionsFails = true;

		await expect(collect(at(14))).rejects.toThrow('apewisdom down');
	});
});

describe('ingest', () => {
	it('stores the hour and reports what landed', async () => {
		const result = await ingest(at(14));

		expect(result).toMatchObject({ at: at(14), rows: 3, toned: 1, durable: false });
	});

	it('tracks only names at or above the series floor', async () => {
		// AAPL has 2 mentions and is below the floor of 3.
		expect((await ingest(at(14))).tracked).toBe(2);
	});

	it('is idempotent — a retried hour changes nothing', async () => {
		await ingest(at(14));
		await ingest(at(14));

		const reading = await forSymbol('NVDA', at(14));
		expect(reading.series).toHaveLength(1);
	});

	it('accumulates a series across hours', async () => {
		mentionRows = [{ symbol: 'NVDA', mentions: 10, upvotes: 20 }];
		await ingest(at(9));
		mentionRows = [{ symbol: 'NVDA', mentions: 30, upvotes: 60 }];
		await ingest(at(10));

		const reading = await forSymbol('NVDA', at(10));
		expect(reading.series.map((p) => p.mentions)).toEqual([10, 30]);
		expect(reading.delta).toBeCloseTo(200);
	});
});

describe('market', () => {
	it('serves the stored snapshot once one exists', async () => {
		await ingest(at(14));
		const reading = await market(10, at(14) + 60_000);

		expect(reading.origin).toBe('stored');
		expect(reading.rows[0].symbol).toBe('SPY');
	});

	it('reports the full count, not the returned count', async () => {
		await ingest(at(14));
		const reading = await market(1, at(14));

		expect(reading.rows).toHaveLength(1);
		expect(reading.total).toBe(3);
	});

	it('goes live when nothing has been collected', async () => {
		expect((await market(10, at(14))).origin).toBe('live');
	});

	it('goes live when the stored snapshot is too old to serve', async () => {
		// A cron that stopped must not leave the app serving hours-old counts as
		// though they were current.
		await ingest(at(9));
		const reading = await market(10, at(14));

		expect(reading.origin).toBe('live');
		expect(reading.at).toBe(at(14));
	});

	it('still serves a snapshot that is merely an hour old', async () => {
		await ingest(at(13));

		expect((await market(10, at(14))).origin).toBe('stored');
	});
});

describe('forSymbol', () => {
	it('reports rank and counts for a mentioned name', async () => {
		await ingest(at(14));
		const reading = await forSymbol('NVDA', at(14));

		expect(reading).toMatchObject({ symbol: 'NVDA', mentions: 45, rank: 2, score: 0.5 });
	});

	it('leaves counts absent — not zero — for an unmentioned name', async () => {
		await ingest(at(14));
		const reading = await forSymbol('TSLA', at(14));

		expect(reading.mentions).toBeUndefined();
		expect(reading.rank).toBeUndefined();
		expect(reading.series).toEqual([]);
	});

	it('leaves score absent for a mentioned name with no tone', async () => {
		await ingest(at(14));
		const reading = await forSymbol('SPY', at(14));

		expect(reading.mentions).toBe(59);
		expect(reading.score).toBeUndefined();
	});

	it('uppercases the symbol it was asked about', async () => {
		await ingest(at(14));

		expect((await forSymbol('nvda', at(14))).symbol).toBe('NVDA');
	});

	it('reports hours the series never collected', async () => {
		mentionRows = [{ symbol: 'NVDA', mentions: 10, upvotes: 20 }];
		await ingest(at(9));
		await ingest(at(12));

		expect((await forSymbol('NVDA', at(12))).gaps).toBe(2);
	});

	it('says the deployment is not durable when history is in memory', async () => {
		expect((await forSymbol('NVDA', at(14))).durable).toBe(false);
	});
});
