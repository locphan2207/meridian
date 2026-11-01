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
 * from a cloud address (`design/politicians.md`, section 11), so nothing is
 * collected yet, and the chamber says so rather than drawing an empty table.
 *
 * ## Cadence
 *
 * Each read is held ten minutes in `cache.ts`, so windows share their months
 * and a reader switching 14D to 90D costs at most three more reads. The
 * collection runs twice a day; ten minutes is far inside that, and the route
 * answers five minutes at the edge — the shorter of the two, as everywhere.
 */

import type { ApiChamberState, ApiCongressMember, ApiPoliticians } from '$lib/data/api';
import type { FeedWindow } from '$lib/domain/congress';
import type { CongressLedger, MonthPack } from '$lib/domain/congressArchive';
import {
	SENATE_ABSENT,
	chamberFailed,
	houseState,
	memberOf,
	monthsOf,
	tradesOf,
	windowSince
} from '$lib/domain/congressFeed';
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
