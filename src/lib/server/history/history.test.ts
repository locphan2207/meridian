import { afterEach, describe, expect, it } from 'vitest';

import { hourBucket, type SocialSnapshot } from '$lib/domain/social';
import { ingestAllowed, resetHistoryConfig } from './config';
import { memoryHistory } from './store-memory';

/**
 * The history port, exercised against the in-memory driver.
 *
 * The Firestore driver is not tested here and deliberately so: it would need a
 * project, credentials and a network, which is the property `ports.ts` exists
 * to avoid. What *is* worth pinning is the behaviour both drivers promise —
 * hour-keyed overwrite, series trimming, bounded prune — because a development
 * environment where re-ingesting an hour silently doubles a series would teach
 * the wrong thing about production.
 */

const at = (hour: number) => Date.UTC(2026, 7, 16, hour);

const snapshot = (hour: number, mentions: number): SocialSnapshot => ({
	at: at(hour),
	rows: [{ symbol: 'NVDA', mentions, upvotes: mentions * 2 }]
});

describe('memory history — snapshots', () => {
	it('is empty before anything is collected', async () => {
		expect(await memoryHistory().latest()).toBeNull();
	});

	it('returns the newest snapshot, not the last written', async () => {
		const store = memoryHistory();
		await store.putSnapshot(snapshot(14, 40));
		// An out-of-order write, which a backfill or a retry can produce.
		await store.putSnapshot(snapshot(9, 10));

		expect((await store.latest())?.at).toBe(at(14));
	});

	it('overwrites rather than duplicates when an hour is re-ingested', async () => {
		const store = memoryHistory();
		await store.putSnapshot(snapshot(14, 40));
		await store.putSnapshot(snapshot(14, 45));

		const latest = await store.latest();
		expect(latest?.rows).toHaveLength(1);
		expect(latest?.rows[0].mentions).toBe(45);
	});

	it('truncates a mid-hour timestamp to the hour', async () => {
		const store = memoryHistory();
		await store.putSnapshot({ ...snapshot(14, 40), at: at(14) + 42 * 60_000 });

		expect((await store.latest())?.at).toBe(at(14));
	});
});

describe('memory history — series', () => {
	it('is empty for a name never collected', async () => {
		expect((await memoryHistory().series('NVDA')).points).toEqual([]);
	});

	it('accumulates a point per hour', async () => {
		const store = memoryHistory();
		await store.putPoints(at(9), [{ symbol: 'NVDA', point: { at: at(9), mentions: 4, upvotes: 8 } }]);
		await store.putPoints(at(10), [
			{ symbol: 'NVDA', point: { at: at(10), mentions: 7, upvotes: 14 } }
		]);

		expect((await store.series('NVDA')).points.map((p) => p.mentions)).toEqual([4, 7]);
	});

	it('is idempotent for a repeated hour', async () => {
		const store = memoryHistory();
		const row = [{ symbol: 'NVDA', point: { at: at(9), mentions: 4, upvotes: 8 } }];
		await store.putPoints(at(9), row);
		await store.putPoints(at(9), row);

		expect((await store.series('NVDA')).points).toHaveLength(1);
	});

	it('matches a symbol case-insensitively', async () => {
		const store = memoryHistory();
		await store.putPoints(at(9), [{ symbol: 'nvda', point: { at: at(9), mentions: 4, upvotes: 8 } }]);

		expect((await store.series('NVDA')).points).toHaveLength(1);
	});

	it('hands back a copy, so a caller cannot mutate the store', async () => {
		const store = memoryHistory();
		await store.putPoints(at(9), [{ symbol: 'NVDA', point: { at: at(9), mentions: 4, upvotes: 8 } }]);

		(await store.series('NVDA')).points.push({ at: at(10), mentions: 999, upvotes: 0 });

		expect((await store.series('NVDA')).points).toHaveLength(1);
	});
});

describe('memory history — prune', () => {
	it('drops only snapshots older than the cutoff', async () => {
		const store = memoryHistory();
		for (const hour of [9, 10, 11]) await store.putSnapshot(snapshot(hour, hour));

		expect(await store.prune(at(11))).toBe(2);
		expect((await store.latest())?.at).toBe(at(11));
	});

	it('keeps the snapshot exactly on the cutoff', async () => {
		const store = memoryHistory();
		await store.putSnapshot(snapshot(11, 11));

		expect(await store.prune(at(11))).toBe(0);
	});

	it('drops nothing when everything is current', async () => {
		const store = memoryHistory();
		await store.putSnapshot(snapshot(14, 40));

		expect(await store.prune(at(9))).toBe(0);
	});
});

describe('ingestAllowed', () => {
	afterEach(() => {
		delete process.env.INGEST_TOKEN;
		delete process.env.NODE_ENV;
		resetHistoryConfig();
	});

	it('accepts the configured token', () => {
		process.env.INGEST_TOKEN = 'sekrit';
		resetHistoryConfig();

		expect(ingestAllowed('sekrit')).toBe(true);
	});

	it('rejects a wrong token, a missing one, and a prefix of the right one', () => {
		process.env.INGEST_TOKEN = 'sekrit';
		resetHistoryConfig();

		expect(ingestAllowed('wrong')).toBe(false);
		expect(ingestAllowed(null)).toBe(false);
		expect(ingestAllowed('sek')).toBe(false);
		expect(ingestAllowed('sekrit ')).toBe(false);
	});

	it('is open when unconfigured outside production', () => {
		resetHistoryConfig();

		expect(ingestAllowed(null)).toBe(true);
	});

	it('fails shut when unconfigured in production', () => {
		// The whole point of the guard: a forgotten variable must close the door,
		// not open it.
		process.env.NODE_ENV = 'production';
		resetHistoryConfig();

		expect(ingestAllowed(null)).toBe(false);
		expect(ingestAllowed('anything')).toBe(false);
	});
});

describe('hourBucket', () => {
	it('agrees with what the store keys on', () => {
		expect(hourBucket(at(14) + 1)).toBe(at(14));
	});
});
