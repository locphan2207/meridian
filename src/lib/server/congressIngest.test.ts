import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HouseRoster } from '$lib/domain/congressMembers';
import type { TextItem } from '$lib/domain/houseReport';
import { setCongressHistory } from './history/drivers';
import { memoryCongress } from './history/congress-memory';
import type { CongressHistory } from './history/ports';
import { UpstreamError } from './http';

/*
 * One run of the House ingest, with the Clerk, the roster and the SEC map
 * stubbed and the memory driver underneath — so what is asserted is the
 * run's own decisions: what is read, what is stored, what is left for the
 * next run, and the order the writes go in.
 */

const clerk = vi.hoisted(() => ({
	houseIndex: vi.fn(),
	ptrItems: vi.fn(),
	ptrUrl: (year: number, docId: string) => `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${docId}.pdf`
}));
const members = vi.hoisted(() => ({ houseMembers: vi.fn() }));
const sec = vi.hoisted(() => ({ filers: vi.fn() }));

vi.mock('./sources/houseClerk', () => clerk);
vi.mock('./sources/congressMembers', () => members);
vi.mock('./sources/sec', () => sec);

const { ingest } = await import('./congressIngest');

const fixture = (docId: string): TextItem[] =>
	JSON.parse(readFileSync(new URL(`../domain/fixtures/house/${docId}.json`, import.meta.url), 'utf8'));

const ROSTER: HouseRoster = {
	members: [
		{
			member: { id: 'M001239', name: 'John J. McGuire III', party: 'R', chamber: 'house', state: 'VA', district: 5, current: true },
			last: 'McGuire',
			first: 'John',
			seat: 'VA05'
		}
	],
	vacant: []
};

const NOW = Date.parse('2026-11-01T13:20:00Z');
const STAMP = { etag: '"df2c9ca36e68dd1:0"', lastModified: 'Fri, 30 Oct 2026 13:00:29 GMT' };

const entry = (docId: string, filed: string, over: Record<string, unknown> = {}) => ({
	last: 'McGuire',
	first: 'John',
	filingType: 'P',
	stateDst: 'VA05',
	year: 2026,
	filed,
	docId,
	...over
});

/** The memory driver, with every write recorded in order. */
function recorded(): { store: CongressHistory; writes: string[] } {
	const inner = memoryCongress();
	const writes: string[] = [];
	return {
		writes,
		store: {
			...inner,
			name: inner.name,
			durable: inner.durable,
			async putFilings(f) {
				writes.push(`filings:${f.length}`);
				return inner.putFilings(f);
			},
			async putPacks(p) {
				writes.push(`packs:${p.memberYears.length}/${p.months.length}/${p.members.length}`);
				return inner.putPacks(p);
			},
			async putLedger(l) {
				writes.push('ledger');
				return inner.putLedger(l);
			}
		}
	};
}

let store: CongressHistory;
let writes: string[];

beforeEach(() => {
	({ store, writes } = recorded());
	setCongressHistory(store);
	members.houseMembers.mockResolvedValue(ROSTER);
	sec.filers.mockResolvedValue([{ symbol: 'UNH', cik: 731766, title: 'UNITEDHEALTH GROUP INC' }]);
	clerk.ptrItems.mockImplementation(async (_y: number, docId: string) => fixture(docId === '20016861' ? docId : '20016861'));
});

afterEach(() => {
	setCongressHistory(undefined);
	vi.resetAllMocks();
});

describe('a run', () => {
	it('reads electronic filings, lists paper ones unread, and writes the ledger last', async () => {
		clerk.houseIndex.mockResolvedValue({
			notModified: false,
			...STAMP,
			unreadable: 0,
			entries: [
				entry('20016861', '2026-10-20'),
				entry('8221234', '2026-10-21'),
				entry('20035001', '2026-10-22', { last: 'Nobody', stateDst: 'ZZ01' }),
				entry('10070000', '2026-05-15', { filingType: 'O' })
			]
		});

		const report = await ingest({ now: NOW });

		expect(report).toMatchObject({
			status: 'stored',
			candidates: 3,
			backlog: 0,
			read: ['H-20016861', 'H-20035001'],
			paper: ['H-8221234'],
			unmatched: [{ id: 'H-20035001', filer: 'Nobody, John', seat: 'ZZ01' }],
			rows: 2,
			writes: { filings: 3, memberYears: 1, months: 1, members: 1, ledger: 1 },
			// The index, and one PDF per electronic filing; none for the scan.
			requests: 3
		});
		expect(clerk.ptrItems).toHaveBeenCalledTimes(2);
		expect(writes).toEqual(['filings:3', 'packs:1/1/1', 'ledger']);

		const read = await store.filing('H-20016861');
		expect(read).toMatchObject({ state: 'read', member: 'M001239', expected: 1, read: 1, pages: 1 });
		expect(read?.rows?.[0]).toMatchObject({ ticker: 'UNH', symbol: 'UNH' });
		expect(await store.filing('H-8221234')).toMatchObject({ state: 'paper', member: 'M001239' });
		expect((await store.filing('H-8221234'))?.rows).toBeUndefined();

		const month = await store.month('2026-10');
		expect(month?.filings.map((f) => [f.id, f.state])).toEqual([
			['H-20016861', 'read'],
			['H-8221234', 'paper'],
			['H-20035001', 'read']
		]);
		// The unmatched filer's rows are in the feed, with no member.
		expect(month?.rows.map((r) => r.member)).toEqual(['M001239', undefined]);
		expect((await store.member('M001239'))?.filings).toHaveLength(2);
	});

	it('then costs one conditional request and writes only the heartbeat', async () => {
		clerk.houseIndex.mockResolvedValueOnce({ notModified: false, ...STAMP, unreadable: 0, entries: [entry('20016861', '2026-10-20')] });
		await ingest({ now: NOW });
		const before = await store.ledger();
		writes.length = 0;

		const later = NOW + 12 * 3_600_000;
		clerk.houseIndex.mockResolvedValueOnce({ notModified: true });
		const again = await ingest({ now: later });

		expect(clerk.houseIndex).toHaveBeenLastCalledWith(2026, STAMP);
		expect(again).toMatchObject({ status: 'not-modified', requests: 1, writes: { filings: 0, ledger: 1 } });
		expect(writes).toEqual(['ledger']);
		// The contents are as they were; only the heartbeat moved.
		expect(await store.ledger()).toEqual({ ...before, checkedAt: later });
	});

	it('leaves the heartbeat on a run with nothing new, without moving updatedAt', async () => {
		const index = { notModified: false, ...STAMP, unreadable: 0, entries: [entry('20016861', '2026-10-20')] };
		clerk.houseIndex.mockResolvedValue(index);
		await ingest({ now: NOW });
		const later = NOW + 3_600_000;
		// The validators were kept, but a server that ignores them answers 200 with the same entries.
		const again = await ingest({ now: later });

		expect(again).toMatchObject({ status: 'nothing-new', writes: { filings: 0, ledger: 1 } });
		expect(await store.ledger()).toMatchObject({ updatedAt: NOW, checkedAt: later });
	});

	it('reads the previous year\'s index too from January to June', async () => {
		clerk.houseIndex.mockResolvedValue({ notModified: true });
		const report = await ingest({ now: Date.parse('2027-03-02T13:20:00Z') });
		expect(clerk.houseIndex.mock.calls.map((c) => c[0])).toEqual([2027, 2026]);
		expect(report.requests).toBe(2);
	});

	it('takes at most forty, oldest first, and keeps no validator while a backlog is left', async () => {
		const entries = Array.from({ length: 45 }, (_, i) => entry(String(8220000 + i), `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`));
		clerk.houseIndex.mockResolvedValue({ notModified: false, ...STAMP, unreadable: 0, entries });

		const first = await ingest({ now: NOW });
		expect(first.paper).toHaveLength(40);
		expect(first.backlog).toBe(5);
		expect((await store.ledger())?.indexes).toEqual({});
		expect(first.paper[0]).toBe('H-8220000');

		const second = await ingest({ now: NOW });
		expect(second).toMatchObject({ backlog: 0 });
		expect(second.paper).toHaveLength(5);
		expect((await store.ledger())?.indexes).toEqual({ '2026': STAMP });
	});
});

describe('what a failure does', () => {
	const index = (entries: ReturnType<typeof entry>[]) =>
		clerk.houseIndex.mockResolvedValue({ notModified: false, ...STAMP, unreadable: 0, entries });

	it('a 5xx or a timeout stays out of the ledger and is asked for again', async () => {
		index([entry('20016861', '2026-10-20'), entry('20035001', '2026-10-22')]);
		clerk.ptrItems.mockImplementation(async (_y: number, docId: string) => {
			if (docId === '20035001') throw new UpstreamError('house-clerk', 504, 'house-clerk timed out');
			return fixture('20016861');
		});

		const report = await ingest({ now: NOW });
		expect(report.failed).toEqual([{ id: 'H-20035001', status: 504, error: 'house-clerk timed out' }]);
		expect(report.backlog).toBe(1);
		const ledger = await store.ledger();
		expect(Object.keys(ledger!.read)).toEqual(['20016861']);
		expect(ledger!.indexes).toEqual({});
		expect(await store.filing('H-20035001')).toBeNull();

		clerk.ptrItems.mockResolvedValue(fixture('20016861'));
		const retry = await ingest({ now: NOW });
		expect(retry.read).toEqual(['H-20035001']);
		expect((await store.ledger())!.indexes).toEqual({ '2026': STAMP });
	});

	it('a 404 is pending for seven days, then stored as missing — listed, never dropped', async () => {
		index([entry('20035001', '2026-10-22')]);
		clerk.ptrItems.mockRejectedValue(new UpstreamError('house-clerk', 404, 'house-clerk 404'));

		const first = await ingest({ now: NOW });
		expect(first.pending).toEqual(['H-20035001']);
		expect(first.missing).toEqual([]);
		expect((await store.ledger())!.pending).toEqual({ '20035001': { filed: '2026-10-22', since: '2026-11-01' } });

		const sixDays = await ingest({ now: NOW + 6 * 86_400_000 });
		expect(sixDays.pending).toEqual(['H-20035001']);

		const seven = await ingest({ now: NOW + 7 * 86_400_000 });
		expect(seven.missing).toEqual(['H-20035001']);
		expect(await store.filing('H-20035001')).toMatchObject({ state: 'missing', missingSince: '2026-11-01' });
		expect((await store.month('2026-10'))?.filings.map((f) => f.state)).toEqual(['missing']);
		expect((await store.ledger())!.pending).toEqual({});
	});

	it('without the roster nothing is read or written — no filing is stored unmatched because a list was down', async () => {
		index([entry('20016861', '2026-10-20')]);
		members.houseMembers.mockRejectedValue(new UpstreamError('house clerk', 503, 'house clerk 503'));

		await expect(ingest({ now: NOW })).rejects.toMatchObject({ status: 503 });
		expect(clerk.ptrItems).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('without the SEC map likewise — no row is stored unlinked because the map was down', async () => {
		index([entry('20016861', '2026-10-20')]);
		sec.filers.mockRejectedValue(new UpstreamError('sec', 502, 'sec 502'));

		await expect(ingest({ now: NOW })).rejects.toMatchObject({ status: 502 });
		expect(writes).toEqual([]);
	});

	it('an index that failed keeps its status', async () => {
		clerk.houseIndex.mockRejectedValue(new UpstreamError('house-clerk', 503, 'house-clerk 503'));
		await expect(ingest({ now: NOW })).rejects.toMatchObject({ status: 503 });
		expect(writes).toEqual([]);
	});

	it('no index for the year yet is a fact, not a failure', async () => {
		clerk.houseIndex.mockRejectedValue(new UpstreamError('house-clerk', 404, 'house-clerk 404'));
		const report = await ingest({ now: Date.parse('2027-01-02T13:20:00Z') });
		expect(report.indexes.map((i) => i.status)).toEqual(['absent', 'absent']);
		expect(report.status).toBe('nothing-new');
	});
});
