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
	annualItems: vi.fn(),
	ptrUrl: (year: number, docId: string) => `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${docId}.pdf`,
	annualUrl: (year: number, docId: string) =>
		`https://disclosures-clerk.house.gov/public_disc/financial-pdfs/${year}/${docId}.pdf`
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
		},
		{
			member: { id: 'A000370', name: 'Alma S. Adams', party: 'D', chamber: 'house', state: 'NC', district: 12, current: true },
			last: 'Adams',
			first: 'Alma',
			seat: 'NC12'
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

/** An annual report or amendment by Alma Adams, NC12, in the 2025 index. */
const annual = (docId: string, filed: string, over: Record<string, unknown> = {}) =>
	entry(docId, filed, { last: 'Adams', first: 'Alma', stateDst: 'NC12', filingType: 'O', year: 2025, ...over });

/** Each year's index: these entries in their reporting year's, nothing in the others. */
function index(entries: ReturnType<typeof entry>[]) {
	clerk.houseIndex.mockImplementation(async (year: number) => ({
		notModified: false,
		...STAMP,
		unreadable: 0,
		entries: entries.filter((e) => e.year === year)
	}));
}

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
	// Stored documents expire six months after filing (`expireAt`) against the real
	// clock; pin the clock to the run's own instant so the suite does not age out.
	vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
	({ store, writes } = recorded());
	setCongressHistory(store);
	members.houseMembers.mockResolvedValue(ROSTER);
	sec.filers.mockResolvedValue([{ symbol: 'UNH', cik: 731766, title: 'UNITEDHEALTH GROUP INC' }]);
	clerk.ptrItems.mockImplementation(async (_y: number, docId: string) => fixture(docId === '20016861' ? docId : '20016861'));
	// An original, an amendment, and a candidate's amended report, by `DocID`.
	clerk.annualItems.mockImplementation(async (_y: number, docId: string) =>
		fixture(docId.startsWith('1007964') ? '10079929' : docId.startsWith('1006') ? '10068942' : '10077643')
	);
});

afterEach(() => {
	vi.useRealTimers();
	setCongressHistory(undefined);
	vi.resetAllMocks();
});

describe('a run', () => {
	it('reads electronic filings, lists paper ones unread, and writes the ledger last', async () => {
		index([
			entry('20016861', '2026-10-20'),
			entry('8221234', '2026-10-21'),
			entry('20035001', '2026-10-22', { last: 'Nobody', stateDst: 'ZZ01' }),
			// A candidate's report, read by nothing.
			entry('10070000', '2026-05-15', { filingType: 'C' })
		]);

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
			// Two indexes, and one PDF per electronic filing; none for the scan.
			requests: 4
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

	it('then costs one conditional request a year and writes only the heartbeat', async () => {
		index([entry('20016861', '2026-10-20')]);
		await ingest({ now: NOW });
		const before = await store.ledger();
		writes.length = 0;
		clerk.houseIndex.mockClear();

		const later = NOW + 12 * 3_600_000;
		clerk.houseIndex.mockResolvedValue({ notModified: true });
		const again = await ingest({ now: later });

		expect(clerk.houseIndex.mock.calls).toEqual([
			[2026, STAMP],
			[2025, STAMP]
		]);
		expect(again).toMatchObject({ status: 'not-modified', requests: 2, writes: { filings: 0, ledger: 1 } });
		expect(writes).toEqual(['ledger']);
		// The contents are as they were; only the heartbeat moved.
		expect(await store.ledger()).toEqual({ ...before, checkedAt: later });
	});

	it('leaves the heartbeat on a run with nothing new, without moving updatedAt', async () => {
		index([entry('20016861', '2026-10-20')]);
		await ingest({ now: NOW });
		const later = NOW + 3_600_000;
		// The validators were kept, but a server that ignores them answers 200 with the same entries.
		const again = await ingest({ now: later });

		expect(again).toMatchObject({ status: 'nothing-new', writes: { filings: 0, ledger: 1 } });
		expect(await store.ledger()).toMatchObject({ updatedAt: NOW, checkedAt: later });
	});

	it('reads last year\'s index always, for the annuals, and the year before too from January to June', async () => {
		clerk.houseIndex.mockResolvedValue({ notModified: true });
		const spring = await ingest({ now: Date.parse('2027-03-02T13:20:00Z') });
		expect(clerk.houseIndex.mock.calls.map((c) => c[0])).toEqual([2027, 2026, 2025]);
		expect(spring.requests).toBe(3);

		clerk.houseIndex.mockClear();
		await ingest({ now: NOW });
		expect(clerk.houseIndex.mock.calls.map((c) => c[0])).toEqual([2026, 2025]);
	});

	it('takes at most forty, oldest first, and keeps no validator while a backlog is left', async () => {
		index(Array.from({ length: 45 }, (_, i) => entry(String(8220000 + i), `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`)));

		const first = await ingest({ now: NOW });
		expect(first.paper).toHaveLength(40);
		expect(first.backlog).toBe(5);
		// Last year's index has nothing left to read; this year's has.
		expect((await store.ledger())?.indexes).toEqual({ '2025': STAMP });
		expect(first.paper[0]).toBe('H-8220000');

		const second = await ingest({ now: NOW });
		expect(second).toMatchObject({ backlog: 0 });
		expect(second.paper).toHaveLength(5);
		expect((await store.ledger())?.indexes).toEqual({ '2025': STAMP, '2026': STAMP });
	});
});

describe('what a failure does', () => {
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
		expect(ledger!.indexes).toEqual({ '2025': STAMP });
		expect(await store.filing('H-20035001')).toBeNull();

		clerk.ptrItems.mockResolvedValue(fixture('20016861'));
		const retry = await ingest({ now: NOW });
		expect(retry.read).toEqual(['H-20035001']);
		expect((await store.ledger())!.indexes).toEqual({ '2025': STAMP, '2026': STAMP });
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

	it('a run with nothing to read does not need the SEC map', async () => {
		index([annual('10077643', '2026-05-12')]);
		await ingest({ now: NOW });
		sec.filers.mockRejectedValue(new UpstreamError('sec', 502, 'sec 502'));
		const idle = await ingest({ now: NOW });
		expect(idle).toMatchObject({ status: 'nothing-new', annuals: { backlog: 0, read: [] } });
	});

	it('an index that failed keeps its status', async () => {
		clerk.houseIndex.mockRejectedValue(new UpstreamError('house-clerk', 503, 'house-clerk 503'));
		await expect(ingest({ now: NOW })).rejects.toMatchObject({ status: 503 });
		expect(writes).toEqual([]);
	});

	it('no index for the year yet is a fact, not a failure', async () => {
		clerk.houseIndex.mockRejectedValue(new UpstreamError('house-clerk', 404, 'house-clerk 404'));
		const report = await ingest({ now: Date.parse('2027-01-02T13:20:00Z') });
		expect(report.indexes.map((i) => i.status)).toEqual(['absent', 'absent', 'absent']);
		expect(report.status).toBe('nothing-new');
	});
});

describe('annual reports', () => {
	it('reads a member\'s latest annual after the PTRs, onto their document, with its own ledger entry', async () => {
		index([entry('20016861', '2026-10-20'), annual('10077643', '2026-05-12')]);

		const report = await ingest({ now: NOW });

		expect(report.read).toEqual(['H-20016861']);
		expect(report.annuals).toMatchObject({ members: 1, backlog: 0, read: ['H-10077643'], assets: 2, unread: 0 });
		expect(report.writes).toMatchObject({ filings: 1, members: 2 });
		// The PTR's PDF first, then the annual's.
		expect(clerk.ptrItems).toHaveBeenCalledTimes(1);
		expect(clerk.annualItems).toHaveBeenCalledWith(2025, '10077643');
		expect(writes).toEqual(['filings:1', 'packs:1/1/2', 'ledger']);

		const adams = await store.member('A000370');
		expect(adams?.filings).toEqual([]);
		expect(adams?.holdings).toMatchObject({
			id: 'H-10077643',
			year: 2025,
			filed: '2026-05-12',
			kind: 'annual',
			state: 'read',
			scheduleA: 'table',
			expected: 2,
			read: 2,
			url: 'https://disclosures-clerk.house.gov/public_disc/financial-pdfs/2025/10077643.pdf'
		});
		expect(adams?.holdings?.assets?.map((a) => [a.asset, a.valueBand])).toEqual([
			['North Carolina Legislative Retirement System Plan [PE]', 3],
			['TIAA-CREF Annuity Account [PE]', 6]
		]);
		// Holdings are kept two years from the report, not six months from a PTR.
		expect(adams!.expireAt).toBe(Date.parse('2028-05-13T00:00:00Z'));
		expect((await store.ledger())!.annuals).toEqual({
			'10077643': { filed: '2026-05-12', member: 'A000370', year: 2025, state: 'stored' }
		});

		writes.length = 0;
		const again = await ingest({ now: NOW });
		expect(again.annuals.read).toEqual([]);
		expect(clerk.annualItems).toHaveBeenCalledTimes(1);
		// Nothing read again; the ledger's heartbeat is the run's one write.
		expect(writes).toEqual(['ledger']);
	});

	it('an amendment replaces the original, and a candidate\'s report filed as A is passed over for good', async () => {
		index([annual('10077643', '2026-05-12')]);
		await ingest({ now: NOW });

		// The candidate's report, filed after the original, ranks first and is read — and is not an annual.
		index([annual('10077643', '2026-05-12'), annual('10069999', '2026-06-01', { filingType: 'A' })]);
		const other = await ingest({ now: NOW });
		expect(other.annuals.other).toEqual(['H-10069999']);
		expect((await store.member('A000370'))?.holdings?.docId).toBe('10077643');
		expect((await store.ledger())!.annuals['10069999']).toMatchObject({ state: 'other' });

		index([
			annual('10077643', '2026-05-12'),
			annual('10069999', '2026-06-01', { filingType: 'A' }),
			annual('10079640', '2026-06-02', { filingType: 'A' })
		]);
		const amended = await ingest({ now: NOW });
		expect(amended.annuals.read).toEqual(['H-10079640']);
		expect((await store.member('A000370'))?.holdings).toMatchObject({
			docId: '10079640',
			kind: 'amendment',
			amends: '10077643',
			read: 5
		});

		const calls = clerk.annualItems.mock.calls.length;
		await ingest({ now: NOW });
		expect(clerk.annualItems.mock.calls.length).toBe(calls);
	});

	it('an A with no original before it is not an annual\'s amendment, and is not read', async () => {
		index([annual('10069999', '2025-03-13', { filingType: 'A' })]);
		const report = await ingest({ now: NOW });
		expect(report.annuals).toMatchObject({ members: 1, read: [], other: [] });
		expect(clerk.annualItems).not.toHaveBeenCalled();
	});

	it('annuals take what the PTRs leave of the budget', async () => {
		index([
			entry('20016861', '2026-10-20'),
			annual('10077643', '2026-05-12'),
			annual('10077644', '2026-05-13', { last: 'McGuire', first: 'John', stateDst: 'VA05' })
		]);
		const report = await ingest({ now: NOW, limit: 2 });
		expect(report.read).toEqual(['H-20016861']);
		expect(report.annuals.read).toEqual(['H-10077643']);
		expect(report.annuals.backlog).toBe(1);
		// Something is left to read in last year's index, so its validators are not kept.
		expect((await store.ledger())!.indexes).toEqual({ '2026': STAMP });

		const next = await ingest({ now: NOW, limit: 2 });
		expect(next.annuals).toMatchObject({ read: ['H-10077644'], backlog: 0 });
		expect((await store.member('M001239'))?.filings).toHaveLength(1);
		expect((await store.member('M001239'))?.holdings?.docId).toBe('10077644');
	});

	it('a paper annual is stored as its link, never read; an unmatched filer\'s is not read at all', async () => {
		index([annual('9116162', '2026-05-14'), annual('10077650', '2026-05-14', { last: 'Nobody', stateDst: 'ZZ01' })]);
		const report = await ingest({ now: NOW });
		expect(report.annuals).toMatchObject({ paper: ['H-9116162'], unmatched: 1, read: [] });
		expect(clerk.annualItems).not.toHaveBeenCalled();
		const holdings = (await store.member('A000370'))?.holdings;
		expect(holdings).toMatchObject({ state: 'paper', url: expect.stringMatching(/financial-pdfs\/2025\/9116162\.pdf$/) });
		expect(holdings?.assets).toBeUndefined();
	});

	it('a 5xx stays out of the ledger; a 404 is pending for seven days, then stored missing', async () => {
		index([annual('10077643', '2026-05-12')]);
		clerk.annualItems.mockRejectedValue(new UpstreamError('house-clerk', 503, 'house-clerk 503'));
		const failed = await ingest({ now: NOW });
		expect(failed.annuals.failed).toEqual([{ id: 'H-10077643', status: 503, error: 'house-clerk 503' }]);
		expect((await store.ledger())!.annuals).toEqual({});
		expect(await store.member('A000370')).toBeNull();

		clerk.annualItems.mockRejectedValue(new UpstreamError('house-clerk', 404, 'house-clerk 404'));
		const first = await ingest({ now: NOW });
		expect(first.annuals.pending).toEqual(['H-10077643']);
		expect((await store.ledger())!.annuals['10077643']).toEqual({
			filed: '2026-05-12',
			member: 'A000370',
			year: 2025,
			state: 'pending',
			since: '2026-11-01'
		});
		const seven = await ingest({ now: NOW + 7 * 86_400_000 });
		expect(seven.annuals.missing).toEqual(['H-10077643']);
		expect((await store.member('A000370'))?.holdings).toMatchObject({ state: 'missing', missingSince: '2026-11-01' });
	});
});
