import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { emptyLedger, type MonthPack } from '$lib/domain/congressArchive';
import type { HouseRoster } from '$lib/domain/congressMembers';
import { clearCache } from './cache';
import { setCongressHistory } from './history/drivers';
import { memoryCongress } from './history/congress-memory';
import type { CongressHistory } from './history/ports';
import { UpstreamError } from './http';

/*
 * The feed's composition over the memory driver, with the roster stubbed:
 * what a window reads, what each chamber's standing is, and that one read
 * failing leaves the others standing.
 */

const members = vi.hoisted(() => ({ houseMembers: vi.fn() }));
vi.mock('./sources/congressMembers', () => members);

const { politicians } = await import('./congress');

const NOW = Date.parse('2026-11-01T17:00:00Z');
const DAY = 86_400_000;

const ROSTER: HouseRoster = {
	members: [
		{
			member: { id: 'S000250', name: 'Pete Sessions', party: 'R', chamber: 'house', state: 'TX', district: 17, current: true },
			last: 'Sessions',
			first: 'Pete',
			seat: 'TX17'
		}
	],
	vacant: []
};

const month = (m: string, filed: string, docId: string): MonthPack => ({
	month: m,
	filings: [{ id: `H-${docId}`, filed, state: 'read', year: 2026, member: 'S000250', name: 'Sessions, Pete', seat: 'TX17' }],
	rows: [
		{
			filing: `H-${docId}`,
			index: 0,
			filed,
			member: 'S000250',
			traded: '2026-08-01',
			type: 'S',
			band: 0,
			amount: '$1,001 - $15,000',
			asset: 'Walt Disney Company (DIS) [ST]',
			symbol: 'DIS'
		}
	],
	updatedAt: NOW,
	expireAt: NOW + 180 * DAY
});

let store: CongressHistory;

beforeEach(async () => {
	// Stored documents expire six months after filing (`expireAt`) against the real
	// clock; pin the clock to the run's own instant so the suite does not age out.
	vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
	clearCache();
	store = memoryCongress();
	setCongressHistory(store);
	members.houseMembers.mockResolvedValue(ROSTER);
	await store.putLedger({ ...emptyLedger(), through: '2026-10-30', updatedAt: NOW - DAY, checkedAt: NOW - DAY / 2 });
	await store.putPacks({
		months: [month('2026-10', '2026-10-27', '20030001'), month('2026-08', '2026-08-20', '20020001')],
		memberYears: [],
		members: []
	});
});

afterEach(() => {
	vi.useRealTimers();
	setCongressHistory(undefined);
	vi.resetAllMocks();
});

describe('a window', () => {
	it('reads the months it spans, names the members, and leaves the Senate absent', async () => {
		const { view, degraded } = await politicians('14D', NOW);
		expect(degraded).toBe(false);
		expect(view).toMatchObject({ window: '14D', today: '2026-11-01', since: '2026-10-19', durable: false });
		expect(view.trades.map((t) => t.id)).toEqual(['H-20030001#0']);
		expect(view.trades[0].url).toBe('https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/20030001.pdf');
		expect(view.members).toEqual({
			S000250: { id: 'S000250', name: 'Pete Sessions', party: 'R', chamber: 'house', state: 'TX', district: 17 }
		});
		expect(view.chambers.house).toMatchObject({ state: 'ok', through: '2026-10-30' });
		expect(view.chambers.senate.state).toBe('absent');

		const wide = await politicians('90D', NOW);
		expect(wide.view.trades.map((t) => t.filing)).toEqual(['H-20030001', 'H-20020001']);
	});

	it('is absent, not failed, on a store nothing has run against', async () => {
		clearCache();
		setCongressHistory(memoryCongress());
		const { view } = await politicians('30D', NOW);
		expect(view.trades).toEqual([]);
		expect(view.chambers.house).toEqual({ state: 'absent', message: 'Nothing has been collected yet.' });
	});

	it('fails the House in the store\'s own words when it cannot be read, and only the House', async () => {
		clearCache();
		setCongressHistory({ ...store, month: async () => Promise.reject(new UpstreamError('firestore', 503, 'The service is currently unavailable.')) });
		const { view, degraded } = await politicians('14D', NOW);
		expect(degraded).toBe(true);
		expect(view.trades).toEqual([]);
		expect(view.chambers.house).toEqual({ state: 'failed', message: 'The service is currently unavailable.', status: 503 });
		expect(view.chambers.senate.state).toBe('absent');
	});

	it('keeps the rows without identities when the roster fails, guessing no party', async () => {
		members.houseMembers.mockRejectedValue(new UpstreamError('house clerk', 502, 'Bad gateway'));
		const { view, degraded } = await politicians('14D', NOW);
		expect(degraded).toBe(true);
		expect(view.trades[0]).toMatchObject({ member: 'S000250', filer: 'Pete Sessions' });
		expect(view.members).toEqual({});
	});
});
