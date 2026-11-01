/**
 * The members of Congress and their portraits — three reads, each from the
 * upstream that publishes the fact.
 *
 * - **The House**: the Clerk's `MemberData.xml`, ~550 KB, the chamber's own
 *   list of who holds each seat (`domain/congressMembers.ts` reads it).
 * - **The Senate**: `senators_cfm.xml`, ~50 KB, the Senate's own 100 rows.
 * - **Portraits**: one SPARQL query to Wikidata for every current member's
 *   bioguide ID (P1157) and its image statements (P18), with rank and dating
 *   qualifiers so `domain/profile.ts`'s rule can choose among several. The
 *   bytes are read later, by the portrait route, through `sources/commons.ts`
 *   exactly as a logo is. Wikidata is never asked who sits where.
 *
 * The query names ~540 IDs, about 12 KB as a URL, which the query service
 * refuses with a 431; it goes as a form `POST`, which the service documents
 * as the same read. Measured on 1 November 2026: 539 IDs, 539 entities, all
 * with at least one image, in about three seconds.
 *
 * ## Cadence
 *
 * Membership changes a few times a year — a resignation, a special election —
 * and the Clerk dates its list (1 October 2026 when read). Six hours, served
 * stale for a day while a refresh runs, and a failure is never cached: the
 * cache keeps the last good list if it has one, and otherwise the failure
 * reaches the caller with its status. Portraits change when an editor uploads
 * one: a day. Neither host is gated beyond the default cap — each is asked
 * about once every six hours.
 */

import { createHash } from 'node:crypto';
import {
	parseHouseMembers,
	parseSenators,
	portraitsOf,
	type HouseRoster,
	type SenateRoster
} from '$lib/domain/congressMembers';
import type { LogoFile, SparqlResults } from '$lib/domain/profile';
import { cached } from '../cache';
import { upstream, UpstreamError } from '../http';
import { secUserAgent } from './sec';

const HOUSE_URL = 'https://clerk.house.gov/xml/lists/MemberData.xml';
const SENATE_URL = 'https://www.senate.gov/general/contact_information/senators_cfm.xml';
const SPARQL = 'https://query.wikidata.org/sparql';

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const ROSTER = { ttl: 6 * HOUR_MS, staleWhileRevalidate: DAY_MS };

/** A list that parses to nothing is a page that changed shape, not an empty Congress. */
function nonEmpty<T extends { members: unknown[] }>(source: string, roster: T): T {
	if (!roster.members.length) throw new UpstreamError(source, 502, `${source} list had no members`);
	return roster;
}

export async function houseMembers(): Promise<HouseRoster> {
	return cached('clerk:members', ROSTER, async () =>
		nonEmpty(
			'house clerk',
			parseHouseMembers(await upstream<string>(HOUSE_URL, { source: 'house clerk', accept: 'text' }))
		)
	);
}

export async function senateMembers(): Promise<SenateRoster> {
	return cached('senate:members', ROSTER, async () =>
		nonEmpty('senate', parseSenators(await upstream<string>(SENATE_URL, { source: 'senate', accept: 'text' })))
	);
}

export function portraitQuery(ids: readonly string[]): string {
	const values = ids.filter((id) => /^[A-Z]\d{6}$/.test(id)).map((id) => `"${id}"`);
	return `SELECT ?bio ?c ?st ?prop ?v ?rank ?start ?end WHERE {
  VALUES ?bio { ${values.join(' ')} }
  ?c wdt:P1157 ?bio ; p:P18 ?st .
  ?st ps:P18 ?v ; wikibase:rank ?rank .
  FILTER(?rank != wikibase:DeprecatedRank)
  BIND(wd:P18 AS ?prop)
  OPTIONAL { ?st pq:P580 ?start }
  OPTIONAL { ?st pq:P582 ?end }
}`;
}

/** Bioguide ID → portrait file, for these IDs. One query, a day at a time. */
async function portraitFiles(ids: readonly string[]): Promise<Map<string, LogoFile>> {
	const sorted = [...new Set(ids)].sort();
	const key = createHash('sha1').update(sorted.join(',')).digest('hex').slice(0, 16);
	return cached(`wikidata:congress-portraits:${key}`, { ttl: DAY_MS, staleWhileRevalidate: DAY_MS }, async () => {
		const results = await upstream<SparqlResults>(SPARQL, {
			source: 'wikidata',
			timeoutMs: 30_000,
			form: { query: portraitQuery(sorted) },
			headers: { 'User-Agent': secUserAgent(), Accept: 'application/sparql-results+json' }
		});
		return portraitsOf(results, new Date().toISOString().slice(0, 10));
	});
}

/**
 * The portrait file of a current member, `null` when they have none Wikidata
 * can be sure of, and `undefined` when the ID is no current member.
 *
 * The chambers are settled apart: a Senate list that failed does not stop a
 * representative's portrait, but a senator's ID then cannot be told from no
 * member, so it throws the Senate's failure rather than answering "none".
 * The query is for the chamber the ID sits in, so the two chambers' cache
 * entries do not hang on each other.
 */
export async function portraitFile(id: string): Promise<LogoFile | null | undefined> {
	const [house, senate] = await Promise.allSettled([houseMembers(), senateMembers()]);
	for (const roster of [house, senate]) {
		if (roster.status !== 'fulfilled') continue;
		const ids = roster.value.members.map((e) => e.member.id);
		if (ids.includes(id)) return (await portraitFiles(ids)).get(id) ?? null;
	}
	const failure = [house, senate].find((r) => r.status === 'rejected');
	if (failure) throw failure.reason;
	return undefined;
}
