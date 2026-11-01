/**
 * Who a disclosure's filer is: the members of Congress, from each chamber's
 * own list, and the rule that ties a filing's name and seat to one of them.
 *
 * ## Two lists, each the chamber's own
 *
 * - **The House**: the Clerk's `MemberData.xml` — one `<member>` per seat,
 *   441 of them (435 districts, six delegates and the resident commissioner),
 *   with `statedistrict` (`CA11`; `AK00` for an at-large seat or a delegate),
 *   the bioguide ID, the name in parts and the party. A vacant seat is a
 *   `<member>` whose name and bioguide ID are empty and whose footnote says
 *   whose resignation left it; it is reported as a vacancy, never as a member.
 * - **The Senate**: `senators_cfm.xml` — 100 rows with `bioguide_id`, first
 *   and last name, party and state. A suffix is written into the first name
 *   (`Angus S., Jr.`), so it is moved to the end of the display name.
 *
 * The bioguide ID is the member key everywhere. Both chambers publish it, so
 * neither list needs anyone else's help to name its members; Wikidata is read
 * for the portrait alone (`portraitsOf`), never for who sits where.
 *
 * ## Matching a filing to a member
 *
 * A House filing gives a last name, a first name and the seat it was filed
 * from (`StateDst`, `CA11`, `AK00`); a Senate filing gives first and last name
 * and the state. The seat (or, for a senator, the state) narrows the list to
 * the people who could have filed it, and the last name has to agree:
 *
 * - **normalised**: accents dropped (`Sanchez` is the Clerk's `Sánchez`),
 *   case, full stops and apostrophes ignored, a hyphen the same as a space,
 *   and a generational suffix (`Jr`, `Sr`, `II`–`V`) dropped wherever it was
 *   written — the index puts it in its own column, sometimes without the full
 *   stop (`Beyer … Jr`), and once on a filer who files without it as well
 *   (`Collins, Michael A.` and `Collins, Michael A. Jr`, the same man);
 * - **a compound name filed in part** matches only when the first names agree
 *   too: the Clerk lists `McClain Delaney`, who files as `Delaney, April
 *   McClain`. The part has to be whole words at either end of the listed
 *   name, and the first given name has to be the same word, or one a prefix
 *   of the other (`Matt` / `Matthew Robert`, the Clerk's and the index's
 *   names for Van Epps).
 *
 * **A seat renumbered by redistricting** is the one other way in: when nobody
 * in the filed seat matches, a representative of the same state matches if
 * the last name and the first given name both agree and nobody else in the
 * state's delegation does. Rich McCormick files every PTR from GA06, the seat
 * Georgia's 2023 map moved him out of; the Clerk lists him in GA07.
 *
 * First names are otherwise not compared, because the index writes whatever
 * the filer typed — `Charles J. "Chuck"`, `Neal Patrick MD, Facs`, `Mark Dr`,
 * `Scott Scott` — and the seat has already said who it can be.
 *
 * One candidate left is the member. **None, or more than one, is no member** —
 * never the likeliest, because a trade attributed to the wrong person is worse
 * than a trade shown as filed. The seat does most of the work: TN07's filings
 * are Mark Green's (resigned July 2025) and Matt Van Epps's (sworn in December
 * 2025), and only the second is on today's list.
 *
 * ## Former members stay unmatched
 *
 * Owner's decision, 1 November 2026: **no `congress-legislators` dataset.** A
 * former member — Kathy Manning, Mark Green, Mike Waltz, Gerry Connolly — is
 * on neither chamber's current list, so their filings stay unmatched and are
 * shown as filed, under the name on the filing, without a member page or a
 * portrait. Nothing official publishes former members keylessly in a form a
 * machine can read, and a volunteer dataset would be a second authority on
 * who sits where.
 *
 * Pure: text in, values out. `server/sources/congressMembers.ts` fetches and
 * caches.
 */

import { logoOf, statementsOf, type LogoFile, type SparqlResults } from './profile';

export type Chamber = 'house' | 'senate';
export type Party = 'D' | 'R' | 'I';

/** One sitting member, as the chamber's own list has them. */
export interface CongressMember {
	/** The bioguide ID, `P000197`. */
	id: string;
	/** As the chamber writes it in full: `Nicholas J. Begich III`. */
	name: string;
	party: Party;
	chamber: Chamber;
	/** Postal code — a state, or a territory for a delegate. */
	state: string;
	/** Absent for senators, at-large seats and delegates. */
	district?: number;
	current: true;
}

/** A member with the name parts the matcher reads. */
export interface RosterEntry {
	member: CongressMember;
	/** As listed: `McClain Delaney`, `Sánchez`. */
	last: string;
	/** As listed, suffix removed: `April`, `Angus S.`. */
	first: string;
	/** House only: `CA11`, `AK00`. */
	seat?: string;
}

export interface HouseRoster {
	members: RosterEntry[];
	/** Seats the Clerk lists with nobody in them, `TX23`. */
	vacant: string[];
	/** The list's own date, `2026-10-01`, when it states one. */
	published?: string;
}

export interface SenateRoster {
	members: RosterEntry[];
}

export const BIOGUIDE = /^[A-Z]\d{6}$/;

/* ---- Reading the lists --------------------------------------------------------- */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(s: string): string {
	return s
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
		.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, e: string) => {
			if (e[0] === '#') {
				const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
				return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
			}
			return ENTITIES[e.toLowerCase()] ?? whole;
		})
		.replace(/\s+/g, ' ')
		.trim();
}

/** The text of the first `<tag>` in `xml`; empty for `<tag/>` or no such element. */
function text(xml: string, tag: string): string {
	const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</${tag}>)`));
	return m?.[1] ? decode(m[1]) : '';
}

function blocks(xml: string, tag: string): string[] {
	return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
}

const party = (s: string): Party | undefined => (s === 'D' || s === 'R' || s === 'I' ? s : undefined);

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** `October 1, 2026` → `2026-10-01`. */
function isoOf(s: string | undefined): string | undefined {
	const m = s?.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
	const month = m ? MONTHS.indexOf(m[1].toLowerCase()) + 1 : 0;
	if (!m || !month) return undefined;
	return `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

/**
 * The Clerk's `MemberData.xml`.
 *
 * A row with no bioguide ID and no name is a vacancy. A row with a name but
 * no well-formed ID, or a party that is not D, R or I, is left out rather
 * than given a key or a badge it does not have — its filings then go
 * unmatched, which the ingest counts.
 */
export function parseHouseMembers(xml: string): HouseRoster {
	const members: RosterEntry[] = [];
	const vacant: string[] = [];
	for (const row of blocks(xml, 'member')) {
		const seat = text(row, 'statedistrict');
		if (!/^[A-Z]{2}\d{2}$/.test(seat)) continue;
		const id = text(row, 'bioguideID');
		const last = text(row, 'lastname');
		if (!id && !last) {
			vacant.push(seat);
			continue;
		}
		const p = party(text(row, 'party'));
		if (!BIOGUIDE.test(id) || !p || !last) continue;
		const first = text(row, 'firstname');
		const suffix = text(row, 'suffix');
		const name =
			text(row, 'official-name') || [first, text(row, 'middlename'), last, suffix].filter(Boolean).join(' ');
		const district = Number(seat.slice(2));
		members.push({
			member: {
				id,
				name,
				party: p,
				chamber: 'house',
				state: seat.slice(0, 2),
				...(district > 0 ? { district } : {}),
				current: true
			},
			last,
			first,
			seat
		});
	}
	const published = isoOf(xml.match(/<MemberData[^>]*\spublish-date="([^"]+)"/)?.[1]);
	return { members, vacant, ...(published ? { published } : {}) };
}

/** `Angus S., Jr.` → `Angus S.` and `Jr.` */
function splitSuffix(first: string): { first: string; suffix?: string } {
	const m = first.match(/^(.*?),?\s+((?:Jr|Sr)\.?|I{2,3}|IV)$/);
	return m ? { first: m[1].trim(), suffix: m[2] } : { first };
}

/** The Senate's `senators_cfm.xml`. Rows without an ID, a state or a known party are left out. */
export function parseSenators(xml: string): SenateRoster {
	const members: RosterEntry[] = [];
	for (const row of blocks(xml, 'member')) {
		const id = text(row, 'bioguide_id');
		const last = text(row, 'last_name');
		const state = text(row, 'state');
		const p = party(text(row, 'party'));
		if (!BIOGUIDE.test(id) || !last || !/^[A-Z]{2}$/.test(state) || !p) continue;
		const { first, suffix } = splitSuffix(text(row, 'first_name'));
		members.push({
			member: {
				id,
				name: [first, last, suffix].filter(Boolean).join(' '),
				party: p,
				chamber: 'senate',
				state,
				current: true
			},
			last,
			first
		});
	}
	return { members };
}

/* ---- Matching ----------------------------------------------------------------------- */

const SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

/** A name as words: accents, case, punctuation and suffixes gone; a hyphen is a space. */
export function nameWords(name: string): string[] {
	return name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/["'’.]/g, '')
		.split(/[\s,\-]+/)
		.filter((w) => w && !SUFFIX.has(w));
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((w, i) => w === b[i]);

/** `part` is whole words at the start or the end of `whole`, and shorter than it. */
function endOf(part: readonly string[], whole: readonly string[]): boolean {
	if (!part.length || part.length >= whole.length) return false;
	return same(part, whole.slice(0, part.length)) || same(part, whole.slice(whole.length - part.length));
}

function firstAgrees(filed: string | undefined, listed: string): boolean {
	const a = nameWords(filed ?? '')[0];
	const b = nameWords(listed)[0];
	if (!a || !b) return false;
	if (a === b) return true;
	const [short, long] = a.length < b.length ? [a, b] : [b, a];
	return short.length >= 3 && long.startsWith(short);
}

/** Whether a filed name is this member's. See the module docblock. */
export function nameMatches(filed: { last: string; first?: string }, entry: RosterEntry): boolean {
	const f = nameWords(filed.last);
	const l = nameWords(entry.last);
	if (!f.length || !l.length) return false;
	if (same(f, l)) return true;
	return (endOf(f, l) || endOf(l, f)) && firstAgrees(filed.first, entry.first);
}

function only(candidates: readonly RosterEntry[]): string | undefined {
	return candidates.length === 1 ? candidates[0].member.id : undefined;
}

/** A House filing: the index's `Last`, `First` and `StateDst`. */
export interface HouseFiler {
	last: string;
	first?: string;
	/** `CA11`, `AK00`. */
	seat: string;
}

/** A Senate filing: first and last name, and the state's postal code. */
export interface SenateFiler {
	last: string;
	first?: string;
	state: string;
}

/** The bioguide ID of the one current representative this filing is, or absent. */
export function matchHouseFiler(roster: HouseRoster, filer: HouseFiler): string | undefined {
	const seat = filer.seat.trim().toUpperCase();
	if (!/^[A-Z]{2}\d{2}$/.test(seat)) return undefined;
	const inSeat = roster.members.filter((e) => e.seat === seat && nameMatches(filer, e));
	if (inSeat.length) return only(inSeat);
	// A seat renumbered under them: the same state, and both names agree.
	return only(
		roster.members.filter(
			(e) => e.seat?.slice(0, 2) === seat.slice(0, 2) && nameMatches(filer, e) && firstAgrees(filer.first, e.first)
		)
	);
}

/** The bioguide ID of the one current senator this filing is, or absent. */
export function matchSenateFiler(roster: SenateRoster, filer: SenateFiler): string | undefined {
	const state = filer.state.trim().toUpperCase();
	if (!/^[A-Z]{2}$/.test(state)) return undefined;
	return only(roster.members.filter((e) => e.member.state === state && nameMatches(filer, e)));
}

/* ---- Portraits -------------------------------------------------------------------- */

/**
 * Bioguide ID → its portrait's Commons file, from one SPARQL answer whose
 * rows carry `?bio`, the entity `?c`, and an image statement in the shape
 * `statementsOf` reads (`?st ?prop ?v ?rank`, optional `?start ?end`).
 *
 * The statement is chosen as the profile chooses a logo (`logoOf`, through
 * `current`): the preferred one; else the one dated statement in force; else
 * the only undated one. Several normal-rank images with nothing to tell them
 * apart is no portrait, and so is a bioguide ID two entities claim.
 */
export function portraitsOf(results: SparqlResults | null | undefined, today: string): Map<string, LogoFile> {
	const byBio = new Map<string, NonNullable<NonNullable<SparqlResults['results']>['bindings']>>();
	for (const r of results?.results?.bindings ?? []) {
		const bio = r.bio?.value;
		if (!bio || !BIOGUIDE.test(bio)) continue;
		byBio.set(bio, [...(byBio.get(bio) ?? []), r]);
	}
	const out = new Map<string, LogoFile>();
	for (const [bio, rows] of byBio) {
		if (new Set(rows.map((r) => r.c?.value)).size !== 1) continue;
		const images = statementsOf({ results: { bindings: rows } }).get('P18') ?? [];
		const file = logoOf(images, today);
		if (file) out.set(bio, file);
	}
	return out;
}
