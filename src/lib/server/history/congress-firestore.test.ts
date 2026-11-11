import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { expiryOf, type MonthPack, type StoredFiling } from '$lib/domain/congressArchive';
import { firestoreCongress, type Connection } from './congress-firestore';

/*
 * The Firestore driver against an in-memory stand-in for the part of the
 * Admin SDK it uses — documents by path, batches, Timestamps. What it pins is
 * the driver's own work: the collection and document ids, the packed shape,
 * `expireAt` written as a Timestamp (TTL acts on nothing else) and read back
 * as a number, no `undefined` reaching the SDK, and an expired document read
 * as absent because TTL lags.
 */

class FakeTimestamp {
	constructor(readonly ms: number) {}
	toMillis() {
		return this.ms;
	}
}

function fake() {
	const docs = new Map<string, Record<string, unknown>>();
	const commits: string[][] = [];
	const ref = (path: string) => ({
		path,
		async get() {
			const d = docs.get(path);
			if (!d) return { data: () => undefined };
			// A copy, keeping the Timestamp a Timestamp, as the SDK hands one back.
			const { expireAt, ...rest } = d;
			return { data: () => ({ ...structuredClone(rest), ...(expireAt === undefined ? {} : { expireAt }) }) };
		}
	});
	const connection: Connection = {
		db: {
			collection: (name) => ({ doc: (id) => ref(`${name}/${id}`) }),
			batch() {
				const pending: [string, Record<string, unknown>][] = [];
				return {
					set(r, data) {
						for (const [k, v] of Object.entries(data)) {
							if (v === undefined) throw new Error(`undefined at ${k}`);
						}
						pending.push([(r as { path: string }).path, data]);
					},
					async commit() {
						for (const [p, d] of pending) docs.set(p, d);
						commits.push(pending.map(([p]) => p));
					}
				};
			}
		},
		timestamp: (ms) => new FakeTimestamp(ms)
	};
	return { docs, commits, store: firestoreCongress(async () => connection) };
}

const filing: StoredFiling = {
	id: 'H-20016861',
	chamber: 'house',
	docId: '20016861',
	year: 2026,
	filed: '2026-10-20',
	url: 'https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/20016861.pdf',
	filedAs: { last: 'McGuire', first: 'John', seat: 'VA05' },
	member: 'M001239',
	state: 'read',
	pages: 1,
	expected: 1,
	read: 1,
	rows: [
		{
			page: 1,
			owner: 'SP',
			asset: 'UnitedHealth Group Incorporated Common Stock (UNH) [ST]',
			assetType: 'ST',
			ticker: 'UNH',
			type: 'P',
			kind: 'purchase',
			traded: '2026-10-10',
			amount: '$1,001 - $15,000',
			band: 0,
			symbol: 'UNH',
			unread: undefined
		}
	],
	storedAt: 1,
	expireAt: expiryOf('2026-10-20')
};

describe('firestoreCongress', () => {
	// `expireAt` is six months after filing and is checked against the real clock;
	// pin it so these fixtures do not age out with the calendar.
	beforeEach(() => {
		vi.useFakeTimers({ now: Date.parse('2026-11-01T17:00:00Z'), toFake: ['Date'] });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('writes a filing under its id, with expireAt as a Timestamp, and reads it back', async () => {
		const { docs, store } = fake();
		await store.putFilings([filing]);

		const raw = docs.get('congressFilings/H-20016861')!;
		expect(raw.expireAt).toBeInstanceOf(FakeTimestamp);
		expect((raw.rows as object[])[0]).not.toHaveProperty('unread');

		const back = await store.filing('H-20016861');
		expect(back?.expireAt).toBe(filing.expireAt);
		expect(back?.rows?.[0]).toMatchObject({ symbol: 'UNH', band: 0 });
	});

	it('stores packs as compact strings, under the design\'s ids, member-years first', async () => {
		const { docs, commits, store } = fake();
		const month: MonthPack = {
			month: '2026-10',
			filings: [{ id: 'H-20016861', filed: '2026-10-20', state: 'read', year: 2026, member: 'M001239', name: 'McGuire, John', seat: 'VA05', pages: 1, expected: 1, read: 1 }],
			rows: [{ filing: 'H-20016861', index: 0, filed: '2026-10-20', member: 'M001239', traded: '2026-10-10', type: 'P', band: 0, amount: '$1,001 - $15,000', asset: 'UnitedHealth (UNH) [ST]', assetType: 'ST', ticker: 'UNH', symbol: 'UNH' }],
			updatedAt: 1,
			expireAt: expiryOf('2026-10-31')
		};
		await store.putPacks({
			months: [month],
			memberYears: [{ member: 'M001239', year: 2026, rows: month.rows, updatedAt: 1, expireAt: expiryOf('2026-10-20') }],
			members: [
				{
					member: { id: 'M001239', name: 'John J. McGuire III', party: 'R', chamber: 'house', state: 'VA', district: 5, current: true },
					filings: month.filings,
					updatedAt: 1,
					expireAt: expiryOf('2026-10-20')
				}
			]
		});

		expect(commits).toEqual([['congressMemberYears/M001239-2026', 'congressMonths/2026-10', 'congressMembers/M001239']]);
		expect(typeof (docs.get('congressMonths/2026-10')!.rows as unknown[])[0]).toBe('string');
		expect(await store.month('2026-10')).toEqual(month);
		expect((await store.memberYear('M001239', 2026))?.rows).toEqual(month.rows);
		expect((await store.member('M001239'))?.filings).toEqual(month.filings);
		expect(await store.member('X000000')).toBeNull();
	});

	it('writes the ledger with no expiry, and reads it back', async () => {
		const { docs, store } = fake();
		const ledger = {
			chamber: 'house' as const,
			read: { '20016861': '2026-10-20' },
			pending: { '20035001': { filed: '2026-10-22', since: '2026-11-01' } },
			indexes: { '2026': { lastModified: 'Fri, 30 Oct 2026 13:00:29 GMT' } },
			annuals: {
				'10075701': { filed: '2026-05-15', member: 'P000197', year: 2025, state: 'stored' as const },
				'10079999': { filed: '2026-10-30', member: 'A000370', year: 2025, state: 'pending' as const, since: '2026-11-01' }
			},
			through: '2026-10-20',
			updatedAt: 5
		};
		await store.putLedger(ledger);
		expect(docs.get('congressLedger/house')).not.toHaveProperty('expireAt');
		expect(await store.ledger()).toEqual(ledger);
	});

	it('reads a document past its expireAt as absent — TTL can lag a day', async () => {
		const { store } = fake();
		await store.putFilings([{ ...filing, expireAt: Date.now() - 1000 }]);
		expect(await store.filing('H-20016861')).toBeNull();
	});

	it('writes in batches of twenty', async () => {
		const { commits, store } = fake();
		await store.putFilings(Array.from({ length: 45 }, (_, i) => ({ ...filing, id: `H-2001${i}`, docId: `2001${i}` })));
		expect(commits.map((c) => c.length)).toEqual([20, 20, 5]);
	});
});
