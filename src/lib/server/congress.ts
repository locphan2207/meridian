/**
 * The Politicians feed, composed: the stored House filings for one window,
 * the members they name, and each chamber's standing.
 *
 * Called by `GET /api/politicians` alone. The filings were read and packed
 * at ingest (`congressIngest.ts`, `domain/congressArchive.ts`); this reads
 * the month packs a window needs — four at most, for 90 days — and never a
 * filing. Everything it decides is in `domain/congressFeed.ts`.
 *
 * ## Three reads, settled apart
 *
 * - **The ledger**, for the House's standing: absent before any run, failed
 *   when the collection's heartbeat is more than three days old.
 * - **The month packs**, the rows. The ledger and the packs are one store, so
 *   either failing fails the House — in the store's own words — and the
 *   Senate is untouched by it.
 * - **The House roster**, for who a member is: name, party, seat. It is the
 *   Clerk's own list, cached six hours by `sources/congressMembers.ts`. If it
 *   fails the rows still stand, each with its bioguide ID and the filer's name
 *   as filed, and no party is guessed; the response is held a minute instead
 *   of five so the identities come back soon.
 *
 * The Senate is `absent`: the eFD site's firewall refused the agreement step
 * from a cloud address and again from production (`design/politicians.md`,
 * section 11), so nothing is collected, and the chamber says so rather than drawing an empty table.
 *
 * ## Cadence
 *
 * Each read is held ten minutes in `cache.ts`, so windows share their months
 * and a reader switching 14D to 90D costs at most three more reads. The
 * collection runs twice a day; ten minutes is far inside that, and the route
 * answers five minutes at the edge — the shorter of the two, as everywhere.
 */

import type { ApiChamberState, ApiCongressMember, ApiMemberPart, ApiPolitician, ApiPoliticians } from '$lib/data/api';
import type { FeedWindow } from '$lib/domain/congress';
import {
	retentionCutoff,
	type CongressLedger,
	type FilingEntry,
	type MemberDoc,
	type MemberYearPack,
	type MonthPack
} from '$lib/domain/congressArchive';
import {
	SENATE_ABSENT,
	chamberFailed,
	houseState,
	memberOf,
	monthsOf,
	tradesOf,
	windowSince
} from '$lib/domain/congressFeed';
import { filingOf, holdingsOf, memberTradesOf, memberYearsOf } from '$lib/domain/congressMember';
import type { HouseRoster } from '$lib/domain/congressMembers';
import { easternDate } from '$lib/domain/extendedBasis';
import { cached } from './cache';
import { congressHistory } from './history/drivers';
import { UpstreamError } from './http';
import { houseMembers } from './sources/congressMembers';
import { ptrUrl } from './sources/houseClerk';

const TEN_MINUTES = 10 * 60_000;

export interface PoliticiansView {
	view: ApiPoliticians;
	/** Whether a read failed, so the route holds the answer briefly. */
	degraded: boolean;
}

const wordsOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const statusOf = (e: unknown) => (e instanceof UpstreamError ? (e.status === 0 ? 502 : e.status) : undefined);

export async function politicians(window: FeedWindow, now = Date.now()): Promise<PoliticiansView> {
	const store = congressHistory();
	const today = easternDate(new Date(now));
	const since = windowSince(today, window);
	const months = monthsOf(since, today);

	const [stored, roster] = await Promise.allSettled([
		Promise.all([
			cached<CongressLedger | null>(`congress:${store.name}:ledger`, { ttl: TEN_MINUTES }, () => store.ledger()),
			Promise.all(
				months.map((m) =>
					cached<MonthPack | null>(`congress:${store.name}:month:${m}`, { ttl: TEN_MINUTES }, () => store.month(m))
				)
			)
		]),
		houseMembers()
	]);

	let house: ApiChamberState;
	let trades: ApiPoliticians['trades'] = [];
	if (stored.status === 'fulfilled') {
		const [ledger, packs] = stored.value;
		house = houseState(ledger, now);
		trades = tradesOf(packs, since, today, (e) => ptrUrl(e.year, e.id.replace(/^H-/, '')));
	} else {
		console.error('[meridian] congressional store read failed:', stored.reason);
		house = chamberFailed(wordsOf(stored.reason), statusOf(stored.reason));
	}

	const members: Record<string, ApiCongressMember> = {};
	if (roster.status === 'fulfilled') {
		const byId = new Map((roster.value as HouseRoster).members.map((e) => [e.member.id, e.member]));
		for (const t of trades) {
			const m = t.member ? byId.get(t.member) : undefined;
			if (m) members[m.id] = memberOf(m);
		}
	} else if (trades.length) {
		console.error('[meridian] House roster read failed; trades drawn without identities:', roster.reason);
	}

	return {
		view: {
			window,
			today,
			since,
			trades,
			members,
			chambers: { house, senate: SENATE_ABSENT },
			durable: store.durable,
			at: now
		},
		degraded: stored.status === 'rejected' || (roster.status === 'rejected' && trades.length > 0)
	};
}

/* ---- One member ------------------------------------------------------------ */

export interface PoliticianView {
	view: ApiPolitician;
	degraded: boolean;
}

const ledgerOf = (store: ReturnType<typeof congressHistory>) =>
	cached<CongressLedger | null>(`congress:${store.name}:ledger`, { ttl: TEN_MINUTES }, () => store.ledger());

const failedPart = (e: unknown): ApiMemberPart => {
	const status = statusOf(e);
	return status === undefined ? { state: 'failed', message: wordsOf(e) } : { state: 'failed', message: wordsOf(e), status };
};

/**
 * The member page, composed: who the member is, their six months of trades,
 * the filings behind them and their latest annual report's holdings.
 *
 * Called by `GET /api/politicians/[member]` alone. `null` is "no member
 * page": the ID is no sitting member of the House on the Clerk's own list
 * (owner's decision: a former member is shown in the feed as filed, with no
 * page). Four reads, settled apart:
 *
 * - **The House roster**, for identity and for that decision. If it fails,
 *   the member document's stored identity stands in — it was the roster's,
 *   as of the last run — and the answer is held a minute; with neither, the
 *   roster's failure is the answer, because "no such member" cannot be told
 *   from "the list did not answer".
 * - **The member-year packs** for the trade years the six months can reach
 *   (`memberYearsOf`): the transactions. One failing fails `transactions`
 *   alone.
 * - **The member document**: the filing list (paper included) and the
 *   holdings. Failing fails `record` alone; the trades still stand, each
 *   linking its PDF by its filing year.
 * - **The ledger**, for the House's standing, as on the feed.
 *
 * Ten minutes per read in `cache.ts`, as the feed's, so a reader moving
 * between the feed and member pages shares the ledger; five at the edge.
 */
export async function politician(id: string, now = Date.now()): Promise<PoliticianView | null> {
	const store = congressHistory();
	const today = easternDate(new Date(now));
	const since = retentionCutoff(today);

	const [roster, doc, years, ledger] = await Promise.allSettled([
		houseMembers(),
		cached<MemberDoc | null>(`congress:${store.name}:member:${id}`, { ttl: TEN_MINUTES }, () => store.member(id)),
		Promise.all(
			memberYearsOf(since, today).map((y) =>
				cached<MemberYearPack | null>(`congress:${store.name}:memberYear:${id}-${y}`, { ttl: TEN_MINUTES }, () =>
					store.memberYear(id, y)
				)
			)
		),
		ledgerOf(store)
	]);

	let member: ApiCongressMember;
	if (roster.status === 'fulfilled') {
		const entry = (roster.value as HouseRoster).members.find((e) => e.member.id === id);
		if (!entry) return null;
		member = memberOf(entry.member);
	} else if (doc.status === 'fulfilled' && doc.value) {
		console.error('[meridian] House roster read failed; member page drawn from the stored identity:', roster.reason);
		member = memberOf(doc.value.member);
	} else {
		throw roster.reason;
	}

	const house =
		ledger.status === 'fulfilled' ? houseState(ledger.value, now) : chamberFailed(wordsOf(ledger.reason), statusOf(ledger.reason));
	// Absent is "nothing has run": no ledger, and nothing stored for the member
	// either — a ledger read held in the cache from before the first run must
	// not hide documents that run wrote.
	const nothing =
		ledger.status === 'fulfilled' &&
		!ledger.value &&
		!(doc.status === 'fulfilled' && doc.value) &&
		!(years.status === 'fulfilled' && years.value.some(Boolean));
	const stored: ApiMemberPart = nothing ? { state: 'absent', message: 'Nothing has been collected yet.' } : { state: 'ok' };

	const entries = new Map<string, FilingEntry>();
	const view: ApiPolitician = {
		member,
		today,
		since,
		trades: [],
		transactions: stored,
		filings: [],
		record: stored,
		house,
		durable: store.durable,
		at: now
	};
	const urlOf = (e: FilingEntry) => ptrUrl(e.year, e.id.replace(/^H-/, ''));

	if (doc.status === 'fulfilled') {
		const filings = (doc.value?.filings ?? []).filter((e) => e.filed >= since && e.filed <= today);
		for (const e of filings) entries.set(e.id, e);
		view.filings = filings.map((e) => filingOf(e, urlOf(e)));
		if (doc.value?.holdings) view.holdings = holdingsOf(doc.value.holdings);
	} else {
		console.error(`[meridian] congressional member ${id} read failed:`, doc.reason);
		view.record = failedPart(doc.reason);
	}

	if (years.status === 'fulfilled') {
		view.trades = memberTradesOf(years.value, member, entries, since, today, urlOf);
	} else {
		console.error(`[meridian] congressional member-years of ${id} read failed:`, years.reason);
		view.transactions = failedPart(years.reason);
	}

	return {
		view,
		degraded:
			roster.status === 'rejected' ||
			doc.status === 'rejected' ||
			years.status === 'rejected' ||
			ledger.status === 'rejected'
	};
}
