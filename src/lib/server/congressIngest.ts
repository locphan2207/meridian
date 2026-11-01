/**
 * The House's periodic transaction reports and members' annual reports,
 * collected: one scheduled run reads the filings the store does not have yet
 * and keeps what it found.
 *
 * Called by `POST /api/ingest/politicians` (`deploy/collect-politicians.sh`,
 * twice a day) and by nothing else; the read side is a later phase. Why
 * stored rather than fetched, the documents and their rules are in
 * `domain/congressArchive.ts`; the run is `design/politicians.md`, section 8.
 *
 * ## A run
 *
 * 1. A conditional GET of this year's index and last year's, which holds the
 *    annual reports filed this year and December's late PTRs — and, from
 *    January to June, the year before that, which holds every member's latest
 *    annual until May's arrive. A `304` on
 *    every index ends the run there: one request a year, and one write — the
 *    ledger's heartbeat (`checkedAt`), which every run that reads the index
 *    leaves, so the feed can tell a quiet week from a stopped scheduler. The ledger
 *    keeps an index's validators (`ETag`, `Last-Modified`) only once nothing
 *    in it is left to read, so a run with a backlog is followed by one that
 *    reads the index again.
 * 2. Diff the `P` filings inside retention against the ledger, and take at
 *    most forty, oldest filing date first (`planRun`). The six-month backfill
 *    is nothing but this, run until the backlog is empty. **Annuals take what
 *    is left of the forty**, PTRs first: each current, matched member's latest
 *    annual report or amendment the ledger has not stored (`planAnnuals`,
 *    `domain/congressHoldings.ts`). The May spike — about 430 annuals in two
 *    weeks — drains at up to forty a run, two runs a day, so in about six
 *    days, less whatever the day's PTRs take.
 * 3. Read each: an electronic filing's PDF through the Clerk's gate (two in
 *    flight, two starts a second), parsed by `domain/houseReport.ts` — or, for
 *    an annual, `domain/houseAnnual.ts`; a paper one (`isElectronicPtr` or
 *    `isElectronicAnnual` false) is stored `paper: true` without a request —
 *    never transcribed, and its page count is not known without the scan. An
 *    annual whose PDF turns out not to be a member's annual (a candidate's
 *    amended report, which the index also files as `A`) is recorded as
 *    `other` and the member's next report down is read next run.
 * 4. Resolve the member (`matchHouseFiler` — no match is kept as filed, with
 *    no member) and each row's symbol (section 7, `linkSymbol`).
 * 5. Rebuild the member-years, then the months and members the run touched,
 *    which applies the amendments, and put each annual's holdings on its
 *    member's document (`withHoldings` — never an older report over a newer
 *    one); write the filings, then the packs, then the ledger last.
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
	withHoldings,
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
import {
	holdingRowOf,
	planAnnuals,
	type AnnualEntry,
	type AnnualTodo,
	type StoredHoldings
} from '$lib/domain/congressHoldings';
import { matchHouseFiler, type HouseRoster } from '$lib/domain/congressMembers';
import { isElectronicAnnual, readHouseAnnual } from '$lib/domain/houseAnnual';
import { readHousePtr } from '$lib/domain/houseReport';
import { isElectronicPtr } from '$lib/domain/congress';
import { congressHistory } from './history/drivers';
import { UpstreamError } from './http';
import { houseMembers } from './sources/congressMembers';
import { annualItems, annualUrl, houseIndex, ptrItems, ptrUrl, type HouseIndexEntry } from './sources/houseClerk';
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
	/** Annual reports, read into members' holdings. */
	annuals: AnnualsReport;
	writes: { filings: number; memberYears: number; months: number; members: number; ledger: number };
	/** The largest document written this run. */
	largest?: { path: string; bytes: number };
	/** Requests to the Clerk: index reads and PDFs. The roster and the SEC map are cached reads. */
	requests: number;
	ms: number;
	store: string;
	durable: boolean;
}

export interface AnnualsReport {
	/** Current members with an annual report in the indexes read. */
	members: number;
	/** Annual reports and amendments whose filer is no current member — not read. */
	unmatched: number;
	/** Members whose latest report is not stored yet, after this run. */
	backlog: number;
	read: string[];
	partial: { id: string; expected: number; read: number }[];
	paper: string[];
	missing: string[];
	/** Not a member's annual after all — a candidate's report filed as `A`. Not read again. */
	other: string[];
	pending: string[];
	failed: { id: string; status: number; error: string }[];
	/** Assets stored, and of those, assets with a field the reader could not fill. */
	assets: number;
	unread: number;
	/** The largest member document written with holdings this run — the one holdings can grow. */
	largest?: { path: string; bytes: number };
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
		annuals: {
			members: 0,
			unmatched: 0,
			backlog: 0,
			read: [],
			partial: [],
			paper: [],
			missing: [],
			other: [],
			pending: [],
			failed: [],
			assets: 0,
			unread: 0
		},
		writes: { filings: 0, memberYears: 0, months: 0, members: 0, ledger: 0 },
		requests: 0,
		ms: 0,
		store: store.name,
		durable: store.durable
	};
	const done = () => ({ ...report, requests, ms: Date.now() - began });

	/* 1. The indexes. */
	const year = Number(today.slice(0, 4));
	const years = Number(today.slice(5, 7)) <= 6 ? [year, year - 1, year - 2] : [year, year - 1];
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

	/* 2. The plan: PTRs first, then annuals with what is left of the forty. */
	const budget = Math.min(limit, READS_PER_RUN);
	const plan = planRun(entries, ledger, today, budget);
	report.candidates = plan.candidates;
	report.backlog = plan.todo.length + plan.backlog;
	const hasAnnuals = entries.some((e) => e.filingType === 'O' || e.filingType === 'A');

	/*
	 * 3. Who and what a row is measured against — or no run. The roster plans the annuals as
	 *    well as matching filers, so it is read whenever there is either; the SEC's map only
	 *    when something will be read, so an idle run does not fail on a map it never needed.
	 */
	const roster: HouseRoster | undefined = plan.todo.length || hasAnnuals ? await houseMembers() : undefined;
	const matched = (e: HouseIndexEntry) => (roster ? memberOf(roster, e) : undefined);
	const annualPlan = planAnnuals(entries, ledger.annuals, matched, today, budget - plan.todo.length);
	report.annuals.members = annualPlan.members;
	report.annuals.unmatched = annualPlan.unmatched;
	report.annuals.backlog = annualPlan.todo.length + annualPlan.backlog;
	let titleOf: (ticker: string) => string | undefined = () => undefined;
	if (plan.todo.length || annualPlan.todo.length) {
		const titles = new Map((await filers()).map((f) => [f.symbol.toUpperCase(), f.title]));
		titleOf = (t) => titles.get(t);
	}

	/** Writes the ledger, with the heartbeat, and counts what is left to read. */
	const finishLedger = async (
		stored: { docId: string; filed: string }[],
		pending: { docId: string; filed: string; since: string }[],
		attempted: string[],
		annuals: { docId: string; entry: AnnualEntry }[]
	) => {
		const after = { ...ledger, read: { ...ledger.read, ...Object.fromEntries(stored.map((s) => [s.docId, s.filed])) } };
		const open = new Set(planRun(entries, after, today, Infinity).todo.map((e) => e.docId));
		const settled = { ...ledger.annuals, ...Object.fromEntries(annuals.map((a) => [a.docId, a.entry])) };
		const openAnnuals = planAnnuals(entries, settled, matched, today, Infinity).todo;
		for (const t of openAnnuals) open.add(t.entry.docId);
		const next = nextLedger(
			ledger,
			{
				stored,
				pending,
				attempted,
				annuals,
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
		report.backlog = open.size - openAnnuals.length;
		report.annuals.backlog = openAnnuals.length;
		// Every run writes it, changed or not: `checkedAt` is how the feed tells a
		// quiet index from a scheduler that stopped (`lastChecked`).
		await store.putLedger({ ...next, updatedAt: changedFrom(ledger, next) ? now : ledger.updatedAt, checkedAt: now });
		report.writes.ledger = 1;
	};

	if (!plan.todo.length && !annualPlan.todo.length) {
		await finishLedger([], [], [], []);
		return done();
	}
	if (!roster) throw new Error('house roster not read');
	const byId = new Map(roster.members.map((e) => [e.member.id, e.member]));

	/* 4. Read. */
	const filings: StoredFiling[] = [];
	const pending: { docId: string; filed: string; since: string }[] = [];
	const unlinked = new Map<string, CongressIngestReport['unlinked'][number]>();
	const holdings: { member: string; holdings: StoredHoldings }[] = [];
	const outcomes: { docId: string; entry: AnnualEntry }[] = [];

	/** The symbol a row links to, by section 7's rule, with each refusal noted once for the report. */
	const symbolOf = (r: { asset: string; assetType?: string; ticker?: string }): string | undefined => {
		const link = linkSymbol(r, titleOf);
		if (link && 'symbol' in link) return link.symbol;
		if (link && !unlinked.has(link.ticker)) {
			unlinked.set(link.ticker, {
				ticker: link.ticker,
				reason: link.unlinked,
				asset: r.asset,
				...(link.title ? { title: link.title } : {})
			});
		}
		return undefined;
	};

	const readOne = async (e: HouseIndexEntry): Promise<void> => {
		const member = memberOf(roster, e);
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
			const symbol = symbolOf(r);
			return symbol ? { ...r, symbol } : r;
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

	const readAnnual = async ({ entry: e, member, amends }: AnnualTodo<HouseIndexEntry>): Promise<void> => {
		const id = filingId(e.docId);
		const base: StoredHoldings = {
			id,
			docId: e.docId,
			year: e.year,
			filed: e.filed,
			url: annualUrl(e.year, e.docId),
			kind: e.filingType === 'A' ? 'amendment' : 'annual',
			...(amends ? { amends } : {}),
			state: 'paper',
			storedAt: now
		};
		const entry = (state: AnnualEntry['state'], since?: string): AnnualEntry => ({
			filed: e.filed,
			member,
			year: e.year,
			state,
			...(since ? { since } : {})
		});

		if (!isElectronicAnnual(e.docId)) {
			holdings.push({ member, holdings: base });
			return;
		}
		requests++;
		let items;
		try {
			items = await annualItems(e.year, e.docId);
		} catch (err) {
			if (statusOf(err) === 404) {
				const prior = ledger.annuals[e.docId];
				const since = prior?.state === 'pending' && prior.since ? prior.since : today;
				if (daysBetween(since, today) >= MISSING_AFTER_DAYS) {
					holdings.push({ member, holdings: { ...base, state: 'missing', missingSince: since } });
				} else {
					outcomes.push({ docId: e.docId, entry: entry('pending', since) });
					report.annuals.pending.push(id);
				}
				return;
			}
			report.annuals.failed.push({ id, status: statusOf(err), error: wordsOf(err) });
			return;
		}

		const annual = readHouseAnnual(e.docId, items);
		if (annual.paper) {
			holdings.push({ member, holdings: base });
			return;
		}
		if (annual.header.kind === 'other') {
			outcomes.push({ docId: e.docId, entry: entry('other') });
			report.annuals.other.push(id);
			return;
		}
		// No table and no "None disclosed." is nothing known, never "holds nothing".
		const complete = annual.read === annual.expected && annual.scheduleA !== 'not-found';
		holdings.push({
			member,
			holdings: {
				...base,
				state: complete ? 'read' : 'partial',
				pages: annual.pages,
				scheduleA: annual.scheduleA,
				expected: annual.expected,
				read: annual.read,
				assets: annual.assets.map((a) => holdingRowOf(a, symbolOf(a)))
			}
		});
	};

	// PTRs first, then annuals, through one pair of workers at the Clerk's gate.
	const queue: (() => Promise<void>)[] = [
		...plan.todo.map((e) => () => readOne(e)),
		...annualPlan.todo.map((t) => () => readAnnual(t))
	];
	await Promise.all(
		Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
			for (let task = queue.shift(); task; task = queue.shift()) await task();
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

	const memberDocs = new Map<string, MemberDoc>();
	for (const id of new Set(filings.flatMap((f) => (f.member ? [f.member] : [])))) {
		const identity = byId.get(id);
		if (identity) memberDocs.set(id, rebuildMember(await store.member(id), identity, filings, today, now));
	}

	/* Holdings, onto the members' documents — the ones just rebuilt, or as stored. */
	const annualOrder = new Map(annualPlan.todo.map((t, i) => [t.entry.docId, i]));
	holdings.sort((a, b) => annualOrder.get(a.holdings.docId)! - annualOrder.get(b.holdings.docId)!);
	for (const { member, holdings: h } of holdings) {
		const identity = byId.get(member);
		const prior = memberDocs.get(member) ?? (await store.member(member));
		const doc = identity ? withHoldings(prior, identity, h, today, now) : null;
		const outcome: AnnualEntry = { filed: h.filed, member, year: h.year, state: doc ? 'stored' : 'other' };
		outcomes.push({ docId: h.docId, entry: outcome });
		if (!doc) {
			// A newer report is already on the document: this one is superseded, never written over it.
			report.annuals.other.push(h.id);
			continue;
		}
		memberDocs.set(member, doc);
		if (h.state === 'read') report.annuals.read.push(h.id);
		if (h.state === 'partial') report.annuals.partial.push({ id: h.id, expected: h.expected ?? 0, read: h.read ?? 0 });
		if (h.state === 'paper') report.annuals.paper.push(h.id);
		if (h.state === 'missing') report.annuals.missing.push(h.id);
		report.annuals.assets += h.assets?.length ?? 0;
		report.annuals.unread += h.assets?.filter((a) => a.unread).length ?? 0;
	}
	report.unlinked = [...unlinked.values()];

	/* Sizes, before anything is written. */
	const sized: { path: string; doc: unknown }[] = [
		...filings.map((f) => ({ path: `congressFilings/${f.id}`, doc: f })),
		...memberYears.map((p) => ({ path: `congressMemberYears/${p.member}-${p.year}`, doc: packMemberYear(p) })),
		...monthPacks.map((p) => ({ path: `congressMonths/${p.month}`, doc: packMonth(p) })),
		...[...memberDocs.values()].map((p) => ({ path: `congressMembers/${p.member.id}`, doc: packMember(p) }))
	];
	for (const s of sized) {
		const bytes = docBytes(s.doc);
		if (!report.largest || bytes > report.largest.bytes) report.largest = { path: s.path, bytes };
		const held = s.path.startsWith('congressMembers/') && (s.doc as { holdings?: unknown }).holdings;
		if (held && (!report.annuals.largest || bytes > report.annuals.largest.bytes)) {
			report.annuals.largest = { path: s.path, bytes };
		}
		if (!fits(s.doc)) {
			throw new Error(`${s.path} would be ${bytes} bytes, over Firestore's 1 MiB ceiling`);
		}
	}

	/* Filings, then packs, then the ledger — last. */
	if (filings.length) await store.putFilings(filings);
	if (filings.length || memberDocs.size) {
		await store.putPacks({ months: monthPacks, memberYears, members: [...memberDocs.values()] });
		report.status = 'stored';
	}
	report.writes.filings = filings.length;
	report.writes.memberYears = memberYears.length;
	report.writes.months = monthPacks.length;
	report.writes.members = memberDocs.size;

	await finishLedger(
		filings.map((f) => ({ docId: f.docId, filed: f.filed })),
		pending,
		plan.todo.map((e) => e.docId),
		outcomes
	);

	return done();
}
