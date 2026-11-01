/**
 * The House's periodic transaction reports, collected: one scheduled run
 * reads the filings the store does not have yet and keeps what it found.
 *
 * Called by `POST /api/ingest/politicians` (`deploy/collect-politicians.sh`,
 * twice a day) and by nothing else; the read side is a later phase. Why
 * stored rather than fetched, the documents and their rules are in
 * `domain/congressArchive.ts`; the run is `design/politicians.md`, section 8.
 *
 * ## A run
 *
 * 1. A conditional GET of this year's index — and last year's from January to
 *    June, where the annual reports and December's late PTRs sit. A `304` on
 *    every index ends the run there: one request, and one write — the
 *    ledger's heartbeat (`checkedAt`), which every run that reads the index
 *    leaves, so the feed can tell a quiet week from a stopped scheduler. The ledger
 *    keeps an index's validators (`ETag`, `Last-Modified`) only once nothing
 *    in it is left to read, so a run with a backlog is followed by one that
 *    reads the index again.
 * 2. Diff the `P` filings inside retention against the ledger, and take at
 *    most forty, oldest filing date first (`planRun`). The six-month backfill
 *    is nothing but this, run until the backlog is empty.
 * 3. Read each: an electronic filing's PDF through the Clerk's gate (two in
 *    flight, two starts a second), parsed by `domain/houseReport.ts`; a paper
 *    one (`isElectronicPtr` false) is stored `paper: true` without a request —
 *    never transcribed, and its page count is not known without the scan.
 * 4. Resolve the member (`matchHouseFiler` — no match is kept as filed, with
 *    no member) and each row's symbol (section 7, `linkSymbol`).
 * 5. Rebuild the member-years, then the months and members the run touched,
 *    which applies the amendments; write the filings, then the packs, then
 *    the ledger last.
 *
 * ## What a failure does
 *
 * A failed read is never stored as an absent one. The House roster and the
 * SEC's ticker map are what "no member" and "no symbol" are measured against,
 * so if either cannot be read the run fails with its status before a PDF is
 * asked for — a filing stored unmatched because the roster was down would say
 * something false for six months. A PDF that answers 5xx, times out or is
 * refused stays out of the ledger and is asked for again next run. One that
 * answers 404 is remembered (`pending`) and, after seven days of 404s,
 * stored as `missing`: listed with its link, never dropped.
 *
 * Runs are single-flight in the process: a second request while one runs
 * waits for it and gets its report.
 */

import {
	READS_PER_RUN,
	MISSING_AFTER_DAYS,
	daysBetween,
	docBytes,
	emptyLedger,
	expiryOf,
	filingId,
	fits,
	linkSymbol,
	monthOf,
	nextLedger,
	packMemberYear,
	packMonth,
	packMember,
	planRun,
	rebuildMember,
	rebuildMemberYear,
	rebuildMonth,
	rowsOf,
	tradeYearOf,
	type CongressLedger,
	type FiledAs,
	type Mark,
	type MemberDoc,
	type MemberYearPack,
	type MonthPack,
	type StoredFiling,
	type StoredRow
} from '$lib/domain/congressArchive';
import { matchHouseFiler, type HouseRoster } from '$lib/domain/congressMembers';
import { readHousePtr } from '$lib/domain/houseReport';
import { isElectronicPtr } from '$lib/domain/congress';
import { congressHistory } from './history/drivers';
import { UpstreamError } from './http';
import { houseMembers } from './sources/congressMembers';
import { houseIndex, ptrItems, ptrUrl, type HouseIndexEntry } from './sources/houseClerk';
import { filers } from './sources/sec';

/** PDFs read at once; the Clerk's gate admits two. */
const PARALLEL = 2;

export interface IndexReport {
	year: number;
	/** `read`: a 200 and its entries; `not-modified`: a 304; `absent`: a 404, no index for that year yet. */
	status: 'read' | 'not-modified' | 'absent' | 'failed';
	entries?: number;
	unreadable?: number;
	error?: string;
}

export interface CongressIngestReport {
	chamber: 'house';
	/** `not-modified`: every index answered 304, nothing written. */
	status: 'not-modified' | 'nothing-new' | 'stored';
	indexes: IndexReport[];
	/** `P` filings inside retention in the indexes read. */
	candidates: number;
	/** Of those, not yet stored, after this run. */
	backlog: number;
	/** Electronic filings read in full, partly read (with the self-check), on paper, recorded missing. */
	read: string[];
	partial: { id: string; expected: number; read: number }[];
	paper: string[];
	missing: string[];
	/** Not stored — asked for again next run. */
	failed: { id: string; status: number; error: string }[];
	/** 404s not yet seven days old. */
	pending: string[];
	/** Filings whose filer is no current member, as filed. */
	unmatched: { id: string; filer: string; seat?: string }[];
	/** Tickers section 7 refused to link, once each. */
	unlinked: { ticker: string; reason: 'not-listed' | 'name-disagrees'; asset: string; title?: string }[];
	rows: number;
	writes: { filings: number; memberYears: number; months: number; members: number; ledger: number };
	/** The largest document written this run. */
	largest?: { path: string; bytes: number };
	/** Requests to the Clerk: index reads and PDFs. The roster and the SEC map are cached reads. */
	requests: number;
	ms: number;
	store: string;
	durable: boolean;
}

const isoToday = (now: number) => new Date(now).toISOString().slice(0, 10);

/** The status an error carries, as the route will answer it. */
const statusOf = (e: unknown) => (e instanceof UpstreamError ? e.status : 500);
const wordsOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function filedAs(e: HouseIndexEntry): FiledAs {
	const f: FiledAs = { last: e.last };
	if (e.first) f.first = e.first;
	if (e.prefix) f.prefix = e.prefix;
	if (e.suffix) f.suffix = e.suffix;
	if (e.stateDst) f.seat = e.stateDst;
	return f;
}

function memberOf(roster: HouseRoster, e: HouseIndexEntry): string | undefined {
	if (!e.stateDst) return undefined;
	return matchHouseFiler(roster, { last: e.last, first: e.first, seat: e.stateDst });
}

/** Whether a run changed the ledger's contents — what `updatedAt` records, apart from the heartbeat. */
const changedFrom = (a: CongressLedger, b: CongressLedger) =>
	JSON.stringify({ ...a, updatedAt: 0, checkedAt: 0 }) !== JSON.stringify({ ...b, updatedAt: 0, checkedAt: 0 });

let running: Promise<CongressIngestReport> | undefined;

/** One run. See the module docblock. `limit` caps the PDFs read, at most forty. */
export function ingest(options: { limit?: number; now?: number } = {}): Promise<CongressIngestReport> {
	running ??= run(options).finally(() => {
		running = undefined;
	});
	return running;
}

async function run({ limit = READS_PER_RUN, now = Date.now() }: { limit?: number; now?: number }): Promise<CongressIngestReport> {
	const began = Date.now();
	const store = congressHistory();
	const today = isoToday(now);
	const ledger: CongressLedger = (await store.ledger()) ?? emptyLedger();
	let requests = 0;

	const report: CongressIngestReport = {
		chamber: 'house',
		status: 'nothing-new',
		indexes: [],
		candidates: 0,
		backlog: 0,
		read: [],
		partial: [],
		paper: [],
		missing: [],
		failed: [],
		pending: [],
		unmatched: [],
		unlinked: [],
		rows: 0,
		writes: { filings: 0, memberYears: 0, months: 0, members: 0, ledger: 0 },
		requests: 0,
		ms: 0,
		store: store.name,
		durable: store.durable
	};
	const done = () => ({ ...report, requests, ms: Date.now() - began });

	/* 1. The indexes. */
	const year = Number(today.slice(0, 4));
	const years = Number(today.slice(5, 7)) <= 6 ? [year, year - 1] : [year];
	const entries: HouseIndexEntry[] = [];
	const indexes: { year: number; etag?: string; lastModified?: string; notModified: boolean; entries: HouseIndexEntry[] }[] = [];
	let firstFailure: unknown;
	for (const y of years) {
		requests++;
		try {
			const answer = await houseIndex(y, ledger.indexes[String(y)]);
			if (answer.notModified) {
				report.indexes.push({ year: y, status: 'not-modified' });
				indexes.push({ year: y, notModified: true, entries: [] });
				continue;
			}
			report.indexes.push({ year: y, status: 'read', entries: answer.entries.length, unreadable: answer.unreadable });
			indexes.push({
				year: y,
				etag: answer.etag,
				lastModified: answer.lastModified,
				notModified: false,
				entries: answer.entries
			});
			entries.push(...answer.entries);
		} catch (e) {
			// No index for a year yet — the first days of January — is a fact, not a failure.
			if (statusOf(e) === 404) {
				report.indexes.push({ year: y, status: 'absent' });
				indexes.push({ year: y, notModified: false, entries: [] });
				continue;
			}
			firstFailure ??= e;
			report.indexes.push({ year: y, status: 'failed', error: wordsOf(e) });
		}
	}
	if (report.indexes.every((i) => i.status === 'failed')) throw firstFailure;
	if (report.indexes.every((i) => i.status === 'not-modified')) {
		// Nothing to read, but the run happened: the heartbeat is the one write.
		await store.putLedger({ ...ledger, checkedAt: now });
		report.writes.ledger = 1;
		return { ...done(), status: 'not-modified' };
	}

	/* 2. The plan. */
	const plan = planRun(entries, ledger, today, Math.min(limit, READS_PER_RUN));
	report.candidates = plan.candidates;
	report.backlog = plan.todo.length + plan.backlog;

	/** Writes the ledger, with the heartbeat, and counts what is left to read. */
	const finishLedger = async (
		stored: { docId: string; filed: string }[],
		pending: { docId: string; filed: string; since: string }[],
		attempted: string[]
	) => {
		const after = { ...ledger, read: { ...ledger.read, ...Object.fromEntries(stored.map((s) => [s.docId, s.filed])) } };
		const open = new Set(planRun(entries, after, today, Infinity).todo.map((e) => e.docId));
		const next = nextLedger(
			ledger,
			{
				stored,
				pending,
				attempted,
				indexes: indexes.map((i) => ({
					year: i.year,
					etag: i.etag,
					lastModified: i.lastModified,
					notModified: i.notModified,
					drained: !i.entries.some((e) => open.has(e.docId))
				}))
			},
			today,
			now
		);
		report.backlog = open.size;
		// Every run writes it, changed or not: `checkedAt` is how the feed tells a
		// quiet index from a scheduler that stopped (`lastChecked`).
		await store.putLedger({ ...next, updatedAt: changedFrom(ledger, next) ? now : ledger.updatedAt, checkedAt: now });
		report.writes.ledger = 1;
	};

	if (!plan.todo.length) {
		await finishLedger([], [], []);
		return done();
	}

	/* 3. Who and what a row is measured against — or no run. */
	const [roster, sec] = await Promise.all([houseMembers(), filers()]);
	const titles = new Map(sec.map((f) => [f.symbol.toUpperCase(), f.title]));
	const titleOf = (t: string) => titles.get(t);

	/* 4. Read. */
	const filings: StoredFiling[] = [];
	const pending: { docId: string; filed: string; since: string }[] = [];
	const unlinked = new Map<string, CongressIngestReport['unlinked'][number]>();
	const queue = [...plan.todo];

	const readOne = async (e: HouseIndexEntry): Promise<void> => {
		const base = {
			id: filingId(e.docId),
			chamber: 'house' as const,
			docId: e.docId,
			year: e.year,
			filed: e.filed,
			url: ptrUrl(e.year, e.docId),
			filedAs: filedAs(e),
			storedAt: now,
			expireAt: 0
		};
		const member = memberOf(roster, e);
		const withMember = member ? { ...base, member } : base;

		if (!isElectronicPtr(e.docId)) {
			filings.push({ ...withMember, state: 'paper' });
			return;
		}

		requests++;
		let items;
		try {
			items = await ptrItems(e.year, e.docId);
		} catch (err) {
			if (statusOf(err) === 404) {
				const since = ledger.pending[e.docId]?.since ?? today;
				if (daysBetween(since, today) >= MISSING_AFTER_DAYS) {
					filings.push({ ...withMember, state: 'missing', missingSince: since });
				} else {
					pending.push({ docId: e.docId, filed: e.filed, since });
				}
				return;
			}
			report.failed.push({ id: base.id, status: statusOf(err), error: wordsOf(err) });
			return;
		}

		const ptr = readHousePtr(e.docId, items);
		if (ptr.paper) {
			filings.push({ ...withMember, state: 'paper' });
			return;
		}
		const rows: StoredRow[] = ptr.rows.map((r) => {
			const link = linkSymbol(r, titleOf);
			if (link && 'symbol' in link) return { ...r, symbol: link.symbol };
			if (link && !unlinked.has(link.ticker)) {
				unlinked.set(link.ticker, {
					ticker: link.ticker,
					reason: link.unlinked,
					asset: r.asset,
					...(link.title ? { title: link.title } : {})
				});
			}
			return r;
		});
		filings.push({
			...withMember,
			header: ptr.filer,
			state: ptr.read === ptr.expected ? 'read' : 'partial',
			pages: ptr.pages,
			expected: ptr.expected,
			read: ptr.read,
			rows
		});
	};

	await Promise.all(
		Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
			for (let e = queue.shift(); e; e = queue.shift()) await readOne(e);
		})
	);

	// Oldest first, as planned — the reads finished in whatever order they finished.
	const order = new Map(plan.todo.map((e, i) => [e.docId, i]));
	filings.sort((a, b) => order.get(a.docId)! - order.get(b.docId)!);
	for (const f of filings) {
		f.expireAt = expiryOf(f.filed);
		if (f.state === 'read') report.read.push(f.id);
		if (f.state === 'partial') report.partial.push({ id: f.id, expected: f.expected!, read: f.read! });
		if (f.state === 'paper') report.paper.push(f.id);
		if (f.state === 'missing') report.missing.push(f.id);
		if (!f.member) {
			report.unmatched.push({
				id: f.id,
				filer: [f.filedAs.last, f.filedAs.first].filter(Boolean).join(', '),
				...(f.filedAs.seat ? { seat: f.filedAs.seat } : {})
			});
		}
		report.rows += f.rows?.length ?? 0;
	}
	report.pending = pending.map((p) => filingId(p.docId));
	report.unlinked = [...unlinked.values()];

	/* 5. Packs, from the filings this run touched. */
	const touched = new Set(filings.map((f) => f.id));
	const incoming = filings.flatMap(rowsOf);

	const yearKeys = new Map<string, { member: string; year: number }>();
	for (const r of incoming) {
		if (!r.member) continue;
		const y = tradeYearOf(r);
		yearKeys.set(`${r.member}-${y}`, { member: r.member, year: y });
	}
	const memberYears: MemberYearPack[] = [];
	const marks = new Map<string, Mark | undefined>();
	const months = new Set(filings.map((f) => monthOf(f.filed)));
	for (const { member, year: y } of yearKeys.values()) {
		const prior = await store.memberYear(member, y);
		const { pack, changed } = rebuildMemberYear(prior, member, y, touched, incoming, today, now);
		memberYears.push(pack);
		for (const r of pack.rows) marks.set(`${r.filing}#${r.index}`, r.mark);
		for (const r of changed) months.add(monthOf(r.filed));
	}

	const monthPacks: MonthPack[] = [];
	for (const m of [...months].sort()) {
		monthPacks.push(rebuildMonth(await store.month(m), m, filings, marks, today, now));
	}

	const memberDocs: MemberDoc[] = [];
	const byId = new Map(roster.members.map((e) => [e.member.id, e.member]));
	for (const id of new Set(filings.flatMap((f) => (f.member ? [f.member] : [])))) {
		const identity = byId.get(id);
		if (identity) memberDocs.push(rebuildMember(await store.member(id), identity, filings, today, now));
	}

	/* Sizes, before anything is written. */
	const sized: { path: string; doc: unknown }[] = [
		...filings.map((f) => ({ path: `congressFilings/${f.id}`, doc: f })),
		...memberYears.map((p) => ({ path: `congressMemberYears/${p.member}-${p.year}`, doc: packMemberYear(p) })),
		...monthPacks.map((p) => ({ path: `congressMonths/${p.month}`, doc: packMonth(p) })),
		...memberDocs.map((p) => ({ path: `congressMembers/${p.member.id}`, doc: packMember(p) }))
	];
	for (const s of sized) {
		const bytes = docBytes(s.doc);
		if (!report.largest || bytes > report.largest.bytes) report.largest = { path: s.path, bytes };
		if (!fits(s.doc)) {
			throw new Error(`${s.path} would be ${bytes} bytes, over Firestore's 1 MiB ceiling`);
		}
	}

	/* Filings, then packs, then the ledger — last. */
	if (filings.length) {
		await store.putFilings(filings);
		await store.putPacks({ months: monthPacks, memberYears, members: memberDocs });
		report.status = 'stored';
	}
	report.writes.filings = filings.length;
	report.writes.memberYears = memberYears.length;
	report.writes.months = monthPacks.length;
	report.writes.members = memberDocs.length;

	await finishLedger(
		filings.map((f) => ({ docId: f.docId, filed: f.filed })),
		pending,
		plan.todo.map((e) => e.docId)
	);

	return done();
}
