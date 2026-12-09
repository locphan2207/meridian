/**
 * The Politicians feed: a window of stored filings, as rows and as prose.
 *
 * `congressArchive.ts` keeps the House's periodic transaction reports as
 * month packs; this turns the packs a window needs into the wire's trades,
 * says what a chamber's standing is, and writes the three summaries the view
 * draws over them — the header sentence, the most active members and how
 * long the filings took. Pure, so each of those is a decision with a test.
 *
 * ## The window is by filing date
 *
 * A trade is news on the day it is disclosed, not the day it was made — a
 * filer has 45 days, and the feed is "what was disclosed lately", newest
 * filing first. `14D` is the fourteen days ending today, today included.
 * Retention is six months (decision 4 in `congress.ts`), so the longest
 * window is 90 days and there is no `1Y`: a year would draw half a year and
 * label it twelve months.
 *
 * ## Paper is not counted (owner, 1 November 2026)
 *
 * A scanned filing has no rows, so none of what follows sees it: not the
 * table, not a count, not the sentence, not the ranking. The design's earlier
 * plan (`design/politicians.md`, "One chamber failing") was to rank by
 * filings because paper is about half the House's trades; the owner chose to
 * leave paper out entirely instead, and the member page will carry the one
 * line that says how many reports were filed on paper.
 *
 * ## Staleness is the heartbeat's
 *
 * The collection runs twice a day and writes `checkedAt` on the ledger every
 * time it reads the Clerk's index, a `304` included. More than three days
 * without one is a scheduler that has stopped, and the House is `failed`
 * with a sentence saying since when — its rows are still drawn, because they
 * are real filings, but the reader is told the newest days may be missing.
 */

import type {
	ApiChamber,
	ApiChamberState,
	ApiCongressMember,
	ApiCongressTrade,
	ApiPoliticiansWindow,
	ApiTradeKind
} from '$lib/data/api';
import { AMOUNT_BANDS, FILING_LIMIT_DAYS, WINDOWS, filedAfter, kindOf, ownerOf, type FeedWindow } from './congress';
import { isShown, lastChecked, rowKey, type CongressLedger, type FilingEntry, type MonthPack, type PackRow } from './congressArchive';
import type { CongressMember } from './congressMembers';
import { easternDate } from './extendedBasis';

// The wire's window type and the domain's list are one list.
WINDOWS satisfies readonly ApiPoliticiansWindow[];

const DAY_MS = 86_400_000;

/* ---- The window ------------------------------------------------------------ */

export const WINDOW_DAYS: Record<FeedWindow, number> = { '14D': 14, '30D': 30, '90D': 90 };

/** Whether a query parameter names a window. Anything else is a 404, never a default. */
export function isFeedWindow(s: string | null | undefined): s is FeedWindow {
	return (WINDOWS as readonly string[]).includes(s ?? '');
}

const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The window's first day: `days` days ending `today`, both included. */
export function windowSince(today: string, window: FeedWindow): string {
	return isoOf(dayMs(today) - (WINDOW_DAYS[window] - 1) * DAY_MS);
}

/** Every `YYYY-MM` from `since` to `today`: the month packs a window reads. */
export function monthsOf(since: string, today: string): string[] {
	const out: string[] = [];
	let [y, m] = since.slice(0, 7).split('-').map(Number);
	const end = today.slice(0, 7);
	for (;;) {
		const month = `${y}-${String(m).padStart(2, '0')}`;
		if (month > end) return out;
		out.push(month);
		if (++m > 12) {
			m = 1;
			y++;
		}
	}
}

/* ---- Rows -------------------------------------------------------------------- */

/** `Manning, Kathy` → `Kathy Manning`: the index's order, turned to the order a name is read in. */
export function filerName(asFiled: string): string {
	const [last, ...rest] = asFiled.split(',');
	const first = rest.join(',').trim();
	return first ? `${first} ${last.trim()}` : last.trim();
}

/**
 * One pack row as a wire trade. `entry` is its filing's listing in the same
 * month pack — the filer as filed and the year that builds the PDF's link.
 */
export function tradeOf(row: PackRow, entry: FilingEntry, url: string): ApiCongressTrade {
	const t: ApiCongressTrade = {
		id: rowKey(row),
		chamber: 'house',
		filing: row.filing,
		url,
		filer: filerName(entry.name),
		filed: row.filed,
		amount: row.amount,
		asset: row.asset
	};
	if (row.member) t.member = row.member;
	if (entry.seat) t.seat = entry.seat;
	if (row.traded) t.traded = row.traded;
	if (row.notified) t.notified = row.notified;
	const kind = row.unread?.includes('type') ? undefined : kindOf(row.type);
	if (kind) t.kind = kind;
	const owner = ownerOf(row.owner);
	if (owner) t.owner = owner;
	if (row.band !== undefined) t.band = row.band;
	if (row.assetType) t.assetType = row.assetType;
	if (row.symbol) t.symbol = row.symbol;
	if (row.description) t.description = row.description;
	if (row.mark === 'U') t.amendment = 'unmatched';
	else if (row.mark?.startsWith('A:')) t.amendment = 'matched';
	if (row.unread?.length) t.unread = [...row.unread];
	return t;
}

const newestFirst = (a: ApiCongressTrade, b: ApiCongressTrade) => {
	if (a.filed !== b.filed) return a.filed < b.filed ? 1 : -1;
	if (a.filing !== b.filing) return a.filing < b.filing ? 1 : -1;
	return Number(a.id.split('#')[1]) - Number(b.id.split('#')[1]);
};

/**
 * The trades a window shows, from the month packs it read: rows filed from
 * `since` to `today`, the ones the amendment rule leaves standing
 * (`isShown`), newest filing first and then in the order the filing lists
 * them. A row whose filing the pack does not list is dropped — a row with no
 * filing has no link to the record it came from — and paper has no rows.
 */
export function tradesOf(
	packs: readonly (MonthPack | null)[],
	since: string,
	today: string,
	urlOf: (entry: FilingEntry) => string
): ApiCongressTrade[] {
	const out: ApiCongressTrade[] = [];
	for (const pack of packs) {
		if (!pack) continue;
		const entries = new Map(pack.filings.map((e) => [e.id, e]));
		for (const row of pack.rows) {
			if (row.filed < since || row.filed > today || !isShown(row)) continue;
			const entry = entries.get(row.filing);
			if (!entry || entry.state === 'paper') continue;
			out.push(tradeOf(row, entry, urlOf(entry)));
		}
	}
	return out.sort(newestFirst);
}

/** A sitting member as the wire carries them. */
export function memberOf(m: CongressMember): ApiCongressMember {
	const out: ApiCongressMember = { id: m.id, name: m.name, party: m.party, chamber: m.chamber, state: m.state };
	if (m.district !== undefined) out.district = m.district;
	return out;
}

/* ---- A chamber's standing ------------------------------------------------------ */

/** More than this since the collection last read the index, and the House is failed. */
export const STALE_AFTER_MS = 3 * DAY_MS;

/**
 * The House's standing from its ledger. `null` is a store nothing has run
 * against yet — a fresh deployment, or the memory driver — which is absent,
 * not failed: nothing was asked, so nothing went wrong.
 */
export function houseState(ledger: CongressLedger | null, now: number): ApiChamberState {
	if (!ledger) return { state: 'absent', message: 'Nothing has been collected yet.' };
	const checkedAt = lastChecked(ledger);
	const out: ApiChamberState = { state: 'ok', checkedAt };
	if (ledger.through) out.through = ledger.through;
	if (now - checkedAt > STALE_AFTER_MS) {
		out.state = 'failed';
		out.message = `House filings were last collected on ${longDate(easternDate(new Date(checkedAt)))}; anything filed since is missing.`;
	}
	return out;
}

/** A store read that failed, in its own words. */
export function chamberFailed(message: string, status?: number): ApiChamberState {
	return status === undefined ? { state: 'failed', message } : { state: 'failed', message, status };
}

/** The Senate until it is collected: the eFD site refused us (`design/politicians.md`, section 11). */
export const SENATE_ABSENT: ApiChamberState = { state: 'absent', message: 'The Senate\u2019s disclosure site refuses automated reads, so Senate filings are not collected.' };

/* ---- Words --------------------------------------------------------------------- */

const MONTHS = [
	'January', 'February', 'March', 'April', 'May', 'June',
	'July', 'August', 'September', 'October', 'November', 'December'
];

/** `2026-10-20` → `October 20`. Split, never parsed, so no time zone moves the day. */
export function longDate(iso: string): string {
	const [, m, d] = iso.split('-').map(Number);
	return `${MONTHS[m - 1]} ${d}`;
}

/**
 * Small counts as words, the rest as digits — the macro sentence's rule: in
 * prose a numeral reads as a data point, and past twelve the word is longer.
 */
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const spell = (n: number) => WORDS[n] ?? String(n);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, word: string) => `${word}${n === 1 ? '' : 's'}`;

export const isSale = (k: ApiTradeKind | undefined) => k === 'sale' || k === 'partial-sale';

/** Who a trade is by, for counting: the member, else the filer as filed. */
const whoKey = (t: ApiCongressTrade) => t.member ?? `filer:${t.filer}`;
const whoName = (t: ApiCongressTrade, members: Record<string, ApiCongressMember>) =>
	(t.member && members[t.member]?.name) || t.filer;

/** The chamber a sentence speaks for, when only one was read. */
function chamberPhrase(chambers: Record<ApiChamber, ApiChamberState>): string {
	const read = (c: ApiChamber) => chambers[c].state !== 'absent' && !(chambers[c].state === 'failed' && !chambers[c].through);
	if (read('house') && !read('senate')) return ' in the House';
	if (read('senate') && !read('house')) return ' in the Senate';
	return '';
}

/**
 * The header sentence, over the window's trades: how many were disclosed and
 * since when, which way they went, and who made most of them —
 *
 * > Nine trades disclosed in the House since October 20, all of them sales —
 * > seven by Pete Sessions.
 *
 * It names the chamber while only one is read, so a sentence about the House
 * is never taken for one about Congress. The leader is named only when one
 * member made at least two and strictly more than anyone else; a tie names
 * nobody, since naming one of two would be a choice the figures did not make.
 */
export function feedSentence(input: {
	trades: readonly ApiCongressTrade[];
	members: Record<string, ApiCongressMember>;
	since: string;
	chambers: Record<ApiChamber, ApiChamberState>;
}): string {
	const { trades, members, since, chambers } = input;
	const where = chamberPhrase(chambers);
	const when = ` since ${longDate(since)}`;
	const n = trades.length;
	if (!n) return `No trades disclosed${where}${when}.`;

	const sales = trades.filter((t) => isSale(t.kind)).length;
	const buys = trades.filter((t) => t.kind === 'purchase').length;
	const side = buys === n ? 'purchase' : sales === n ? 'sale' : undefined;

	const counts = new Map<string, number>();
	for (const t of trades) counts.set(whoKey(t), (counts.get(whoKey(t)) ?? 0) + 1);
	const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
	const [topKey, top] = ranked[0];
	const leader = trades.find((t) => whoKey(t) === topKey)!;
	const name = whoName(leader, members);
	const alone = ranked.length === 1;
	const lead = !alone && top >= 2 && top > ranked[1][1];

	const head = `${capital(spell(n))} ${plural(n, 'trade')} disclosed${where}${when}`;
	if (n === 1) {
		const what = side === 'purchase' ? 'a purchase' : side === 'sale' ? 'a sale' : 'a trade';
		return stop(`${head}, ${what} by ${name}`);
	}
	if (side && alone) return stop(`${head}, all of them ${side}s by ${name}`);
	if (side) return stop(`${head}, all of them ${side}s${lead ? ` — ${spell(top)} by ${name}` : ''}`);

	const mix = buys || sales ? `${spell(buys)} ${plural(buys, 'purchase')} and ${spell(sales)} ${plural(sales, 'sale')}` : '';
	if (alone) return stop(`${head}, all by ${name}${mix ? `: ${mix}` : ''}`);
	return stop(`${head}${mix ? `, ${mix}` : ''}${lead ? ` — ${spell(top)} by ${name}` : ''}`);
}

/** A full stop, unless the sentence already ends on one — `Gilbert Ray Cisneros, Jr.` */
const stop = (s: string) => (s.endsWith('.') ? s : `${s}.`);

/**
 * The sentence for filters that match nothing, naming what was asked for —
 * "No purchases disclosed by House Democrats in the last 14 days." — so an
 * empty table says why it is empty rather than looking like a failed read.
 */
export function emptySentence(f: {
	chamber?: ApiChamber;
	party?: 'D' | 'R' | 'I';
	side?: 'purchase' | 'sale';
	query?: string;
	days: number;
}): string {
	const what = f.side === 'purchase' ? 'purchases' : f.side === 'sale' ? 'sales' : 'trades';
	const chamber = f.chamber === 'house' ? 'House ' : f.chamber === 'senate' ? 'Senate ' : '';
	const party = f.party === 'D' ? 'Democrats' : f.party === 'R' ? 'Republicans' : f.party === 'I' ? 'independents' : '';
	let who = '';
	if (party) who = ` by ${chamber}${party}`;
	else if (chamber) who = ` in the ${chamber.trim()}`;
	const match = f.query?.trim() ? ` matching “${f.query.trim()}”` : '';
	return `No ${what} disclosed${who}${match} in the last ${f.days} days.`;
}

/* ---- Most active ------------------------------------------------------------------ */

export interface Activity {
	/** The bioguide ID, or `filer:` and the name as filed for a filer on no current list. */
	key: string;
	member?: string;
	name: string;
	trades: number;
	purchases: number;
	sales: number;
}

/**
 * Members by trades in the window, most first, then by name. Rows only:
 * paper is not itemised, so it is not counted (see the module docblock).
 */
export function mostActive(
	trades: readonly ApiCongressTrade[],
	members: Record<string, ApiCongressMember>,
	limit = 5
): Activity[] {
	const by = new Map<string, Activity>();
	for (const t of trades) {
		const key = whoKey(t);
		const a = by.get(key) ?? { key, name: whoName(t, members), trades: 0, purchases: 0, sales: 0 };
		if (t.member) a.member = t.member;
		a.trades++;
		if (t.kind === 'purchase') a.purchases++;
		if (isSale(t.kind)) a.sales++;
		by.set(key, a);
	}
	return [...by.values()]
		.sort((a, b) => b.trades - a.trades || a.name.localeCompare(b.name))
		.slice(0, limit);
}

/** `7 sales`, `3 purchases`, `1 purchase`, or `12 trades` when they went both ways. */
export function activityLabel(a: Activity): string {
	if (a.sales === a.trades) return `${a.trades} ${plural(a.trades, 'sale')}`;
	if (a.purchases === a.trades) return `${a.trades} ${plural(a.trades, 'purchase')}`;
	return `${a.trades} ${plural(a.trades, 'trade')}`;
}

/* ---- Filed after ------------------------------------------------------------------ */

export interface FilingDelay {
	/** Median days from trade to filing, over the trades with both dates. */
	median: number;
	/** How many trades it was measured over. */
	count: number;
	/** Of those, filed after the 45-day limit. */
	late: number;
}

/** The middle value; between two middles, their mean, rounded half up — a day count is whole. */
function median(sorted: readonly number[]): number {
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * How long the window's filings took against the STOCK Act's 45 days.
 * `undefined` when no trade has a readable trade date — absent, not zero.
 */
export function filingDelay(trades: readonly ApiCongressTrade[]): FilingDelay | undefined {
	const days = trades
		.map((t) => (t.traded ? filedAfter(t.traded, t.filed) : undefined))
		.filter((d): d is number => d !== undefined)
		.sort((a, b) => a - b);
	if (!days.length) return undefined;
	return { median: median(days), count: days.length, late: days.filter((d) => d > FILING_LIMIT_DAYS).length };
}

/** The line under the delay bar: "None filed late." or "Three filed after the 45-day limit." */
export function delaySentence(d: FilingDelay): string {
	if (!d.late) return 'None filed late.';
	return `${capital(spell(d.late))} filed after the ${FILING_LIMIT_DAYS}-day limit.`;
}

/** "days, median of nine" — the figure's caption, over how many it was measured. */
export const delayCaption = (d: FilingDelay) => `${plural(d.median, 'day')}, median of ${spell(d.count)}`;

/* ---- Cells -------------------------------------------------------------------------- */

const SHORT_BANDS = [
	'$1K–$15K', '$15K–$50K', '$50K–$100K', '$100K–$250K', '$250K–$500K', '$500K–$1M',
	'$1M–$5M', '$5M–$25M', '$25M–$50M', 'Over $50M', 'Spouse/DC over $1M'
];

/**
 * A band as the table prints it, `$1K–$15K`; the label as filed rides in the
 * cell's title. An exact figure has no band and is printed as filed.
 */
export function amountLabel(t: Pick<ApiCongressTrade, 'band' | 'amount'>): string {
	return t.band !== undefined && t.band < AMOUNT_BANDS.length ? SHORT_BANDS[t.band] : t.amount;
}

/** The bar's steps: one per range on the form. */
export const BAND_STEPS = AMOUNT_BANDS.length;

/**
 * How many of the bar's eleven steps a band lights. The first ten are ranked
 * ranges and light up to their own place. The eleventh is the form's separate
 * box for a spouse's or child's asset over $1,000,000 — not a step above
 * "Over $50,000,000", so it lights to where $1,000,001 starts (the seventh)
 * rather than claiming the whole bar. `0` for no band.
 */
export function bandSteps(band: number | undefined): number {
	if (band === undefined || band < 0 || band >= AMOUNT_BANDS.length) return 0;
	return band === AMOUNT_BANDS.length - 1 ? 7 : band + 1;
}

/** The trade as a reader says it. */
export function kindLabel(kind: ApiTradeKind | undefined): string {
	switch (kind) {
		case 'purchase':
			return 'Buy';
		case 'sale':
			return 'Sell';
		case 'partial-sale':
			return 'Partial sale';
		case 'exchange':
			return 'Exchange';
		default:
			return '—';
	}
}

/**
 * The mark beside the trade's word: an up triangle in the gain colour for a
 * purchase, a down triangle in the loss colour for a sale or a partial sale
 * (money in, money out), and a neutral dash for an exchange or a type that
 * could not be read — an exchange is neither. The amount bar lights in the
 * same tone, so the mark and the bar cannot disagree.
 */
export type TradeTone = 'up' | 'down' | 'none';

export function tradeTone(kind: ApiTradeKind | undefined): TradeTone {
	return kind === 'purchase' ? 'up' : isSale(kind) ? 'down' : 'none';
}

/**
 * The line under a member's name in a row: party, chamber and seat, each only
 * when known — `R · House · OH-2`; a filer on no current list has no party,
 * so `House · TX-17`, and with no seat as filed, `House`.
 */
export function memberLine(parts: { party?: string; chamber?: string; seat?: string }): string {
	return [parts.party, parts.chamber, parts.seat].filter(Boolean).join(' · ');
}

/** `TX17` or a member's state and district → `TX-17`; an at-large seat or a senator, the state alone. */
export function seatLabel(state: string, district?: number): string {
	return district ? `${state}-${district}` : state;
}

/** The seat as the index files it, `TX17`, `AK00`, for a filer with no member record. */
export function filedSeatLabel(seat: string | undefined): string | undefined {
	const m = /^([A-Z]{2})(\d{2})$/.exec(seat ?? '');
	if (!m) return undefined;
	return seatLabel(m[1], Number(m[2]) || undefined);
}

/**
 * An asset's name without the codes the form appends: `Walt Disney Company
 * (DIS) [ST]` → `Walt Disney Company`. The ticker is drawn on its own when it
 * links; when it does not, the name is the whole cell.
 */
export function assetName(asset: string): string {
	const name = asset
		.replace(/\s*\[[A-Z]{2}\]\s*$/, '')
		.replace(/\s*\([A-Z][A-Z0-9]{0,5}(?:[.-][A-Z0-9]{1,2})?\)\s*$/, '')
		.trim();
	return name || asset;
}

/** Initials for the member's mark: `Pete Sessions` → `PS`, the first and last words. */
export function initials(name: string): string {
	const words = name
		.replace(/\b(Jr|Sr|II|III|IV|V)\.?$/i, '')
		.split(/\s+/)
		.filter((w) => /^\p{L}/u.test(w));
	if (!words.length) return '';
	const first = words[0][0];
	const last = words.length > 1 ? words.at(-1)![0] : '';
	return (first + last).toUpperCase();
}

/* ---- The member search --------------------------------------------------------------- */

const fold = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

/**
 * Whether a trade's member answers the search box: by name, state or seat —
 * "pelosi", "tx", "tx-17", "TX17" — accents and punctuation ignored, every
 * word of the query found. A filer on no current list is searched by the
 * name and seat as filed. An empty query matches everything.
 */
export function matchesMember(
	t: Pick<ApiCongressTrade, 'filer' | 'seat'>,
	member: ApiCongressMember | undefined,
	query: string
): boolean {
	const words = fold(query).split(' ').filter(Boolean);
	if (!words.length) return true;
	const seat = member ? seatLabel(member.state, member.district) : filedSeatLabel(t.seat);
	const hay = ` ${fold([member?.name ?? t.filer, t.filer, member?.state ?? '', seat ?? '', (seat ?? '').replace('-', '')].join(' '))} `;
	// A seat is matched whole — "tx1" is not TX-17 — however it was typed.
	const seatQuery = /^([a-z]{2})0*(\d{1,2})$/.exec(fold(query).replace(/\s+/g, ''));
	if (seatQuery) return hay.includes(` ${seatQuery[1]}${seatQuery[2]} `);
	// Words match from their start; a number matches whole.
	return words.every((w) => hay.includes(/^\d+$/.test(w) ? ` ${w} ` : ` ${w}`));
}

/**
 * The header over the free slice (#361): how many filings the 90 days hold,
 * a count the server answers (`preview.total`), and that the three newest are
 * drawn. It names no member and counts no trade — those are the feed's, and
 * the feed is Plus.
 */
export function previewSentence(total: number, shown: number): string {
	if (total === 0) return 'No House filings in the last 90 days.';
	const filings = `${total} House ${total === 1 ? 'filing' : 'filings'} in the last 90 days`;
	if (shown >= total) return `${filings}; ${total === 1 ? 'it is' : 'all are'} below.`;
	const count = ['', 'one', 'two', 'three'][shown] ?? String(shown);
	return `${filings}; the ${shown === 1 ? 'newest is' : `${count} newest are`} below.`;
}
